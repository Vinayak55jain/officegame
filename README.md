# Jinx

A quiet co-op picture puzzle for 2–6 players. Each player sees a different part of a hidden picture. Tap the squares you think your team is building; matching taps create a Jinx.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm test
npm start
```

Set `MONGODB_URI` to your MongoDB Atlas connection string before starting the server. In PowerShell:

```powershell
$env:MONGODB_URI = "mongodb+srv://..."
$env:MONGODB_DB = "jinx"
npm start
```

Open `http://localhost:3000` and join the same room from multiple browsers or phones on the same network. Set `PORT` to change the server port.

## How to play

- Create a team and share its room code or QR code.
- Add 2–6 players. Tournament teams have exactly four players.
- Each round, tap one square you can see within 15 seconds.
- A square tapped by one player fills. Matching taps Jinx and lock that square for the next round; the players who matched sit out with a red screen while teammates can still pick. New collisions are counted each round.
- Finish three pictures. The team scores together.

## MongoDB and realtime

Rooms, events, and tournament scores are stored in MongoDB. Room updates use a database lock so requests from different Vercel function instances cannot overwrite one another. Room, event, and score documents expire after 24 hours. The browser polls for updates, so no separate WebSocket service is required.

For Vercel, add `MONGODB_URI` and optionally `MONGODB_DB` under the project's Environment Variables, then redeploy. Keep the connection string private; do not commit it. Create a MongoDB database user with only the permissions the app needs and allow the Vercel deployment to reach the Atlas cluster. The `/api/*` rewrite routes nested room and event requests through the shared function.

The server sends each player only their own visible squares while the puzzle is in progress. The target picture is sent to clients only after that puzzle ends.
