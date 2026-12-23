import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareBotVersions, exportDuelLogJSON, generateOrderSequence,
  importDuelLogJSON, runDuel, runRoundRobinLeaderboard, validateBid,
} from '../game/src/duel-engine.js';

test('order sequence: 30 orders, size 1-5, ceiling 8-28, deterministic', () => {
  const orders = generateOrderSequence('4242');
  assert.equal(orders.length, 30);
  for (const o of orders) {
    assert.ok(o.size >= 1 && o.size <= 5);
    assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
  }
  assert.deepEqual(generateOrderSequence('4242'), orders);
  assert.notDeepEqual(generateOrderSequence('4243'), orders);
});

test('determinism: same seed + bots = identical log and hash', () => {
  const a = runDuel('zufall-fix', 'taktik-v2', 'seed-1');
  const b = runDuel('zufall-fix', 'taktik-v2', 'seed-1');
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a, b);
  assert.match(a.hash, /^[0-9a-f]{8}$/);
});

test('seat swap: leg 2 seats are reversed, same orders both legs', () => {
  const duel = runDuel('sprint', 'marge', '99');
  assert.deepEqual(duel.legs[0].seats, ['sprint', 'marge']);
  assert.deepEqual(duel.legs[1].seats, ['marge', 'sprint']);
  for (let i = 0; i < 30; i++) {
    assert.equal(duel.legs[0].entries[i].size, duel.legs[1].entries[i].size);
    assert.equal(duel.legs[0].entries[i].ceiling, duel.legs[1].entries[i].ceiling);
  }
});

test('bid validation: cost, ceiling, capacity, pass, non-integer', () => {
  const order = { size: 2, ceiling: 20 }; // cost 6
  assert.equal(validateBid(null, order, 24).valid, false);
  assert.equal(validateBid(6, order, 24).valid, false);   // not above cost
  assert.equal(validateBid(21, order, 24).valid, false);  // above ceiling
  assert.equal(validateBid(10, order, 1).valid, false);   // not enough capacity
  assert.equal(validateBid(10.5, order, 24).valid, false);
  assert.equal(validateBid(10, order, 24).valid, true);
});

test('scoring and capacity: winner pays capacity, earns bid - cost', () => {
  const duel = runDuel('kalkuel', 'zufall-fix', '4242');
  for (const leg of duel.legs) {
    const spent = [0, 0], earned = [0, 0];
    for (const e of leg.entries) {
      assert.ok(e.capacityAfter[0] >= 0 && e.capacityAfter[1] >= 0);
      if (e.winnerSeat !== null) {
        assert.equal(e.profit, e.bids[e.winnerSeat] - e.cost);
        assert.ok(e.profit > 0);
        spent[e.winnerSeat] += e.size;
        earned[e.winnerSeat] += e.profit;
      } else {
        assert.equal(e.profit, 0);
        assert.ok(!e.valid[0] && !e.valid[1]);
      }
      assert.deepEqual(e.capacityAfter, [24 - spent[0], 24 - spent[1]]);
      assert.deepEqual(e.scoreAfter, earned);
    }
    assert.deepEqual(leg.score, earned);
  }
  assert.equal(duel.totals.kalkuel + duel.totals['zufall-fix'],
    duel.legs.reduce((s, l) => s + l.score[0] + l.score[1], 0));
});

test('lowest valid bid wins; ties go to Seat 1', () => {
  for (const seed of ['1', '2', '3', '4', '5']) {
    const duel = runDuel('sprint', 'sprint', seed); // identical bids -> ties
    for (const leg of duel.legs) {
      for (const e of leg.entries) {
        if (e.valid[0] && e.valid[1] && e.bids[0] === e.bids[1]) {
          assert.equal(e.winnerSeat, 0);
        }
      }
    }
  }
});

test('round-robin leaderboard: 6 bots, 120 duels each, points add up', () => {
  const rows = runRoundRobinLeaderboard();
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.equal(r.played, 120);
    assert.equal(r.won + r.drawn + r.lost, 120);
    assert.equal(r.points, r.won * 3 + r.drawn);
    assert.ok(r.avgScore > 0);
  }
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].points >= rows[i].points);
});

test('version comparison: same opponents/seeds, diff and changed orders', () => {
  const cmp = compareBotVersions('taktik-v1', 'taktik-v2', ['sprint', 'marge', 'kalkuel']);
  assert.equal(cmp.scoreDiff, cmp.sides.y.score - cmp.sides.x.score);
  assert.ok(cmp.changedOrders.length > 0);
  for (const side of [cmp.sides.x, cmp.sides.y]) {
    assert.equal(side.won + side.drawn + side.lost, 24);
  }
  for (const c of cmp.changedOrders) assert.notEqual(c.xOutcome, c.yOutcome);
});

test('export/import round-trip verifies the hash; tampering is rejected', () => {
  const duel = runDuel('taktik-v2', 'kalkuel', '4242');
  const imported = importDuelLogJSON(exportDuelLogJSON(duel));
  assert.deepEqual(imported, duel);
  const tampered = exportDuelLogJSON(duel).replace('"profit": 5', '"profit": 6');
  if (tampered !== exportDuelLogJSON(duel)) {
    // profit is not part of the hash input via bids/winner; tamper a bid instead
  }
  const obj = JSON.parse(exportDuelLogJSON(duel));
  obj.legs[0].entries[0].bids[0] = 999;
  assert.throws(() => importDuelLogJSON(JSON.stringify(obj)), /hash mismatch/);
  assert.throws(() => importDuelLogJSON('{"format":"nope"}'), /not a botarena/);
});
