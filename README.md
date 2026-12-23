# BotArena — replayable sealed-bid duels

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sudah-lah/botarena-replayable-duels/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/sudah-lah/botarena-replayable-duels/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete, offline browser app where autonomous bot strategies duel over
sealed-bid delivery orders. Watch a duel live, replay any loss order by
order from its seed, run a round-robin leaderboard, and compare two versions
of a bot on identical tasks.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity**
  units and pays at most **8–28 points** (the price ceiling).
- Each bot starts each leg with **24 capacity** units. Cost is **3 points
  per capacity unit**.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, then submit one hidden integer bid — or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and
  the bot has **enough capacity** left. The **lowest valid bid wins**; equal
  bids go to **Seat 1** (fixed seat priority, shown in the UI).
- The winner spends the capacity and earns **bid − cost**. An order with no
  valid bid goes to nobody.
- The same order sequence is played **twice with the seats swapped**, so each
  bot holds Seat 1 for exactly one leg. Higher total wins; equal totals draw.

Built-in deterministic bots: **Sprint** (lowest valid bid, wins volume),
**Marge** (bids for margin), **Taktik v1 / v2** (scarcity-aware markup),
**Zufall-fix** (seeded pseudo-random) and **Kalkül** (value-density aware).

## Screens

1. **Arena** — pick bot A, bot B and a seed; play, pause, step forward/back
   through all 60 orders with both bids, the winner, capacity and running
   score visible. Seed and duel-log hash are always on screen.
2. **Replay** — load any duel from its seed, step through every order, and
   read why each order was won or lost. Seed and log hash in large type.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, seeds 11–22) with W/D/L, league points (3/1) and average score.
4. **Version comparison** — version X vs version Y against the same three
   opponents on the same seeds (101–108), with the score difference and every
   order whose result changed.
5. **Developer** — the bot interface, how to add a bot, and JSON
   export/import of a full duel log (import verifies the log hash).

Determinism is absolute: the same seed and the same two bots always produce
exactly the same duel log and the same short hash.

## How to open the app

No build step, no network, no dependencies. Serve the `game/` folder with
any static server and open it in desktop Chrome:

```sh
cd game
python3 -m http.server 8080
# open http://localhost:8080
```

(Chrome does not load ES modules from a double-clicked file, hence the tiny
static server.) Screenshot presets: `?shot=arena|replay|leaderboard|version&seed=4242`.

## Bot interface

A bot is a JavaScript function that receives the visible state and returns
an integer bid, or `null` to pass:

```js
function myBot(state) {
  // state = { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft, score }
  const headroom = state.ceiling - state.cost;
  if (headroom < 2) return null;               // pass
  return state.cost + Math.ceil(headroom * 0.4);
}
```

A bid is valid only if `cost < bid <= ceiling` and `size <= capacityLeft`.
Bots must be deterministic — never `Math.random`; seeded bots receive an
`rng` from their factory (see Zufall-fix in `game/src/bot-interface.js`).

## How to add a bot

1. Write its factory in `game/src/bot-interface.js`
   (e.g. `const makeMyBot = (rng) => (state) => ...`).
2. Add one entry to `BOT_REGISTRY` with `id`, `name`, `tagline`, `color`
   and `make`.
3. Reload — the bot appears in every picker, the leaderboard and the
   version comparison. The engine (`game/src/duel-engine.js`) needs no
   changes: `runDuel(botA, botB, seed)`, `exportDuelLogJSON(log)` and
   `importDuelLogJSON(text)` work for any registered bot.

## Tests

```sh
node --test test/engine.test.mjs
```

Covers determinism (same seed → same log + hash), seat swap, bid validation,
capacity and scoring, the round-robin table, version-diff consistency and
export/import round-trip with hash verification.

## Entry program

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` to `/output` and writes `dossier.json` with the vendored
make.fun library in `vendor/makefun-game.ts`, unchanged.
Local check: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.

## License

MIT — see `LICENSE`. No third-party libraries; everything is hand-written
vanilla JS/CSS.
