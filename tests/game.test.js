const test = require("node:test");
const assert = require("node:assert/strict");
const { makeVisibility, puzzleScore, resolveRound } = require("../lib/game");
const restoreApiPath = require("../lib/vercel-api-path");

test("rewritten API paths preserve route segments and original query parameters", () => {
  const request = {
    url: "/api/index?__apiPath=rooms/EV285&token=room-token",
    headers: { host: "officegame-five.vercel.app" }
  };

  restoreApiPath(request);

  assert.equal(request.url, "/api/rooms/EV285?token=room-token");
});

test("one tap fills a square while matching taps jinx and lock it", () => {
  const result = resolveRound({ a: 4, b: 7, c: 7 }, [1]);
  assert.deepEqual(result, { filled: [1, 4], locked: [7], jinxedPlayers: ["b", "c"] });
});

test("a jinxed square is not filled again by the resolver", () => {
  assert.deepEqual(resolveRound({ a: 3, b: 3 }, [3]), {
    filled: [3],
    locked: [3],
    jinxedPlayers: ["a", "b"]
  });
});

test("unique picks fill without jinxing their players", () => {
  assert.deepEqual(resolveRound({ a: 3, b: 4 }, []), {
    filled: [3, 4],
    locked: [],
    jinxedPlayers: []
  });
});

test("a later round calculates a new Jinx independently", () => {
  const first = resolveRound({ p1: 5, p2: 5, p3: 8, p4: 9 }, []);
  const second = resolveRound({ p3: 11, p4: 11 }, first.filled);

  assert.deepEqual(first.jinxedPlayers, ["p1", "p2"]);
  assert.deepEqual(second.locked, [11]);
  assert.deepEqual(second.jinxedPlayers, ["p3", "p4"]);
});

test("puzzle score applies jinx penalty and completion speed bonus", () => {
  assert.equal(puzzleScore(16, 2, 4), 16 * 100 - 2 * 30 + 6 * 150);
  assert.equal(puzzleScore(10, 1, 5), 970);
});

test("visibility assigns every target to exactly two players and is deterministic", () => {
  const solution = Array.from({ length: 16 }, (_, index) => index);
  const first = makeVisibility(solution, 4, "event:0");
  const second = makeVisibility(solution, 4, "event:0");
  assert.deepEqual(first, second);
  for (const cell of solution) {
    assert.equal(first.filter((squares) => squares.includes(cell)).length, 2);
  }
});

test("two players both see every target square", () => {
  const solution = [2, 8, 13, 21];
  assert.deepEqual(makeVisibility(solution, 2, "room:0"), [solution, solution]);
});
