const screen = document.querySelector("#screen");
let pollTimer;
let currentRoom;
let currentToken;
let busy = false;

const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const storedToken = (code) => localStorage.getItem(`jinx:${code}`);
const saveToken = (code, token) => localStorage.setItem(`jinx:${code}`, token);

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function showError(message) {
  const target = document.querySelector(".error");
  if (target) target.textContent = message;
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

function home() {
  stopPolling();
  currentRoom = null;
  const query = new URLSearchParams(location.search);
  const joinCode = query.get("room") || "";
  screen.innerHTML = `
    <article class="card">
      <div class="eyebrow">A co-op puzzle for 2–6 people</div>
      <h1>Think alike.<br>Stay quiet.</h1>
      <p>Each of you sees different squares. Tap the picture you think your team is building. One tap fills it. Matching taps make a Jinx.</p>
      <form class="form" id="create-form">
        <input name="name" maxlength="24" placeholder="Your name" autocomplete="name" required>
        <input name="teamName" maxlength="24" placeholder="Team name (optional)">
        <input name="eventCode" maxlength="5" placeholder="Tournament code (optional)">
        <button class="button" type="submit">Create a team</button>
      </form>
      <div class="divider"></div>
      <form class="form" id="join-form">
        <div class="row">
          <input name="room" maxlength="5" placeholder="Room code" value="${esc(joinCode)}" required>
          <input name="name" maxlength="24" placeholder="Your name" required>
        </div>
        <button class="button secondary" type="submit">Join a team</button>
      </form>
      <div class="divider"></div>
      <form class="form" id="event-form">
        <input name="name" maxlength="24" placeholder="Tournament name" required>
        <button class="button secondary" type="submit">Create tournament</button>
      </form>
      <p class="error" role="alert"></p>
    </article>`;

  document.querySelector("#create-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api("/api/rooms", { method: "POST", body: JSON.stringify({
        name: form.get("name"), teamName: form.get("teamName"), eventCode: form.get("eventCode")
      }) });
      saveToken(result.code, result.token);
      openRoom(result.code, result.token);
    } catch (error) { showError(error.message); }
  });
  document.querySelector("#join-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roomCode = String(form.get("room")).trim().toUpperCase();
    try {
      const result = await api(`/api/rooms/${encodeURIComponent(roomCode)}/join`, { method: "POST", body: JSON.stringify({
        name: form.get("name")
      }) });
      saveToken(result.code, result.token);
      openRoom(result.code, result.token);
    } catch (error) { showError(error.message); }
  });
  document.querySelector("#event-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      const result = await api("/api/events", { method: "POST", body: JSON.stringify({ name: form.get("name") }) });
      history.pushState({}, "", `/event/${result.eventCode}`);
      renderLeaderboard(result.eventCode);
    } catch (error) { showError(error.message); }
  });
}

function openRoom(code, token) {
  currentRoom = code;
  currentToken = token;
  history.pushState({}, "", `/room/${code}`);
  renderRoom();
}

async function renderRoom() {
  if (!currentRoom || busy) return;
  try {
    const room = await api(`/api/rooms/${encodeURIComponent(currentRoom)}?token=${encodeURIComponent(currentToken)}`);
    if (!currentRoom) return;
    renderRoomState(room);
    const delay = room.phase === "picking" ? 350 : 850;
    pollTimer = setTimeout(renderRoom, delay);
  } catch (error) {
    stopPolling();
    screen.innerHTML = `<article class="card"><div class="eyebrow">Room ${esc(currentRoom)}</div><h2>Can't load this team</h2><p>${esc(error.message)}</p><button class="button secondary" id="back-home">Back to home</button></article>`;
    document.querySelector("#back-home").addEventListener("click", () => { history.pushState({}, "", "/"); home(); });
  }
}

function renderRoomState(room) {
  document.body.classList.toggle("jinxed-turn", room.phase === "picking" && room.youAreJinxed);
  if (room.phase === "lobby") return renderLobby(room);
  if (room.phase === "result" || room.phase === "done") return renderResult(room);
  return renderGame(room);
}

