// Duel engine: sealed-bid delivery orders, fully deterministic from the seed.
// 30 orders (size 1-5, ceiling 8-28), 24 capacity per bot per leg, cost is
// 3 points per capacity unit. A bid is valid only if cost < bid <= ceiling
// and the bot has capacity left. Lowest valid bid wins; equal bids go to
// Seat 1 (fixed seat priority). The sequence is played twice, seats swapped,
// so each bot holds Seat 1 for exactly one leg. Higher total wins the duel.

import { BOT_REGISTRY, botById, createBotForDuel, seededRng } from './bot-interface.js';

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 'Seat 1 wins ties';

export function generateOrderSequence(seed) {
  const rng = seededRng(`orders|${seed}`);
  return Array.from({ length: ORDERS_PER_DUEL }, (_, index) => ({
    index,
    size: 1 + Math.floor(rng() * 5),
    ceiling: 8 + Math.floor(rng() * 21),
  }));
}

export function validateBid(bid, order, capacityLeft) {
  const cost = COST_PER_UNIT * order.size;
  if (bid === null || bid === undefined) return { valid: false, why: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, why: 'bid is not an integer' };
  if (order.size > capacityLeft) return { valid: false, why: `needs ${order.size} capacity, only ${capacityLeft} left` };
  if (bid <= cost) return { valid: false, why: `bid ${bid} is not above cost ${cost}` };
  if (bid > order.ceiling) return { valid: false, why: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, why: 'valid bid' };
}

function playLeg(orders, seatBotIds, seed, leg) {
  const bots = seatBotIds.map((id) => createBotForDuel(id, seed, leg));
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const entries = orders.map((order) => {
    const bids = bots.map((bot, seat) =>
      bot({
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        size: order.size,
        ceiling: order.ceiling,
        cost: COST_PER_UNIT * order.size,
        capacityLeft: capacity[seat],
        score: score[seat],
      }));
    const checks = bids.map((bid, seat) => validateBid(bid, order, capacity[seat]));
    let winnerSeat = null;
    let reason;
    const validSeats = [0, 1].filter((seat) => checks[seat].valid);
    if (validSeats.length === 0) {
      reason = 'No valid bid — order unfilled, nobody pays or earns.';
    } else if (validSeats.length === 1) {
      winnerSeat = validSeats[0];
      reason = `Only valid bid wins (${botById(seatBotIds[1 - winnerSeat]).name} ${checks[1 - winnerSeat].why}).`;
    } else if (bids[0] === bids[1]) {
      winnerSeat = 0;
      reason = `Equal bids ${bids[0]} — fixed seat priority: Seat 1 (${botById(seatBotIds[0]).name}) wins the tie.`;
    } else {
      winnerSeat = bids[0] < bids[1] ? 0 : 1;
      reason = `Lowest valid bid wins: ${bids[winnerSeat]} beats ${bids[1 - winnerSeat]}.`;
    }
    let profit = 0;
    if (winnerSeat !== null) {
      profit = bids[winnerSeat] - COST_PER_UNIT * order.size;
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }
    return {
      leg, orderIndex: order.index, size: order.size, ceiling: order.ceiling,
      cost: COST_PER_UNIT * order.size,
      seats: seatBotIds.slice(), bids, valid: checks.map((c) => c.valid),
      bidWhy: checks.map((c) => c.why), winnerSeat,
      winner: winnerSeat === null ? null : seatBotIds[winnerSeat],
      profit, reason, capacityAfter: capacity.slice(), scoreAfter: score.slice(),
    };
  });
  return { leg, seats: seatBotIds.slice(), entries, score: score.slice(), capacityLeft: capacity.slice() };
}

