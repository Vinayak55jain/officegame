# Jinx

Jinx is a cooperative picture puzzle for 2–6 people. Each player gets a different view of the hidden picture and chooses a square they think belongs in it. The team wins by reading the clues, coordinating without giving everything away, and avoiding matching picks.

It works well as a short office break, a remote-team activity, or a friendly tournament. A full game has three picture puzzles: Rocket, Flower, and Cat.

## How to play

1. **Create a team.** One person opens the game, enters their name and optionally a team name, then selects **Create a team**. They become the host.
2. **Invite teammates.** Share the room code or QR code. Teammates open the same game, enter the code and their names, and join the lobby. Casual teams need at least 2 players and can have up to 6.
3. **Start the game.** When everyone is ready, the host starts the first puzzle.
4. **Read your clue and pick.** Each player sees only some of the picture's target squares. During each 15-second round, choose one visible square that you think belongs in the picture. The app does not show you the other players' views.
5. **See what happened.** A square chosen by exactly one player is filled. A square chosen by two or more players becomes a Jinx: it stays locked for the next round, and the players who matched sit out that one round. Their screens show the Jinx penalty; everyone else can keep playing. The Jinxed players can play again in the following round.
6. **Finish the picture.** Rounds continue until all 16 target squares are filled or 10 rounds have been played. The finished picture and puzzle score are then shown. The host continues to the next puzzle.
7. **Complete all three pictures.** The team's scores add together for the final result.

For two-player games, both players see all target squares. With 3–6 players, each target square is shown to two players, encouraging teammates to compare clues without seeing the whole picture.

## Scoring

Each puzzle is scored as:

```text
100 points for each filled square
- 30 points for each Jinxed square
+ completion bonus, if all 16 squares are filled
```

The completion bonus is 150 points for each round remaining out of 10: `(10 - rounds used) × 150`. For example, finishing in 4 rounds earns a 900-point completion bonus. A puzzle that reaches 10 rounds without filling all 16 squares gets no completion bonus. The team total is the sum of its three puzzle scores.

In tournament mode, the leaderboard ranks teams by total score; if scores tie, the lower recorded play time ranks first.

## Using Jinx for office fun time

Jinx is designed for a quick, low-pressure team activity. Plan for about **10–15 minutes**, including setup and a short chat afterward.

- **In person:** Put the game on a shared link or screen, then have each player use their own phone or browser so they see only their own clue. Share the room code or QR code to join.
- **Remote or hybrid:** Send the game link and room code in your team chat. Everyone can play from their own device.
- **Keep it cooperative:** As a house rule, agree not to call out your exact square while picks are open. Compare clues and laugh about Jinxes between rounds or puzzles. The app does not enforce quiet play.
- **Make it inclusive:** Keep participation optional, let people observe or switch out between games, and keep any prizes or team banter friendly.
- **For a larger group:** Create a tournament and have several four-person teams join with its tournament code. Teams play separately and compare scores on the shared leaderboard.

## Tournament mode

Create a tournament and share its tournament code with the teams. Each team creates a room using that code and must have exactly four players before starting. Teams play the same three-puzzle game; their progress and scores appear on the tournament leaderboard.

## Run locally

Requires Node.js 20 or newer and a MongoDB database.

```sh
npm install
npm test
npm start
```

Set `MONGODB_URI` before starting. `MONGODB_DB` is optional and defaults to `jinx`. In PowerShell:

```powershell
$env:MONGODB_URI = "mongodb+srv://<user>:<password>@<cluster>/<database>"
$env:MONGODB_DB = "jinx"
npm start
```

Open `http://localhost:3000`. To play across devices on the same network, open the host computer's local network address from each device. Set `PORT` to use a different local port.

The game requires MongoDB for room, event, and score data; API requests return an explicit service error if `MONGODB_URI` is missing or the database cannot be reached. There is no in-memory fallback.

## Deploy to Vercel

1. Add `MONGODB_URI` in the Vercel project's **Settings → Environment Variables**. Add `MONGODB_DB=jinx` if you want to set the database name explicitly.
2. Set the variables for the environments you use (Production and, if needed, Preview).
3. Deploy the current source.

Keep the connection string private and out of source control. Create a MongoDB database user with only the permissions the app needs, and configure Atlas network access so the Vercel deployment can connect.

The Vercel rewrite routes room and event API paths through the shared handler, including nested paths such as `/api/rooms/:code/join`. Deploy the updated `vercel.json` and `api/index.js` together for those routes to work.

## Data and privacy

Rooms, tournament events, and scores are stored in MongoDB. Room updates use a database lock so concurrent requests from separate Vercel instances do not overwrite each other. Room, event, and score documents expire after 24 hours. The browser polls for game updates; a WebSocket service is not required.

During a puzzle, the server sends each player only their own visible squares. The complete target picture is sent to players after that puzzle ends.
