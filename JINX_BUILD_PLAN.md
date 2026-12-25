# Jinx: Build Plan

A silent co-op puzzle for teams. Each player joins from a phone browser, and the team fills a hidden picture without talking.

**Deadline:** Saturday 26 December 2026, 12:00 IST
**Submit:** live link, repo, README

---

## 1. Game rules (the spec)

| Item | Rule |
|---|---|
| Team | 2 to 6 for casual play, exactly 4 in tournaments |
| Board | 6×6, with a hidden picture of 16 squares |
| Visibility | Each picture square is shown to exactly 2 players (with 2 players, both see everything) |
| Turn | Tap one square you can see, within 15 s |
| Reveal | 3 s. The round ends early if everyone has tapped |
| One tapper | Square is filled |
| Two or more tappers | **Jinx**: square stays empty and is locked for the next round |
| No tap | You skip the round |
| Puzzle ends | All 16 filled, or 10 rounds used |
| Game | 3 puzzles |
| Winner | The whole team (no individual winner) |

**Score per puzzle:** `filled × 100 − jinxes × 30`, plus `(10 − roundsUsed) × 150` if completed. One jinxed square counts as one jinx. Maximum is 2500.

**Tie-break:** lower total tapping time (sum of each round's duration).

## 2. Scope

**Must have:** create/join room, QR code, lobby, game loop, scoring, reconnect, tournament leaderboard.

**Nice to have (only if everything above works):** sounds, vibration, "Best Mind Reader" badge.

**Not building:** logins, chat, puzzle editor, admin dashboard.

## 3. Tech choices

| Part | Choice | Why |
|---|---|---|
| App | Next.js (App Router) + TypeScript | UI and server in one repo |
| Realtime | WebSockets on Vercel Functions via `upgradeWebSocket()` | No separate server to host |
| Shared state | Upstash Redis (`ioredis`) | Players in one room may connect to different instances |
| Validation | `zod` | Never trust client messages |
| QR | `qrcode.react` | Quick joining |
| Tests | `vitest` | Covers the game logic |

Vercel notes ([WebSocket docs](https://vercel.com/docs/functions/websockets)):
- Fluid compute must be on.
- Connections close when the function reaches its maximum duration, so the client **must** reconnect.
- Nothing important can live only in server memory.
- Next.js support uses a Vercel-specific helper, so run locally with `vercel dev`, not `next dev`.

## 4. Architecture

```
Phone ──WebSocket──► /api/ws (instance A) ─┐
                                           ├──► Redis: room state + pub/sub
Phone ──WebSocket──► /api/ws (instance B) ─┘
```

1. A phone sends an action.
2. The server takes a short Redis lock on the room, updates the state and saves it.
3. It publishes "room X changed".
4. Every instance with players in room X loads the state and sends each player **their own view**.

**Two decisions to explain in the walkthrough**

- **The picture never reaches the browser.** Each phone receives only its own squares, so dev tools can't reveal the rest.
- **No server timers.** The room stores `deadline`. When it passes, phones send `tick`, and the server resolves the round once. Duplicate ticks do nothing.

## 5. Folder structure

```
app/
  page.tsx                  create or join
  room/[code]/page.tsx      lobby, board, results
  event/[code]/page.tsx     tournament leaderboard
  api/ws/route.ts           WebSocket endpoint
lib/
  game.ts                   pure rules (no Redis, no network)
  puzzles.ts                pictures and visibility split
  store.ts                  Redis read, write, lock, pub/sub
  protocol.ts               message schemas
components/                 Board, Lobby, Timer, Scoreboard
tests/game.test.ts
```

## 6. Data model

```ts
type Room = {
  code: string; eventCode?: string;
  phase: 'lobby' | 'picking' | 'reveal' | 'done';
  players: { id: string; token: string; name: string; seat: number }[];
  puzzle: number; round: number; deadline: number;
  filled: number[]; locked: number[];
  picks: Record<string, number>;   // secret until reveal
  jinxes: number; score: number; timeMs: number;
};
```

Redis keys: `room:{code}`, `lock:{code}`, `event:{code}:board` (sorted set). Set a 24 h expiry on all of them.

## 7. Messages

| Client → server | Data |
|---|---|
| `create` | name, eventCode? |
| `join` | code, name, token? |
| `start` | host only |
| `pick` | cell (0–35), round |
| `tick` | round |

| Server → client | Data |
|---|---|
| `state` | your squares, filled, locked, phase, round, deadline, score, who has tapped (not where) |
| `error` | message |

## 8. Core logic

```ts
// lib/game.ts
export function resolveRound(
  picks: Record<string, number>, filled: number[]
) {
  const count = new Map<number, number>();
  for (const cell of Object.values(picks))
    count.set(cell, (count.get(cell) ?? 0) + 1);

  const newFilled = [...filled];
  const locked: number[] = [];
  for (const [cell, n] of count) {
    if (n === 1) newFilled.push(cell);
    else locked.push(cell);
  }
  return { filled: newFilled, locked };
}

export function puzzleScore(
  filled: number, jinxes: number, rounds: number
) {
  const bonus = filled === 16 ? (10 - rounds) * 150 : 0;
  return filled * 100 - jinxes * 30 + bonus;
}
```

The server rejects a pick if the phase is wrong, the round is old, the player can't see that square, or it is filled or locked.

**Visibility split:** shuffle the 16 squares with a seed. Give them in turn to the seat pairs (for 4 players: 01, 23, 02, 13, 03, 12). Each player then sees 8. Seed = `eventCode + puzzleNumber`, so all teams get the same split.

## 9. WebSocket endpoint

```ts
// app/api/ws/route.ts
import { upgradeWebSocket, type WebSocketData } from '@vercel/functions';

export const maxDuration = 300;

export async function GET() {
  return upgradeWebSocket((ws) => {
    ws.on('message', (data: WebSocketData) => {
      // parse with zod → lock room → apply → save → publish
    });
    ws.on('close', () => {
      // mark disconnected, but keep the seat
    });
  });
}
```

Client rules:
- Connect to `wss://` + `location.host` + `/api/ws` (`ws://` locally).
- Save `token` in `localStorage`.
- On close, reconnect after 1 s, 2 s, 4 s (up to 10 s), then send `join` with the token.

## 10. Screens

1. **Home:** name, "Create team" or "Join".
2. **Lobby:** room code, QR, player list, Start button.
3. **Game:** 6×6 board, countdown, round number, tap ticks for teammates.
4. **Reveal:** filled squares pop, jinxed squares shake.
5. **Result:** picture, score, next puzzle.
6. **Leaderboard:** large text for a projector.

Design for a 360 px wide screen, with squares at least 44 px. Use icons as well as colour to show state.

## 11. Tournament mode

1. The organiser creates an event and gets an event code and leaderboard link.
2. Each team creates a room with that code.
3. All teams start at about the same time, so answers can't be passed around.
4. After each puzzle, the team total goes into the sorted set.
5. The leaderboard page updates live, ordered by score, then time.

## 12. Deploy on Vercel

1. Create the app: `npx create-next-app@latest jinx --typescript`
2. Install: `npm i @vercel/functions ws ioredis zod qrcode.react` and `npm i -D vitest`
3. Push to GitHub.
4. In Vercel, choose **Add New → Project** and import the repo.
5. Add **Upstash for Redis** from the Marketplace and connect it to the project.
6. Check that `REDIS_URL` is set and Fluid compute is enabled.
7. Run locally: `npx vercel link`, `npx vercel env pull .env.local`, `npx vercel dev`
8. Deploy: push to `main`.
9. Open the live link on two phones using mobile data.
10. Make sure the link opens in a private window without a Vercel login.

**Deploy an empty WebSocket echo first.** Find hosting problems early, not tomorrow morning.

## 13. Schedule

| When | Task | Done when |
|---|---|---|
| Fri, block 1 | Setup, deploy echo | Two phones get replies from the live link |
| Fri, block 2 | `game.ts`, `puzzles.ts`, tests | Tests pass |
| Fri, block 3 | Rooms, lobby, Redis | 4 phones see each other |
| Fri, block 4 | Game loop and board | One full puzzle works |
| Fri, evening | Reconnect, scoring, leaderboard | Two teams finish a game |
| Fri, night | Test with friends, fix bugs | No blockers |
| Sat, by 10:00 | README, final checks | Submitted before noon |

**If you fall behind:** drop sounds and badges first, then casual team sizes (support 4 only). If WebSockets still fail after block 1, poll the server every second instead and say so in the README.

## 14. Test checklist

- [ ] Two players tap the same square: jinx and lock
- [ ] Lock clears after one round
- [ ] Refresh mid-game keeps the same seat
- [ ] Phone locks and unlocks, then reconnects
- [ ] Double tap counts once
- [ ] A fifth player can't join a tournament team
- [ ] Two teams running together don't affect each other
- [ ] Network messages never contain the full picture
- [ ] Works on Android Chrome and iPhone Safari

## 15. README template

```markdown
# Jinx
A silent co-op puzzle for teams, played on phones.
**Live:** <link>

## How to play
<rules in 5 lines>

## Choices I made
- Co-op, so no one is left out
- Same puzzles for every team, so no brackets or waiting
- Server holds the answer, so phones can't cheat
- Redis for state, since instances don't share memory
- Influences: The Mind, Hanabi

## Limitations and next steps
<be honest>

## Run locally
<commands>
```

## 16. Walkthrough questions to prepare

- **Why WebSockets?** Everyone needs the reveal at the same moment.
- **What if two picks arrive together?** The room lock makes updates happen one at a time.
- **What if a player disconnects?** The seat is kept, their turn is skipped, and the token restores them.
- **How does it scale?** Rooms are independent. More instances share state through Redis. Load test before claiming a number.
- **Can players cheat?** They can talk in real life, but they can't read hidden squares from the app.
