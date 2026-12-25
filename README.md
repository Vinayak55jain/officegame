# Jinx

A quiet co-op picture puzzle for 2–6 players. Each player sees a different part of a hidden picture. Tap the squares you think your team is building; matching taps create a Jinx.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install
npm test
npm start
```

Open `http://localhost:3000` and join the same room from multiple browsers or phones on the same network. Set `PORT` to change the server port.

## How to play

- Create a team and share its room code or QR code.
- Add 2–6 players. Tournament teams have exactly four players.
- Each round, tap one square you can see within 15 seconds.
- A square tapped by one player fills. Matching taps Jinx and lock that square for the next round; the players who matched sit out with a red screen while teammates can still pick. New collisions are counted each round.
- Finish three pictures. The team scores together.

## Storage and realtime

Room state and tournament scores currently live in server memory. They are lost when the Node process restarts, and this single-process setup is intended for local/demo use only. The browser polls for updates; this keeps the first version easy to run without a separate WebSocket or Redis service. For a deployed multi-instance game, move state to shared Redis or MongoDB and use a shared realtime transport.

The server sends each player only their own visible squares while the puzzle is in progress. The target picture is sent to clients only after that puzzle ends.