function renderLobby(room) {
  const minimum = room.minimumPlayers;
  const ready = room.players.length >= minimum;
  screen.innerHTML = `
    <article class="card">
      <div class="eyebrow">Team lobby${room.eventCode ? " · Tournament " + esc(room.eventCode) : ""}</div>
      <h1>${esc(room.teamName)}</h1>
      <div class="code">${esc(room.code)}</div>
      <div class="qr-layout"><img id="room-qr" alt="QR code to join this room"><p>Scan to join on your phone, or share room code <strong>${esc(room.code)}</strong>.</p></div>
      <h2>Players <span class="mono">${room.players.length}/${room.maximumPlayers}</span></h2>
      <ul class="player-list">${room.players.map((player) => `<li class="player"><span class="seat">${player.seat + 1}</span><span>${esc(player.name)}</span>${player.seat === 0 ? '<span class="host-tag">HOST</span>' : ""}</li>`).join("")}</ul>
      <p class="footnote">${room.eventCode ? "Tournament teams need exactly 4 players." : `At least ${minimum} players to start. Up to ${room.maximumPlayers} can play.`}</p>
      ${room.isHost ? '<button class="button" id="start-game" ' + (!ready ? "disabled" : "") + '>Start game</button>' : '<p class="statusline">Waiting for the host to start…</p>'}
      <p class="error" role="alert"></p>
    </article>`;
  api(`/api/rooms/${encodeURIComponent(room.code)}/qr`).then((qr) => {
    const image = document.querySelector("#room-qr");
    if (image) image.src = qr.dataUrl;
  }).catch((error) => showError(error.message));
  const start = document.querySelector("#start-game");
  if (start) start.addEventListener("click", () => roomAction("start", {}));
}

function boardMarkup(room, mode) {
  const visible = new Set(room.yourSquares || []);
  const filled = new Set(room.filled || []);
  const locked = new Set(room.locked || []);
  const solution = new Set(room.solution || []);
  const picked = new Set(room.picks || []);
  return `<div class="board" role="grid" aria-label="Six by six puzzle board">${Array.from({ length: 36 }, (_, cell) => {
    const classes = ["cell"];
    if (mode === "game" && visible.has(cell)) classes.push("own");
    if (filled.has(cell)) classes.push("filled");
    if (locked.has(cell)) classes.push("locked");
    if (mode === "result" && solution.has(cell)) classes.push("target");
    const canPick = mode === "game" && room.phase === "picking" && !room.youAreJinxed && visible.has(cell) && !filled.has(cell) && !locked.has(cell) && !room.youHaveTapped;
    const marked = mode === "reveal" && picked.has(cell);
    return `<button class="${classes.join(" ")}${marked ? " target" : ""}" data-cell="${cell}" aria-label="Square ${cell + 1}${visible.has(cell) ? ", visible to you" : ""}" ${canPick ? "" : "disabled"}></button>`;
  }).join("")}</div>`;
}

function renderGame(room) {
  const now = Date.now();
  const remaining = room.phase === "picking" ? Math.max(0, Math.ceil((room.deadline - now) / 1000)) : 0;
  const percent = Math.max(0, Math.min(100, (room.deadline - now) / 150));
  const jinxedNames = room.players.filter((player) => player.isJinxed).map((player) => player.name);
  const status = room.phase === "reveal"
    ? jinxedNames.length
      ? `Jinx! ${jinxedNames.join(" and ")} sit out next round.`
      : `Round reveal · ${room.picks.length} tap${room.picks.length === 1 ? "" : "s"}`
    : room.youAreJinxed
      ? "You are Jinxed this round · your teammates can still play."
      : room.activePlayerCount === 0
        ? "Everyone is sitting out this Jinx round…"
        : room.tappedCount === room.activePlayerCount
          ? "Everyone who can play has picked · revealing…"
          : `${room.tappedCount} of ${room.activePlayerCount} active teammates picked`;
  screen.innerHTML = `
    <article class="card game-card${room.youAreJinxed ? " jinxed-screen" : ""}">
      <div class="game-head"><div><div class="eyebrow">Puzzle ${room.puzzle} of ${room.puzzleCount} · ${esc(room.puzzleName)}</div><h2>${esc(room.teamName)}</h2></div><div class="round-pill">ROUND ${room.round}/10</div></div>
      ${room.youAreJinxed ? '<div class="jinx-banner" role="status"><strong>JINXED · SIT THIS ROUND OUT</strong><span>Your turn returns next round.</span></div>' : ""}
      <div class="timer-wrap"><div class="timer-track"><div class="timer-fill" style="width:${percent}%"></div></div><div class="timer-number">${room.phase === "picking" ? remaining + "s" : "•••"}</div></div>
      ${boardMarkup(room, room.phase === "reveal" ? "reveal" : "game")}
      <div class="statusline${room.youAreJinxed ? " jinx-status" : ""}">${esc(status)}</div>
      <div class="stats"><div class="stat"><strong>${room.filled.length}/16</strong><small>filled</small></div><div class="stat"><strong>${room.jinxes}</strong><small>jinxes</small></div><div class="stat"><strong>${room.score}</strong><small>team points</small></div></div>
      <p class="footnote">Tap a square you can see. Matching taps jinx it for one round.</p>
    </article>`;
  document.querySelectorAll(".cell:not(:disabled)").forEach((button) => {
    button.addEventListener("click", () => roomAction("pick", { cell: Number(button.dataset.cell), round: room.round }));
  });
}

