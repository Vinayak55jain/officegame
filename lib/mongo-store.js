const crypto = require("node:crypto");
const { MongoClient } = require("mongodb");

const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
const LOCK_TTL_MS = 30_000;
const LOCK_WAIT_MS = 10_000;
const LOCK_RETRY_MS = 50;

let clientPromise;
let collectionsPromise;

function serviceError(message, status) {
  return Object.assign(new Error(message), { status });
}

async function getCollections() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw serviceError("MongoDB is not configured. Set MONGODB_URI.", 503);

  if (!clientPromise) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5_000 });
    clientPromise = client.connect().catch((error) => {
      clientPromise = null;
      console.error("MongoDB connection failed:", error);
      throw serviceError("Could not connect to MongoDB. Check MONGODB_URI and Atlas network access.", 503);
    });
  }

  const client = await clientPromise;
  if (!collectionsPromise) {
    const database = client.db(process.env.MONGODB_DB || "jinx");
    collectionsPromise = (async () => {
      const collections = {
        rooms: database.collection("rooms"),
        events: database.collection("events"),
        scores: database.collection("event_scores")
      };
      await Promise.all([
        collections.rooms.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        collections.events.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        collections.scores.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        collections.scores.createIndex({ eventCode: 1, roomCode: 1 }, { unique: true }),
        collections.rooms.createIndex({ lockExpiresAt: 1 })
      ]);
      return collections;
    })().catch((error) => {
      collectionsPromise = null;
      console.error("MongoDB collection initialization failed:", error);
      throw serviceError("Could not initialize MongoDB collections.", 503);
    });
  }
  return collectionsPromise;
}

async function acquireRoomLock(rooms, roomCode) {
  const owner = crypto.randomUUID();
  const waitUntil = Date.now() + LOCK_WAIT_MS;

  while (Date.now() < waitUntil) {
    const now = new Date();
    const acquired = await rooms.updateOne(
      {
        _id: roomCode,
        $or: [
          { lockExpiresAt: { $lte: now } },
          { lockToken: { $exists: false } }
        ]
      },
      {
        $set: {
          lockToken: owner,
          lockExpiresAt: new Date(now.getTime() + LOCK_TTL_MS),
          expiresAt: new Date(now.getTime() + ROOM_TTL_MS)
        }
      }
    );

    if (acquired.modifiedCount === 1) {
      const document = await rooms.findOne({ _id: roomCode, lockToken: owner });
      return { owner, document };
    }

    const exists = await rooms.findOne({ _id: roomCode }, { projection: { _id: 1 } });
    if (!exists) return { owner: null, document: null };
    await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
  }

  throw serviceError("This room is busy. Please retry your request.", 503);
}

async function saveRoom(rooms, roomCode, owner, state) {
  const now = Date.now();
  const result = await rooms.updateOne(
    { _id: roomCode, lockToken: owner },
    {
      $set: {
        state,
        updatedAt: new Date(now),
        expiresAt: new Date(now + ROOM_TTL_MS)
      }
    }
  );
  if (result.matchedCount !== 1) {
    throw serviceError("The room lock expired before the update was saved. Please retry.", 503);
  }
}

async function releaseRoomLock(rooms, roomCode, owner) {
  if (!owner) return;
  await rooms.updateOne(
    { _id: roomCode, lockToken: owner },
    { $unset: { lockToken: "", lockExpiresAt: "" } }
  );
}

async function saveEventScore(scores, room) {
  if (!room.eventCode || !["result", "done"].includes(room.phase)) return;
  const now = Date.now();
  await scores.updateOne(
    { eventCode: room.eventCode, roomCode: room.code },
    {
      $set: {
        team: room.teamName,
        score: room.totalScore,
        timeMs: room.totalTimeMs,
        puzzles: room.puzzle + 1,
        updatedAt: new Date(now),
        expiresAt: new Date(now + ROOM_TTL_MS)
      }
    },
    { upsert: true }
  );
}

module.exports = {
  acquireRoomLock,
  getCollections,
  releaseRoomLock,
  saveEventScore,
  saveRoom
};
