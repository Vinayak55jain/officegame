function resolveRound(picks, filled) {
  const counts = new Map();
  const playersByCell = new Map();
  for (const [playerId, cell] of Object.entries(picks)) {
    counts.set(cell, (counts.get(cell) || 0) + 1);
    if (!playersByCell.has(cell)) playersByCell.set(cell, []);
    playersByCell.get(cell).push(playerId);
  }

  const newFilled = [...filled];
  const locked = [];
  const jinxedPlayers = [];
  for (const [cell, count] of counts) {
    if (count === 1) {
      if (!newFilled.includes(cell)) newFilled.push(cell);
    } else {
      locked.push(cell);
      jinxedPlayers.push(...playersByCell.get(cell));
    }
  }
  return { filled: newFilled, locked, jinxedPlayers };
}

function puzzleScore(filled, jinxes, rounds) {
  const bonus = filled === 16 ? (10 - rounds) * 150 : 0;
  return filled * 100 - jinxes * 30 + bonus;
}

function makeVisibility(solution, playerCount, seed) {
  if (playerCount === 2) {
    return [solution.slice(), solution.slice()];
  }

  const pairs = [];
  for (let first = 0; first < playerCount; first += 1) {
    for (let second = first + 1; second < playerCount; second += 1) {
      pairs.push([first, second]);
    }
  }

  const cells = seededShuffle(solution, seed);
  const visible = Array.from({ length: playerCount }, () => []);
  cells.forEach((cell, index) => {
    const pair = pairs[index % pairs.length];
    visible[pair[0]].push(cell);
    visible[pair[1]].push(cell);
  });
  return visible;
}

function seededShuffle(values, seed) {
  let state = 2166136261;
  for (const character of seed) {
    state ^= character.charCodeAt(0);
    state = Math.imul(state, 16777619);
  }
  const result = values.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    const random = ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    const other = Math.floor(random * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

module.exports = { makeVisibility, puzzleScore, resolveRound };