export function duelLogHash(log) {
  const text = JSON.stringify(log.legs.map((leg) =>
    leg.entries.map((e) => [e.size, e.ceiling, e.bids, e.winner, e.profit])));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// runDuel(botA, botB, seed): leg 1 seats A in Seat 1, leg 2 swaps the seats.
export function runDuel(botAId, botBId, seed) {
  const orders = generateOrderSequence(seed);
  const legs = [
    playLeg(orders, [botAId, botBId], seed, 1),
    playLeg(orders, [botBId, botAId], seed, 2),
  ];
  const totals = { [botAId]: 0, [botBId]: 0 };
  for (const leg of legs) leg.seats.forEach((id, seat) => { totals[id] += leg.score[seat]; });
  const winner = totals[botAId] === totals[botBId] ? null
    : totals[botAId] > totals[botBId] ? botAId : botBId;
  const log = {
    format: 'botarena-duel-log/v1', seed: String(seed), botA: botAId, botB: botBId,
    seatPriority: SEAT_PRIORITY, orders, legs, totals, winner,
  };
  log.hash = duelLogHash(log);
  return log;
}

export function exportDuelLogJSON(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLogJSON(text) {
  const log = JSON.parse(text);
  if (log.format !== 'botarena-duel-log/v1') throw new Error('not a botarena-duel-log/v1 document');
  botById(log.botA); botById(log.botB);
  if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('log must hold exactly 2 legs');
  const recomputed = duelLogHash(log);
  if (recomputed !== log.hash) throw new Error(`hash mismatch: log says ${log.hash}, recomputed ${recomputed}`);
  return log;
}

// Round-robin leaderboard: every pair, both seat orders, fixed seed set.
export function runRoundRobinLeaderboard(seeds = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
  const table = new Map(BOT_REGISTRY.map((b) => [b.id,
    { id: b.id, name: b.name, color: b.color, played: 0, won: 0, drawn: 0, lost: 0, points: 0, scoreSum: 0 }]));
  for (let i = 0; i < BOT_REGISTRY.length; i++) {
    for (let j = i + 1; j < BOT_REGISTRY.length; j++) {
      for (const seed of seeds) {
        for (const [a, b] of [[BOT_REGISTRY[i].id, BOT_REGISTRY[j].id], [BOT_REGISTRY[j].id, BOT_REGISTRY[i].id]]) {
          const duel = runDuel(a, b, seed);
          for (const id of [a, b]) {
            const row = table.get(id);
            row.played++;
            row.scoreSum += duel.totals[id];
            if (duel.winner === null) { row.drawn++; row.points += 1; }
            else if (duel.winner === id) { row.won++; row.points += 3; }
            else row.lost++;
          }
        }
      }
    }
  }
  return [...table.values()]
    .map((row) => ({ ...row, avgScore: row.scoreSum / row.played }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
}

// Version comparison: X and Y face the same opponents on the same seeds.
export function compareBotVersions(versionX, versionY, opponents, seeds = [101, 102, 103, 104, 105, 106, 107, 108]) {
  const sides = { x: { id: versionX, won: 0, drawn: 0, lost: 0, score: 0 },
                  y: { id: versionY, won: 0, drawn: 0, lost: 0, score: 0 } };
  const changedOrders = [];
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const duelX = runDuel(versionX, opponent, seed);
      const duelY = runDuel(versionY, opponent, seed);
      for (const [side, duel, id] of [['x', duelX, versionX], ['y', duelY, versionY]]) {
        sides[side].score += duel.totals[id];
        if (duel.winner === null) sides[side].drawn++;
        else if (duel.winner === id) sides[side].won++;
        else sides[side].lost++;
      }
      for (let leg = 0; leg < 2; leg++) {
        for (let k = 0; k < ORDERS_PER_DUEL; k++) {
          const ex = duelX.legs[leg].entries[k];
          const ey = duelY.legs[leg].entries[k];
          const outcome = (e, id) => (e.winner === id ? `won +${e.profit}` : e.winner === null ? 'unfilled' : 'lost');
          if (outcome(ex, versionX) !== outcome(ey, versionY)) {
            changedOrders.push({
              opponent, seed, leg: leg + 1, orderIndex: k, size: ex.size, ceiling: ex.ceiling,
              xBid: ex.seats[0] === versionX ? ex.bids[0] : ex.bids[1], xOutcome: outcome(ex, versionX),
              yBid: ey.seats[0] === versionY ? ey.bids[0] : ey.bids[1], yOutcome: outcome(ey, versionY),
            });
          }
        }
      }
    }
  }
  return { sides, scoreDiff: sides.y.score - sides.x.score, changedOrders, opponents, seeds };
}