function renderResult(room) {
  const done = room.phase === "done";
  screen.innerHTML = `
    <article class="card">
      <div class="eyebrow">${done ? "Three puzzles complete" : `Puzzle ${room.puzzle} complete`}</div>
      <h1>${done ? "Beautifully in sync." : esc(room.puzzleName)}</h1>
      <p>${done ? "Your team finished the whole game." : "Here's the hidden picture your team was building."}</p>
      <div class="board" aria-label="Completed picture">${Array.from({ length: 36 }, (_, cell) => `<div class="cell${room.solution.includes(cell) ? " target" : ""}"></div>`).join("")}</div>
      <div class="stats"><div class="stat"><strong>+${room.puzzleScore}</strong><small>this puzzle</small></div><div class="stat"><strong>${room.score}</strong><small>total points</small></div><div class="stat"><strong>${formatTime(room.totalTimeMs)}</strong><small>tap time</small></div></div>
      ${done ? '<p class="statusline">The whole team wins. Nice work.</p>' : room.isHost ? '<button class="button" id="next-puzzle">Start next puzzle</button>' : '<p class="statusline">Waiting for the host to start the next puzzle…</p>'}
      ${room.eventCode ? `<p class="footnote"><a href="/event/${encodeURIComponent(room.eventCode)}">Tournament leaderboard ↗</a></p>` : ""}
    </article>`;
  const next = document.querySelector("#next-puzzle");
  if (next) next.addEventListener("click", () => roomAction("next", {}));
}

function formatTime(milliseconds) {
  return `${(milliseconds / 1000).toFixed(1)}s`;
}

async function roomAction(action, data) {
  if (busy) return;
  busy = true;
  stopPolling();
  try {
    await api(`/api/rooms/${encodeURIComponent(currentRoom)}/${action}`, {
      method: "POST",
      body: JSON.stringify({ ...data, token: currentToken })
    });
  } catch (error) {
    showError(error.message);
  } finally {
    busy = false;
    renderRoom();
  }
}

async function renderLeaderboard(eventCode) {
  stopPolling();
  try {
    const result = await api(`/api/events/${encodeURIComponent(eventCode)}`);
    screen.innerHTML = `
      <article class="card">
        <div class="eyebrow">Tournament leaderboard</div>
        <h1>${esc(result.eventCode)}</h1>
        <p>Teams ranked by score, then fastest combined tapping time.</p>
        ${result.leaderboard.length ? `<table class="leaderboard"><thead><tr><th>#</th><th>Team</th><th>Played</th><th>Score</th></tr></thead><tbody>${result.leaderboard.map((row, index) => `<tr><td>${String(index + 1).padStart(2, "0")}</td><td>${esc(row.team)}<div class="mono">${esc(row.roomCode)} · ${formatTime(row.timeMs)}</div></td><td>${row.puzzles}/3</td><td>${row.score}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">No team scores yet. Create a team with this event code.</div>'}
        <div class="row"><a class="button secondary" href="/">Home</a><button class="button" id="refresh-board">Refresh</button></div>
      </article>`;
    document.querySelector("#refresh-board").addEventListener("click", () => renderLeaderboard(eventCode));
    pollTimer = setTimeout(() => renderLeaderboard(eventCode), 2500);
  } catch (error) {
    screen.innerHTML = `<article class="card"><div class="eyebrow">Tournament</div><h2>Leaderboard unavailable</h2><p>${esc(error.message)}</p><a class="button secondary" href="/">Back home</a></article>`;
  }
}

function startFromLocation() {
  const segments = location.pathname.split("/").filter(Boolean);
  if (segments[0] === "event" && segments[1]) return renderLeaderboard(segments[1].toUpperCase());
  if (segments[0] === "room" && segments[1]) {
    const token = storedToken(segments[1].toUpperCase());
    if (token) return openRoom(segments[1].toUpperCase(), token);
    const code = segments[1].toUpperCase();
    history.replaceState({}, "", `/?room=${encodeURIComponent(code)}`);
  }
  home();
}

window.addEventListener("popstate", startFromLocation);
startFromLocation();
