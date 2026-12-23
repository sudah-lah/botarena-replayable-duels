// Bot interface: a bot is a JavaScript function (state) => bid | null.
// state = { orderIndex, ordersLeft, size, ceiling, cost, capacityLeft, score }
// Return an integer bid (valid only if cost < bid <= ceiling and size <=
// capacityLeft), or null to pass. Bots must be deterministic: any randomness
// comes from the seeded rng handed to the factory, never Math.random.

export function hashSeedString(text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

export function seededRng(seedText) {
  let a = hashSeedString(seedText) % 4294967296;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clampBid = (state, bid) =>
  bid > state.cost && bid <= state.ceiling && state.size <= state.capacityLeft ? bid : null;

// Sprint: bids the lowest valid price to win volume; profit is 1 per order.
function makeSprintBot() {
  return (state) => clampBid(state, state.cost + 1);
}

// Marge: bids for margin, asking ~55% of the headroom above cost.
function makeMargeBot() {
  return (state) => {
    const headroom = state.ceiling - state.cost;
    if (headroom < 3) return null;
    return clampBid(state, state.cost + Math.max(2, Math.round(headroom * 0.55)));
  };
}

// Taktik: adapts markup to scarcity — capacity left vs orders still to come.
// v1 reacts late, v2 prices scarcity earlier and protects late capacity.
function makeTaktikBot(version) {
  return (state) => {
    const headroom = state.ceiling - state.cost;
    if (headroom < 1) return null;
    const demandLeft = state.ordersLeft * 3; // average order size is 3
    const abundance = state.capacityLeft / Math.max(1, demandLeft);
    const base = version === 2 ? 0.34 : 0.22;
    const scarcityLift = version === 2 ? 0.5 : 0.38;
    const share = Math.min(0.85, base + Math.max(0, 0.8 - abundance) * scarcityLift);
    if (version === 2 && abundance < 0.35 && headroom < 4) return null;
    return clampBid(state, state.cost + Math.max(1, Math.round(headroom * share)));
  };
}

// Zufall-fix: seeded pseudo-random markup, passes about one order in six.
function makeZufallFixBot(rng) {
  return (state) => {
    const headroom = state.ceiling - state.cost;
    if (headroom < 1 || rng() < 0.16) return null;
    return clampBid(state, state.cost + 1 + Math.floor(rng() * headroom));
  };
}

// Kalkül: value-density aware. Skips bulky low-ceiling orders while capacity
// is scarce, otherwise undercuts the expected margin bid by a step.
function makeKalkuelBot() {
  return (state) => {
    const headroom = state.ceiling - state.cost;
    if (headroom < 2) return null;
    const density = headroom / state.size;
    const demandLeft = state.ordersLeft * 3;
    const abundance = state.capacityLeft / Math.max(1, demandLeft);
    if (density < 1.1 && abundance < 0.75 && state.ordersLeft > 6) return null;
    // Endgame: capacity that survives the leg is worthless, so spend it —
    // bid the minimum valid price to convert leftovers into points.
    if (state.ordersLeft <= 3 && abundance > 0.9) return clampBid(state, state.cost + 1);
    const share = density > 3 ? 0.42 : 0.3;
    return clampBid(state, state.cost + Math.max(2, Math.round(headroom * share)));
  };
}

export const BOT_REGISTRY = [
  { id: 'sprint', name: 'Sprint', tagline: 'lowest valid bid, wins volume', color: '#ffb02e', make: () => makeSprintBot() },
  { id: 'marge', name: 'Marge', tagline: 'bids for margin, ~55% of headroom', color: '#ff5d8f', make: () => makeMargeBot() },
  { id: 'taktik-v1', name: 'Taktik v1', tagline: 'scarcity-aware markup, reacts late', color: '#2ee6a8', make: () => makeTaktikBot(1) },
  { id: 'taktik-v2', name: 'Taktik v2', tagline: 'prices scarcity earlier, guards capacity', color: '#37c8ff', make: () => makeTaktikBot(2) },
  { id: 'zufall-fix', name: 'Zufall-fix', tagline: 'seeded pseudo-random markup', color: '#b78bff', make: (rng) => makeZufallFixBot(rng) },
  { id: 'kalkuel', name: 'Kalkül', tagline: 'value-density aware, skips bad bulk', color: '#ffe45e', make: () => makeKalkuelBot() },
];

export function botById(id) {
  const bot = BOT_REGISTRY.find((b) => b.id === id);
  if (!bot) throw new Error(`unknown bot: ${id}`);
  return bot;
}

// Fresh bot instance for one leg of one duel, so seeded bots replay exactly.
export function createBotForDuel(botId, seed, leg) {
  const rng = seededRng(`${seed}|${botId}|leg${leg}`);
  return botById(botId).make(rng);
}
