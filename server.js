const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const QRCode = require("qrcode");
const puzzles = require("./lib/puzzles");
const { makeVisibility, puzzleScore, resolveRound } = require("./lib/game");
const {
  acquireRoomLock,
  getCollections,
  releaseRoomLock,
  saveEventScore,
  saveRoom
} = require("./lib/mongo-store");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const rooms = new Map();
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 16_384) {
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON."), { status: 400 });
  }
}

function code(length) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function validName(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 24;
}

function roomFor(codeValue) {
  const room = rooms.get(codeValue);
  if (!room) throw Object.assign(new Error("That room could not be found."), { status: 404 });
  advanceRoom(room, Date.now());
  return room;
}

function playerFor(room, token) {
  const player = room.players.find((item) => item.token === token);
  if (!player) throw Object.assign(new Error("Your seat could not be restored. Rejoin with your name."), { status: 401 });
  return player;
}

function initializePuzzle(room, now) {
  room.filled = [];
  room.locked = [];
  room.picks = {};
  room.blockedPlayers = [];
  room.jinxedPlayers = [];
  room.jinxes = 0;
  room.round = 1;
  room.roundsUsed = 0;
  room.timeMs = 0;
  room.puzzleScore = 0;
  room.scoreNeedsSync = false;
  room.solution = puzzles[room.puzzle].cells;
  room.visible = makeVisibility(room.solution, room.players.length, `${room.eventCode || room.code}:${room.puzzle}`);
  room.phase = "picking";
  room.deadline = now + 15_000;
  room.roundStartedAt = now;
  room.revealUntil = 0;
}

function finishPuzzle(room) {
  room.puzzleScore = puzzleScore(room.filled.length, room.jinxes, room.roundsUsed);
  room.totalScore += room.puzzleScore;
  room.phase = room.puzzle === puzzles.length - 1 ? "done" : "result";
  room.deadline = 0;
  room.revealUntil = 0;
  room.scoreNeedsSync = Boolean(room.eventCode);
}

function advanceRoom(room, now) {
  const activePlayerCount = room.players.length - room.blockedPlayers.length;
  if (room.phase === "picking" && (Object.keys(room.picks).length === activePlayerCount || now >= room.deadline)) {
    const duration = Math.min(15_000, Math.max(0, now - room.roundStartedAt));
    room.timeMs += duration;
    room.totalTimeMs += duration;
    room.roundsUsed += 1;
    const resolved = resolveRound(room.picks, room.filled);
    room.filled = resolved.filled;
    room.locked = resolved.locked;
    room.jinxedPlayers = resolved.jinxedPlayers;
    room.jinxes += resolved.locked.length;
    room.phase = "reveal";
    room.revealUntil = now + 3_000;
    return;
  }
  if (room.phase === "reveal" && now >= room.revealUntil) {
    if (room.filled.length === 16 || room.roundsUsed >= 10) {
      finishPuzzle(room);
    } else {
      room.round += 1;
      room.picks = {};
      room.blockedPlayers = room.jinxedPlayers;
      room.jinxedPlayers = [];
      room.phase = "picking";
      room.roundStartedAt = now;
      room.deadline = now + 15_000;
    }
  }
}

function roomView(room, player) {
  const pictureComplete = room.phase === "result" || room.phase === "done";
  const yourSquares = room.phase === "lobby" ? [] : room.visible[player.seat];
  return {
    code: room.code,
    teamName: room.teamName,
    eventCode: room.eventCode || null,
    phase: room.phase,
    players: room.players.map((member) => ({
      name: member.name,
      seat: member.seat,
      hasTapped: Object.prototype.hasOwnProperty.call(room.picks, member.id),
      isJinxed: room.phase === "reveal"
        ? room.jinxedPlayers.includes(member.id)
        : room.blockedPlayers.includes(member.id)
    })),
    youHaveTapped: Object.prototype.hasOwnProperty.call(room.picks, player.id),
    youAreJinxed: room.phase === "picking" && room.blockedPlayers.includes(player.id),
    isHost: player.id === room.hostId,
    yourSquares,
    filled: room.filled,
    locked: room.phase === "picking" || room.phase === "reveal" ? room.locked : [],
    solution: pictureComplete ? room.solution : [],
    picks: room.phase === "reveal" || pictureComplete ? Object.values(room.picks) : [],
    round: room.round,
    roundsUsed: room.roundsUsed,
    deadline: room.deadline,
    revealUntil: room.revealUntil,
    score: room.totalScore,
    puzzleScore: room.puzzleScore,
    totalTimeMs: room.totalTimeMs,
    jinxes: room.jinxes,
    puzzle: room.puzzle + 1,
    puzzleName: room.phase === "lobby" ? null : puzzles[room.puzzle].name,
    puzzleCount: puzzles.length,
    tappedCount: Object.keys(room.picks).length,
    activePlayerCount: room.players.length - room.blockedPlayers.length,
    minimumPlayers: room.eventCode ? 4 : 2,
    maximumPlayers: room.eventCode ? 4 : 6
  };
}

