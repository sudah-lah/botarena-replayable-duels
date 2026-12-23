// BotArena UI: five screens driven by the real duel engine.
// Arena (live duel) · Replay (seed + log hash) · Leaderboard (round-robin)
// · Version comparison · Developer (bot interface, export/import duel log).

import { BOT_REGISTRY, botById } from './bot-interface.js';
import {
  START_CAPACITY, compareBotVersions, exportDuelLogJSON, importDuelLogJSON,
  runDuel, runRoundRobinLeaderboard,
} from './duel-engine.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const params = new URLSearchParams(location.search);
const state = {
  screen: 'arena',
  botA: params.get('a') || 'taktik-v2',
  botB: params.get('b') || 'kalkuel',
  seed: params.get('seed') || '4242',
  cursor: 0,          // orders revealed, 0..60 (2 legs x 30)
  playing: false,
  timer: null,
  duel: null,
  versionX: 'taktik-v1',
  versionY: 'taktik-v2',
  opponents: ['sprint', 'marge', 'kalkuel'],
};
state.duel = runDuel(state.botA, state.botB, state.seed);

function botOptions(selected) {
  return BOT_REGISTRY.map((b) =>
    `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
}

function flatEntries(duel) {
  return duel.legs.flatMap((leg) => leg.entries);
}

// Cumulative score per bot and capacity in the current leg, at the cursor.
function snapshotAt(duel, cursor) {
  const entries = flatEntries(duel);
  const totals = { [duel.botA]: 0, [duel.botB]: 0 };
  let capacity = { [duel.botA]: START_CAPACITY, [duel.botB]: START_CAPACITY };
  let current = null;
  for (let i = 0; i < cursor; i++) {
    const e = entries[i];
    if (e.orderIndex === 0) capacity = { [duel.botA]: START_CAPACITY, [duel.botB]: START_CAPACITY };
    if (e.winner) totals[e.winner] += e.profit;
    e.seats.forEach((id, seat) => { capacity[id] = e.capacityAfter[seat]; });
    current = e;
  }
  const next = cursor < entries.length ? entries[cursor] : null;
  return { totals, capacity, current, next, entries };
}

function bidFor(entry, botId) {
  if (!entry) return null;
  const seat = entry.seats.indexOf(botId);
  return { seat, bid: entry.bids[seat], valid: entry.valid[seat], why: entry.bidWhy[seat] };
}

function updateSeedBar() {
  $('#bar-seed').textContent = state.duel.seed;
  $('#bar-hash').textContent = state.duel.hash;
}

// ---------- Arena ----------
function botPanel(botId, snap) {
  const bot = botById(botId);
  const entry = snap.current;
  const mine = bidFor(entry, botId);
  const seat = entry ? mine.seat : (botId === state.duel.botA ? 0 : 1);
  const won = entry && entry.winner === botId;
  const cells = Array.from({ length: START_CAPACITY }, (_, i) =>
    `<span class="cap-cell${i < snap.capacity[botId] ? ' full' : ''}"></span>`).join('');
  const bidHtml = !entry
    ? `<div class="bid-value">•••</div><div class="bid-note">sealed — press Play or Step</div>`
    : mine.bid === null
      ? `<div class="bid-value">PASS</div><div class="bid-note">${esc(mine.why)}</div>`
      : `<div class="bid-value">${mine.bid}</div><div class="bid-note">${won
          ? `won · profit +${entry.profit} (bid − cost ${entry.cost})`
          : mine.valid ? 'valid, but beaten' : esc(mine.why)}</div>`;
  return `<div class="card">
    <div class="bot-head"><span class="bot-dot" style="background:${bot.color}"></span>
      <span class="bot-name">${esc(bot.name)}</span>
      <span class="seat-badge${seat === 0 ? ' priority' : ''}">SEAT ${seat + 1}${seat === 0 ? ' · TIE PRIORITY' : ''}</span></div>
    <div class="bot-tag">${esc(bot.tagline)}</div>
    <div class="score-row"><div class="score" style="color:${bot.color}">${snap.totals[botId]}</div>
      <div class="score-label">TOTAL<br>POINTS</div></div>
    <div class="cap-label"><span>CAPACITY LEFT (THIS LEG)</span><span>${snap.capacity[botId]} / ${START_CAPACITY}</span></div>
    <div class="cap-bar">${cells}</div>
    <div class="bid-card${entry ? (won ? ' won' : ' lost') : ''}">
      <div class="bid-label">SEALED BID — REVEALED</div>${bidHtml}</div>
  </div>`;
}

function renderArena() {
  const duel = state.duel;
  const snap = snapshotAt(duel, state.cursor);
  const entry = snap.current;
  const shown = entry || snap.next;
  const leg = shown ? shown.leg : 2;
  const orderNo = shown ? shown.orderIndex + 1 : 30;
  const finished = state.cursor >= 60;
  const verdict = finished
    ? duel.winner
      ? `<b>${esc(botById(duel.winner).name)} wins the duel</b> ${duel.totals[duel.botA]} – ${duel.totals[duel.botB]} over both legs. Replay it from seed <b>${esc(duel.seed)}</b>, hash <b>${duel.hash}</b>.`
      : `<b>Draw</b> ${duel.totals[duel.botA]} – ${duel.totals[duel.botB]}. Replay from seed <b>${esc(duel.seed)}</b>, hash <b>${duel.hash}</b>.`
    : entry
      ? entry.winner
        ? `<b>${esc(botById(entry.winner).name)}</b> takes order ${orderNo}. ${esc(entry.reason)}`
        : `<b>Nobody</b> takes order ${orderNo}. ${esc(entry.reason)}`
      : 'Both bids are sealed. Reveal order 1 to start the duel.';
  const dots = snap.entries.map((e, i) => {
    const color = i < state.cursor
      ? (e.winner ? botById(e.winner).color : '#39406e') : '#0d1233';
    return `<button class="tl-dot${i === state.cursor - 1 ? ' current' : ''}" data-cursor="${i + 1}"
      title="Leg ${e.leg} order ${e.orderIndex + 1}" style="background:${color}"></button>`;
  }).join('');
  const recent = snap.entries.slice(Math.max(0, state.cursor - 3), state.cursor)
    .map((e) => `L${e.leg}#${e.orderIndex + 1} size${e.size} ceil${e.ceiling} bids ${e.bids.map((b) => b ?? 'pass').join(' vs ')} → ${e.winner ? `${botById(e.winner).name} +${e.profit}` : 'unfilled'}`)
    .join('   ·   ');
  $('#screen-arena').innerHTML = `
    <div class="controls">
      <div class="field"><label>BOT A</label><select id="sel-a">${botOptions(state.botA)}</select></div>
      <div class="field"><label>BOT B</label><select id="sel-b">${botOptions(state.botB)}</select></div>
      <div class="field"><label>SEED</label><input type="text" id="inp-seed" value="${esc(state.seed)}"></div>
      <button class="btn" id="btn-new">New duel</button>
      <div class="spacer"></div>
      <button class="btn" id="btn-reset">⏮ Reset</button>
      <button class="btn" id="btn-back">◀ Step back</button>
      <button class="btn primary" id="btn-play">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="btn" id="btn-step">Step ▶</button>
      <button class="btn" id="btn-finish">Finish ⏭</button>
    </div>
    <div class="arena-grid">
      ${botPanel(duel.botA, snap)}
      <div class="card order-card">
        <div class="order-kicker">LEG ${leg} OF 2 ${leg === 2 ? '· SEATS SWAPPED' : ''} · ORDER ${orderNo} / 30 · STEP ${state.cursor} / 60</div>
        <div class="order-title">Delivery order</div>
        <div class="order-sub">Both bots bid blind. Lowest valid bid wins and earns bid − cost.</div>
        <div class="order-facts">
          <div class="fact"><div class="n">${shown.size}</div><div class="t">SIZE (CAPACITY)</div>
            <div class="size-blocks">${'<span></span>'.repeat(shown.size)}</div></div>
          <div class="fact"><div class="n">${shown.ceiling}</div><div class="t">PRICE CEILING</div></div>
          <div class="fact"><div class="n">${shown.cost}</div><div class="t">COST (3 × SIZE)</div></div>
        </div>
        <div class="verdict">${verdict}</div>
      </div>
      ${botPanel(duel.botB, snap)}
    </div>
    <div class="timeline">${dots}</div>
    <div class="tl-legend">Each square is one order (leg 1, then leg 2 with seats swapped), coloured by its winner. Click any square to jump there. Keys: ← → step, space play/pause.</div>
    <div class="log-strip">${recent || 'duel log will appear here as orders are revealed…'}</div>`;
  $('#sel-a').onchange = (e) => { state.botA = e.target.value; newDuel(); };
  $('#sel-b').onchange = (e) => { state.botB = e.target.value; newDuel(); };
  $('#btn-new').onclick = () => { state.seed = $('#inp-seed').value.trim() || '4242'; newDuel(); };
  $('#btn-reset').onclick = () => setCursor(0);
  $('#btn-back').onclick = () => setCursor(state.cursor - 1);
  $('#btn-step').onclick = () => setCursor(state.cursor + 1);
  $('#btn-finish').onclick = () => setCursor(60);
  $('#btn-play').onclick = togglePlay;
  document.querySelectorAll('.tl-dot').forEach((d) =>
    d.onclick = () => setCursor(Number(d.dataset.cursor)));
}

function newDuel() {
  stopPlay();
  state.duel = runDuel(state.botA, state.botB, state.seed);
  state.cursor = 0;
  updateSeedBar();
  renderAll();
}
function setCursor(n) {
  state.cursor = Math.max(0, Math.min(60, n));
  if (state.cursor >= 60) stopPlay();
  renderAll();
}
function togglePlay() {
  if (state.playing) { stopPlay(); renderAll(); return; }
  if (state.cursor >= 60) state.cursor = 0;
  state.playing = true;
  state.timer = setInterval(() => setCursor(state.cursor + 1), 700);
  renderAll();
}
function stopPlay() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

// ---------- Replay ----------
function renderReplay() {
  const duel = state.duel;
  const snap = snapshotAt(duel, Math.max(1, state.cursor));
  const entry = snap.current;
  const a = bidFor(entry, duel.botA), b = bidFor(entry, duel.botB);
  const explain = (botId, mine) => {
    const name = esc(botById(botId).name);
    if (entry.winner === botId) return `<b>${name} won</b> with bid ${mine.bid}: profit ${mine.bid} − cost ${entry.cost} = <b>+${entry.profit}</b>, capacity −${entry.size}.`;
    if (mine.bid === null) return `<b>${name} passed</b>, so it could not win this order.`;
    if (!mine.valid) return `<b>${name}'s bid ${mine.bid} was invalid</b>: ${esc(mine.why)}.`;
    return `<b>${name} lost</b> with valid bid ${mine.bid} — the other bid was lower${a.bid === b.bid ? ' or equal with seat priority' : ''}.`;
  };
  const chips = snap.entries.map((e, i) =>
    `<button class="chip${i === state.cursor - 1 ? ' current' : ''}" data-cursor="${i + 1}"
      style="border-bottom:4px solid ${e.winner ? botById(e.winner).color : '#39406e'}">L${e.leg}·${e.orderIndex + 1}</button>`).join('');
  $('#screen-replay').innerHTML = `
    <h2 class="screen-title">Replay — every order, explained</h2>
    <p class="screen-sub">Open any finished duel from its seed and step through all 60 orders (30 orders × 2 legs, seats swapped). Same seed + same bots always rebuilds this exact log.</p>
    <div class="controls">
      <div class="field"><label>BOT A</label><select id="rep-a">${botOptions(state.botA)}</select></div>
      <div class="field"><label>BOT B</label><select id="rep-b">${botOptions(state.botB)}</select></div>
      <div class="field"><label>SEED</label><input type="text" id="rep-seed" value="${esc(state.seed)}"></div>
      <button class="btn primary" id="rep-load">Load replay</button>
      <div class="spacer"></div>
      <button class="btn" id="rep-back">◀ Prev order</button>
      <button class="btn" id="rep-step">Next order ▶</button>
    </div>
    <div class="replay-grid">
      <div class="card big-seed">
        <div class="label">SEED</div><div class="value">${esc(duel.seed)}</div>
        <div class="label" style="margin-top:10px">DUEL LOG HASH</div><div class="value hash">${duel.hash}</div>
        <p class="screen-sub" style="margin-top:12px">${esc(botById(duel.botA).name)} vs ${esc(botById(duel.botB).name)} ·
          final ${duel.totals[duel.botA]} – ${duel.totals[duel.botB]} ·
          ${duel.winner ? `${esc(botById(duel.winner).name)} wins` : 'draw'} · Seat 1 wins ties</p>
        <input type="range" id="rep-range" min="1" max="60" value="${Math.max(1, state.cursor)}">
        <div class="order-chips">${chips}</div>
      </div>
      <div class="card">
        <div class="order-kicker">LEG ${entry.leg} · ORDER ${entry.orderIndex + 1} / 30</div>
        <div class="order-title" style="font-size:36px">Size ${entry.size} · ceiling ${entry.ceiling} · cost ${entry.cost}</div>
        <div class="order-facts">
          <div class="fact"><div class="n" style="color:${botById(duel.botA).color}">${a.bid ?? 'PASS'}</div><div class="t">${esc(botById(duel.botA).name).toUpperCase()} BID · SEAT ${a.seat + 1}</div></div>
          <div class="fact"><div class="n" style="color:${botById(duel.botB).color}">${b.bid ?? 'PASS'}</div><div class="t">${esc(botById(duel.botB).name).toUpperCase()} BID · SEAT ${b.seat + 1}</div></div>
          <div class="fact"><div class="n">${snap.totals[duel.botA]}–${snap.totals[duel.botB]}</div><div class="t">RUNNING SCORE</div></div>
        </div>
        <p class="why">${esc(entry.reason)}</p>
        <p class="why">${explain(duel.botA, a)}</p>
        <p class="why">${explain(duel.botB, b)}</p>
        <p class="screen-sub">Capacity left this leg: ${esc(botById(duel.botA).name)} ${snap.capacity[duel.botA]} · ${esc(botById(duel.botB).name)} ${snap.capacity[duel.botB]}</p>
      </div>
    </div>`;
  $('#rep-load').onclick = () => {
    state.botA = $('#rep-a').value; state.botB = $('#rep-b').value;
    state.seed = $('#rep-seed').value.trim() || '4242';
    newDuel(); setCursor(1);
  };
  $('#rep-back').onclick = () => setCursor(Math.max(1, state.cursor - 1));
  $('#rep-step').onclick = () => setCursor(Math.min(60, state.cursor + 1));
  $('#rep-range').oninput = (e) => setCursor(Number(e.target.value));
  document.querySelectorAll('#screen-replay .chip').forEach((c) =>
    c.onclick = () => setCursor(Number(c.dataset.cursor)));
}

// ---------- Leaderboard ----------
function renderLeaderboard() {
  const rows = runRoundRobinLeaderboard();
  const maxPts = rows[0].points;
  $('#screen-leaderboard').innerHTML = `
    <h2 class="screen-title">Leaderboard — round-robin of all built-in bots</h2>
    <p class="screen-sub">Every pair plays both seat orders on seeds 11–22 (12 seeds × 2 seat orders = 24 duels per pair, 120 duels per bot). League points: 3 per win, 1 per draw. Sprint wins orders but earns 1 point each — volume is not profit.</p>
    <div class="card" style="padding:6px 18px">
    <table><thead><tr><th>#</th><th>BOT</th><th>W</th><th>D</th><th>L</th><th>POINTS</th><th></th><th>AVG SCORE / DUEL</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${i === 0 ? 'leader' : ''}">
      <td class="rank">${i + 1}</td>
      <td><span class="bot-dot" style="display:inline-block;background:${r.color};width:12px;height:12px"></span>
        <b style="font-size:19px">${esc(r.name)}</b><br><span style="color:var(--muted);font-size:13px">${esc(botById(r.id).tagline)}</span></td>
      <td>${r.won}</td><td>${r.drawn}</td><td>${r.lost}</td>
      <td><b style="font-size:22px">${r.points}</b></td>
      <td style="width:26%"><div class="pts-bar" style="width:${Math.max(2, (r.points / maxPts) * 100)}%;background:${r.color}"></div></td>
      <td>${r.avgScore.toFixed(1)}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// ---------- Version comparison ----------
function renderVersion() {
  const cmp = compareBotVersions(state.versionX, state.versionY, state.opponents);
  const sideCard = (label, side, botId) => `<div class="card">
      <div class="bot-head"><span class="bot-dot" style="background:${botById(botId).color}"></span>
      <span class="bot-name" style="font-size:28px">${label}: ${esc(botById(botId).name)}</span></div>
      <div class="bot-tag">${esc(botById(botId).tagline)}</div>
      <div class="score-row"><div class="score" style="font-size:56px;color:${botById(botId).color}">${side.score}</div>
      <div class="score-label">TOTAL POINTS<br>24 DUELS</div></div>
      <p class="screen-sub" style="margin:10px 0 0">Won ${side.won} · Drawn ${side.drawn} · Lost ${side.lost} · avg ${(side.score / 24).toFixed(1)} / duel</p>
    </div>`;
  $('#screen-version').innerHTML = `
    <h2 class="screen-title">Version comparison — same opponents, same seeds</h2>
    <p class="screen-sub">Version X and version Y each face ${state.opponents.map((id) => esc(botById(id).name)).join(', ')} on seeds 101–108. Only the bot version changes, so every changed order below is caused by the version diff.</p>
    <div class="controls">
      <div class="field"><label>VERSION X</label><select id="ver-x">${botOptions(state.versionX)}</select></div>
      <div class="field"><label>VERSION Y</label><select id="ver-y">${botOptions(state.versionY)}</select></div>
      <div class="field"><label>OPPONENTS (SAME FOR BOTH)</label>
        <div style="display:flex;gap:6px">${[0, 1, 2].map((i) =>
          `<select data-opp="${i}">${botOptions(state.opponents[i])}</select>`).join('')}</div></div>
    </div>
    <div class="compare-grid">
      ${sideCard('X', cmp.sides.x, state.versionX)}
      <div class="diff-badge"><div class="n">${cmp.scoreDiff >= 0 ? '+' : ''}${cmp.scoreDiff}</div>
        <div class="t">Y − X POINTS</div>
        <div class="t" style="margin-top:8px">${cmp.changedOrders.length} ORDERS CHANGED</div></div>
      ${sideCard('Y', cmp.sides.y, state.versionY)}
    </div>
    <div class="scroll-table"><table>
      <thead><tr><th>OPPONENT</th><th>SEED</th><th>LEG · ORDER</th><th>SIZE · CEILING</th>
      <th>X BID → RESULT</th><th>Y BID → RESULT</th></tr></thead>
      <tbody>${cmp.changedOrders.map((c) => `<tr>
        <td>${esc(botById(c.opponent).name)}</td><td>${c.seed}</td>
        <td>L${c.leg} · #${c.orderIndex + 1}</td><td>${c.size} · ${c.ceiling}</td>
        <td>${c.xBid ?? 'pass'} → ${esc(c.xOutcome)}</td>
        <td>${c.yBid ?? 'pass'} → ${esc(c.yOutcome)}</td></tr>`).join('')}
      </tbody></table></div>`;
  $('#ver-x').onchange = (e) => { state.versionX = e.target.value; renderVersion(); };
  $('#ver-y').onchange = (e) => { state.versionY = e.target.value; renderVersion(); };
  document.querySelectorAll('[data-opp]').forEach((sel) =>
    sel.onchange = () => { state.opponents[Number(sel.dataset.opp)] = sel.value; renderVersion(); });
}

// ---------- Developer ----------
function renderDeveloper() {
  $('#screen-developer').innerHTML = `
    <h2 class="screen-title">Developer — write a bot, export the log</h2>
    <p class="screen-sub">A bot is one JavaScript function. It sees only the order and its own state — never the opponent's bid — and returns an integer bid or <span style="font-family:var(--mono)">null</span> to pass.</p>
    <div class="dev-grid">
      <div>
        <pre>// bot interface: (state) =&gt; bid | null
function myBot(state) {
  // state = {
  //   orderIndex, ordersLeft,   // 0..29, 30..1
  //   size, ceiling,            // this order
  //   cost,                     // 3 * size
  //   capacityLeft, score       // your own state
  // }
  const headroom = state.ceiling - state.cost;
  if (headroom &lt; 2) return null;      // pass
  return state.cost + Math.ceil(headroom * 0.4);
}
// Valid bid: cost &lt; bid &lt;= ceiling,
// and size &lt;= capacityLeft.
// Lowest valid bid wins; Seat 1 wins ties.</pre>
        <ul class="tight">
          <li><b>Add a bot:</b> write its factory in <span style="font-family:var(--mono)">game/src/bot-interface.js</span>, add one entry to <span style="font-family:var(--mono)">BOT_REGISTRY</span> — it appears in every picker, the leaderboard and version compare.</li>
          <li><b>Determinism:</b> never use <span style="font-family:var(--mono)">Math.random</span>. Seeded bots take the <span style="font-family:var(--mono)">rng</span> handed to their factory (see Zufall-fix).</li>
          <li><b>Engine:</b> <span style="font-family:var(--mono)">runDuel(botA, botB, seed)</span>, <span style="font-family:var(--mono)">exportDuelLogJSON</span> and <span style="font-family:var(--mono)">importDuelLogJSON</span> live in <span style="font-family:var(--mono)">game/src/duel-engine.js</span>.</li>
        </ul>
      </div>
      <div class="card">
        <div class="order-kicker">DUEL LOG JSON — EXPORT / IMPORT</div>
        <p class="screen-sub" style="margin:8px 0">Export the current duel (${esc(botById(state.duel.botA).name)} vs ${esc(botById(state.duel.botB).name)}, seed ${esc(state.duel.seed)}, hash ${state.duel.hash}), or paste a log to import and verify its hash.</p>
        <textarea id="log-json" placeholder="Paste a botarena-duel-log/v1 JSON here, or press Export…"></textarea>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          <button class="btn primary" id="btn-export">Export current duel</button>
          <button class="btn" id="btn-download">Download .json</button>
          <button class="btn" id="btn-import">Import &amp; verify</button>
        </div>
        <div class="status" id="dev-status"></div>
      </div>
    </div>`;
  const area = $('#log-json'), status = $('#dev-status');
  $('#btn-export').onclick = () => {
    area.value = exportDuelLogJSON(state.duel);
    status.className = 'status';
    status.textContent = `exported ${area.value.length} chars · seed ${state.duel.seed} · hash ${state.duel.hash}`;
  };
  $('#btn-download').onclick = () => {
    const blob = new Blob([exportDuelLogJSON(state.duel)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-seed-${state.duel.seed}-${state.duel.hash}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('#btn-import').onclick = () => {
    try {
      const log = importDuelLogJSON(area.value);
      state.botA = log.botA; state.botB = log.botB; state.seed = log.seed;
      state.duel = log; state.cursor = 60;
      updateSeedBar();
      status.className = 'status';
      status.textContent = `import OK · hash ${log.hash} verified · ${botById(log.botA).name} ${log.totals[log.botA]} – ${log.totals[log.botB]} ${botById(log.botB).name} · open Replay to step through it`;
      renderArena(); renderReplay();
    } catch (err) {
      status.className = 'status err';
      status.textContent = `import failed: ${err.message}`;
    }
  };
}

function renderAll() {
  renderArena();
  renderReplay();
  if (state.screen === 'leaderboard') renderLeaderboard();
  if (state.screen === 'version') renderVersion();
  if (state.screen === 'developer') renderDeveloper();
}

function showScreen(name) {
  state.screen = name;
  document.querySelectorAll('#tabs button').forEach((b) =>
    b.classList.toggle('active', b.dataset.screen === name));
  document.querySelectorAll('section.screen').forEach((s) =>
    s.classList.toggle('active', s.id === `screen-${name}`));
  renderAll();
}
document.querySelectorAll('#tabs button').forEach((b) =>
  b.onclick = () => showScreen(b.dataset.screen));
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input,textarea,select')) return;
  if (e.key === 'ArrowRight') setCursor(state.cursor + 1);
  else if (e.key === 'ArrowLeft') setCursor(state.cursor - 1);
  else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
});

// Screenshot presets (?shot=arena|replay|leaderboard|version) and first paint.
const shot = params.get('shot');
if (shot === 'arena') state.cursor = 17;
else if (shot === 'replay') state.cursor = 44;
else state.cursor = 12;
updateSeedBar();
showScreen(['arena', 'replay', 'leaderboard', 'version', 'developer'].includes(shot) ? shot : 'arena');