async function handleApi(request, response, url) {
  const segments = url.pathname.split("/").filter(Boolean);
  const method = request.method;
  if (method === "POST" && url.pathname === "/api/events") {
    const body = await readJson(request);
    if (!validName(body.name)) return sendJson(response, 400, { error: "Enter an event name (up to 24 characters)." });
    const { events } = await getCollections();
    let eventCode;
    do { eventCode = code(5); } while (await events.findOne({ _id: eventCode }, { projection: { _id: 1 } }));
    const now = Date.now();
    await events.insertOne({
      _id: eventCode,
      name: body.name.trim(),
      createdAt: new Date(now),
      expiresAt: new Date(now + 24 * 60 * 60 * 1000)
    });
    return sendJson(response, 201, { eventCode, name: body.name.trim() });
  }
  if (method === "GET" && segments[1] === "events" && segments[2]) {
    const { events, scores } = await getCollections();
    const eventCode = segments[2].toUpperCase();
    if (!await events.findOne({ _id: eventCode }, { projection: { _id: 1 } })) {
      return sendJson(response, 404, { error: "That event could not be found." });
    }
    const leaderboard = await scores.find(
      { eventCode },
      { projection: { _id: 0, team: 1, roomCode: 1, score: 1, timeMs: 1, puzzles: 1 } }
    ).sort({ score: -1, timeMs: 1 }).toArray();
    return sendJson(response, 200, { eventCode, leaderboard });
  }
  if (method === "POST" && url.pathname === "/api/rooms") {
    const body = await readJson(request);
    if (!validName(body.name)) return sendJson(response, 400, { error: "Enter your name (up to 24 characters)." });
    const eventCode = body.eventCode ? String(body.eventCode).trim().toUpperCase() : "";
    const { events, rooms: roomCollection } = await getCollections();
    if (eventCode && !await events.findOne({ _id: eventCode }, { projection: { _id: 1 } })) {
      return sendJson(response, 404, { error: "That event code is not active." });
    }
    let roomCode;
    const token = crypto.randomBytes(24).toString("hex");
    const id = crypto.randomUUID();
    const player = { id, token, name: body.name.trim(), seat: 0 };
    const room = {
      code: roomCode,
      eventCode,
      teamName: validName(body.teamName) ? body.teamName.trim() : `${player.name}'s team`,
      hostId: id,
      players: [player],
      phase: "lobby",
      puzzle: 0,
      round: 0,
      deadline: 0,
      filled: [],
      locked: [],
      picks: {},
      blockedPlayers: [],
      jinxedPlayers: [],
      jinxes: 0,
      puzzleScore: 0,
      scoreNeedsSync: false,
      totalScore: 0,
      totalTimeMs: 0
    };
    const now = Date.now();
    while (true) {
      roomCode = code(5);
      room.code = roomCode;
      try {
        await roomCollection.insertOne({
          _id: roomCode,
          state: room,
          createdAt: new Date(now),
          updatedAt: new Date(now),
          expiresAt: new Date(now + 24 * 60 * 60 * 1000)
        });
        break;
      } catch (error) {
        if (error.code !== 11000) throw error;
      }
    }
    return sendJson(response, 201, { code: roomCode, token });
  }
  if (method === "POST" && segments[1] === "rooms" && segments[2] && segments[3] === "join") {
    const room = roomFor(segments[2].toUpperCase());
    const body = await readJson(request);
    if (!validName(body.name)) return sendJson(response, 400, { error: "Enter your name (up to 24 characters)." });
    if (body.token) {
      const restored = room.players.find((player) => player.token === body.token);
      if (restored) return sendJson(response, 200, { code: room.code, token: restored.token });
    }
    if (room.phase !== "lobby") return sendJson(response, 409, { error: "This game has already started." });
    const limit = room.eventCode ? 4 : 6;
    if (room.players.length >= limit) return sendJson(response, 409, { error: room.eventCode ? "Tournament teams have exactly four players." : "This team already has six players." });
    const player = {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(24).toString("hex"),
      name: body.name.trim(),
      seat: room.players.length
    };
    room.players.push(player);
    return sendJson(response, 201, { code: room.code, token: player.token });
  }
  if (segments[1] === "rooms" && segments[2] && method === "GET" && !segments[3]) {
    const room = roomFor(segments[2].toUpperCase());
    const player = playerFor(room, url.searchParams.get("token"));
    return sendJson(response, 200, roomView(room, player));
  }
  if (segments[1] === "rooms" && segments[2] && segments[3] === "qr" && method === "GET") {
    roomFor(segments[2].toUpperCase());
    const protocol = request.headers["x-forwarded-proto"] === "https" ? "https:" : "http:";
    const joinUrl = `${protocol}//${url.host}/?room=${encodeURIComponent(segments[2].toUpperCase())}`;
    const dataUrl = await QRCode.toDataURL(joinUrl, { margin: 1, width: 220 });
    return sendJson(response, 200, { dataUrl, joinUrl });
  }
  if (segments[1] === "rooms" && segments[2] && method === "POST") {
    const room = roomFor(segments[2].toUpperCase());
    const body = await readJson(request);
    const player = playerFor(room, body.token);
    if (segments[3] === "start") {
      if (player.id !== room.hostId) return sendJson(response, 403, { error: "Only the host can start the game." });
      if (room.phase !== "lobby") return sendJson(response, 409, { error: "The game has already started." });
      const minimum = room.eventCode ? 4 : 2;
      if (room.players.length !== minimum && room.eventCode) return sendJson(response, 409, { error: "Tournament teams need exactly four players." });
      if (room.players.length < minimum) return sendJson(response, 409, { error: `Add at least ${minimum} players before starting.` });
      initializePuzzle(room, Date.now());
      return sendJson(response, 200, { ok: true });
    }
    if (segments[3] === "pick") {
      if (room.phase !== "picking") return sendJson(response, 409, { error: "It is not time to pick." });
      if (body.round !== room.round) return sendJson(response, 409, { error: "That turn has expired." });
      if (room.blockedPlayers.includes(player.id)) return sendJson(response, 409, { error: "You are Jinxed and must sit this round out." });
      if (Object.prototype.hasOwnProperty.call(room.picks, player.id)) return sendJson(response, 409, { error: "You already picked this round." });
      if (!Number.isInteger(body.cell) || body.cell < 0 || body.cell > 35) return sendJson(response, 400, { error: "Choose a square on the board." });
      if (!room.visible[player.seat].includes(body.cell)) return sendJson(response, 403, { error: "You cannot see that square." });
      if (room.filled.includes(body.cell) || room.locked.includes(body.cell)) return sendJson(response, 409, { error: "That square is not available." });
      room.picks[player.id] = body.cell;
      advanceRoom(room, Date.now());
      return sendJson(response, 200, { ok: true });
    }
    if (segments[3] === "next") {
      if (player.id !== room.hostId) return sendJson(response, 403, { error: "Only the host can continue." });
      if (room.phase !== "result") return sendJson(response, 409, { error: "The puzzle is not ready to continue." });
      room.puzzle += 1;
      initializePuzzle(room, Date.now());
      return sendJson(response, 200, { ok: true });
    }
  }
  return sendJson(response, 404, { error: "Not found." });
}

function serveStatic(response, pathname) {
  const relative = pathname === "/" || pathname.startsWith("/event/") || pathname.startsWith("/room/")
    ? "index.html"
    : path.normalize(pathname).replace(/^[/\\]+/, "");
  const publicRoot = path.resolve(ROOT, "public");
  const filePath = path.resolve(publicRoot, relative);
  if (!filePath.startsWith(publicRoot + path.sep)) {
    response.writeHead(403);
    return response.end("Forbidden");
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(404);
      return response.end("Not found");
    }
    response.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream" });
    response.end(content);
  });
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments[1] === "rooms" && segments[2]) {
        await withLockedRoom(segments[2].toUpperCase(), response, () => handleApi(request, response, url));
      } else {
        await handleApi(request, response, url);
      }
    } else if (request.method === "GET") {
      serveStatic(response, decodeURIComponent(url.pathname));
    } else {
      sendJson(response, 405, { error: "Method not allowed." });
    }
  } catch (error) {
    if (!error.status || error.status >= 500) console.error(error);
    if (response.headersSent) return response.end();
    sendJson(response, error.status || 500, { error: error.status ? error.message : "Internal server error." });
  }
}

function deferResponse(response) {
  const writeHead = response.writeHead;
  const end = response.end;
  let headArgs;
  let endArgs;

  response.writeHead = function (...args) {
    headArgs = args;
    return response;
  };
  response.end = function (...args) {
    endArgs = args;
    return response;
  };

  return {
    restore() {
      response.writeHead = writeHead;
      response.end = end;
    },
    flush() {
      if (headArgs) writeHead.apply(response, headArgs);
      if (endArgs) end.apply(response, endArgs);
      else end.call(response);
    }
  };
}

async function withLockedRoom(roomCode, response, action) {
  const { rooms: roomCollection, scores } = await getCollections();
  const lock = await acquireRoomLock(roomCollection, roomCode);
  const deferred = deferResponse(response);
  let completed = false;
  let originalState;

  try {
    if (lock.document) {
      rooms.set(roomCode, lock.document.state);
      originalState = JSON.stringify(lock.document.state);
      if (lock.document.state.scoreNeedsSync) {
        await saveEventScore(scores, lock.document.state);
        lock.document.state.scoreNeedsSync = false;
      }
    } else {
      rooms.delete(roomCode);
    }
    await action();
    const room = rooms.get(roomCode);
    if (lock.document && room) {
      if (room.scoreNeedsSync) {
        await saveEventScore(scores, room);
        room.scoreNeedsSync = false;
      }
      if (JSON.stringify(room) !== originalState) {
        await saveRoom(roomCollection, roomCode, lock.owner, room);
      }
    }
    completed = true;
  } finally {
    try {
      await releaseRoomLock(roomCollection, roomCode, lock.owner);
    } finally {
      rooms.delete(roomCode);
      deferred.restore();
    }
  }
  if (completed) deferred.flush();
}

if (require.main === module) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Jinx is running at http://localhost:${PORT}`);
  });
}

module.exports = handleRequest;
