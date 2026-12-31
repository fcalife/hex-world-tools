import { ACTIONS } from './actions.js';
import * as R from './rules.js';
import { onStatus, refill, rollDie } from './rng.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const options = (entries, selected) =>
  entries.map(([v, label]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
const fmt = (n) => String(Number(n.toFixed(2)));

const STATS = { economy: 'Economy', martial: 'Martial', spirit: 'Spirit', magic: 'Magic' };
const KINDS = {
  ascend: 'Medium nation or organization, in Ascend',
  decline: 'Medium nation or organization, in Decline',
  low: 'Low Complexity nation or organization',
  individual: 'Individual',
};

// ---- saved state ----
const STORE = 'map-game-tools', LOG_LIMIT = 100;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const int = (v) => Math.trunc(Number(v)) || 0;
const text = (v) => String(v ?? '');

// Rebuilds saved or imported data field by field, so a damaged file can't break the page.
function clean(data) {
  const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  return {
    roster: list(data?.roster).map((c) => ({
      id: uid(), name: text(c.name), kind: KINDS[c.kind] ? c.kind : 'ascend',
      stats: Object.fromEntries(Object.keys(STATS).map((s) => [s, { bonus: int(c.stats?.[s]?.bonus), dice: int(c.stats?.[s]?.dice) }])),
      notables: text(c.notables), actions: text(c.actions),
    })),
    routes: list(data?.routes).map((r) => ({ id: uid(), name: text(r.name), extra: Number(r.extra) || 0, nodes: text(r.nodes) })),
    log: list(data?.log).slice(0, LOG_LIMIT).map((e) => ({ time: text(e.time), title: text(e.title), detail: text(e.detail), real: e.real !== false })),
  };
}

let state = clean(null);
try { state = clean(JSON.parse(localStorage.getItem(STORE))); } catch (e) { console.warn(e); }

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); $('storage-error').hidden = true; }
  catch { $('storage-error').hidden = false; }
}

const nameOf = (c) => c.name.trim() || 'Unnamed';
const groups = () => state.roster.filter((c) => c.kind !== 'individual');
const cardItem = (el, list) => list.find((x) => x.id === el.closest('[data-id]')?.dataset.id);
const emptyRoster = '<p class="muted">Add a nation or organization in <a href="#roster">Roster</a> first.</p>';

// ---- tabs ----
function showTab() {
  const sections = [...document.querySelectorAll('[data-tab]')];
  const tab = (sections.find((s) => '#' + s.dataset.tab === location.hash) ?? sections[0]).dataset.tab;
  for (const s of sections) s.hidden = s.dataset.tab !== tab;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}
addEventListener('hashchange', showTab);

// ---- history ----
function addLog(title, detail, real) {
  state.log.unshift({ time: new Date().toISOString(), title, detail, real });
  state.log.length = Math.min(state.log.length, LOG_LIMIT);
  save();
  renderLog();
}

function renderLog() {
  $('clear-log').hidden = !state.log.length;
  $('log').innerHTML = state.log.map((e, i) => `<li>
    <p><strong>${esc(e.title)}</strong></p><button data-copy="${i}">Copy</button>
    <p class="detail">${esc(e.detail)}</p>
    <p class="meta">${esc(new Date(e.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}${e.real ? '' : ' · browser generator'}</p></li>`).join('')
    || '<li class="empty">Rolls show up here, ready to copy into chat.</li>';
}

$('log').onclick = async (e) => {
  const entry = state.log[e.target.dataset.copy];
  if (!entry) return;
  try { await navigator.clipboard.writeText(`${entry.title}\n${entry.detail}`); e.target.textContent = 'Copied'; }
  catch { e.target.textContent = "Couldn't copy"; }
  setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
};
$('clear-log').onclick = () => {
  if (!confirm('Clear the whole roll history?')) return;
  state.log = [];
  save();
  renderLog();
};

// ---- rolling ----
async function rollDice(count, sides) {
  const dice = [];
  for (let i = 0; i < count; i++) dice.push(await rollDie(sides));
  return { values: dice.map((d) => d.value), real: dice.every((d) => d.real) };
}

// Disables a button while its rolls are running, so a double click can't roll twice.
const whileBusy = (button, fn) => async (e) => {
  e?.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  try { await fn(); } finally { button.disabled = false; }
};

let extraDice = 0;
const who = () => state.roster.find((c) => c.id === $('who').value);
const pickedStat = () => document.querySelector('[name=stat]:checked')?.value ?? '';

function readForm() {
  const c = who(), stat = pickedStat(), s = c?.stats[stat] ?? { bonus: 0, dice: 0 };
  return {
    c, stat, action: $('action').value.trim(), sides: Number($('sides').value),
    mod: int($('mod').value) + s.bonus, extra: extraDice + s.dice,
    dc: $('dc').value === '' ? null : int($('dc').value),
  };
}

function renderWho() {
  const selected = $('who').value;
  $('who').innerHTML = options([['', 'Anyone'], ...state.roster.map((c) => [c.id, nameOf(c)])], selected);
  renderStats();
}

function renderStats() {
  const c = who(), picked = pickedStat();
  $('stats').hidden = !c;
  $('stat-options').innerHTML = !c ? '' : [['', 'None'], ...Object.entries(STATS)].map(([id, label]) => {
    const s = c.stats[id];
    const bonus = s ? ` ${R.signed(s.bonus)}${s.dice ? `, ${R.modeLabel(s.dice)}` : ''}` : '';
    return `<label><input type="radio" name="stat" value="${id}"${id === picked ? ' checked' : ''}><span>${label}${bonus}</span></label>`;
  }).join('');
  forecast();
}

function drawTrack({ sides, mod, dc }, values = [], kept = null) {
  const need = dc === null ? null : Math.min(sides + 1, Math.max(1, dc - mod));
  const at = (v) => ((v - 0.5) / sides) * 100;
  const others = values.slice();
  if (kept !== null) others.splice(others.indexOf(kept), 1);
  $('track').innerHTML = (need === null ? '' : `<div class="zone" style="width:${((sides + 1 - need) / sides) * 100}%"></div>`)
    + others.map((v) => `<div class="die" style="left:${at(v)}%"></div>`).join('')
    + (kept === null ? '' : `<div class="die kept" style="left:${at(kept)}%"><b>${kept}</b></div>`)
    + `<span class="end">1</span><span class="end">${sides}</span>`;
}

function percent(p) {
  if (p > 0 && p < 0.01) return 'under 1%';
  if (p < 1 && p > 0.99) return 'over 99%';
  return Math.round(p * 100) + '%';
}

// The outcome table of the chosen action, with the rolled row marked.
function drawAction(f, hit = -1) {
  const a = f.sides === 100 ? R.findAction(ACTIONS, f.action) : null;
  if (!a) { $('action-table').innerHTML = ''; return; }
  const chances = R.rowChances(a.rows, f.extra, f.mod);
  $('action-table').innerHTML = `<h3>${esc(a.name)}</h3>
    <p class="hint">${a.stat ? `${STATS[a.stat]}.` : ''} ${esc(a.note ?? '')}</p>
    <div class="scroll"><table><tr><th>Result</th><th>Outcome</th><th class="num">Chance</th></tr>
    ${a.rows.map(([result, text], i) => `<tr${i === hit ? ' class="hit"' : ''}><td>${result}</td><td>${esc(text)}</td><td class="num muted">${percent(chances[i])}</td></tr>`).join('')}</table></div>`;
}

// Shown before rolling. Any change to the form returns here.
function forecast() {
  const f = readForm();
  $('mode').textContent = R.modeLabel(f.extra);
  drawTrack(f);
  drawAction(f);
  $('result').innerHTML = `<p class="muted">${R.modeLabel(f.extra)}, ${R.signed(f.mod)}`
    + (f.dc === null ? (R.findAction(ACTIONS, f.action) ? '.' : '. Set a DC to see the chance of success.') : `. <strong class="good">${percent(R.chance(f.sides, f.extra, f.mod, f.dc))}</strong> chance to meet DC ${f.dc}.`) + '</p>';
}

$('roll-form').onsubmit = whileBusy($('roll'), async () => {
  const f = readForm();
  const { values, real } = await rollDice(R.diceMode(f.extra).count, f.sides);
  const kept = R.keep(values, f.extra), total = kept + f.mod;

  const success = f.dc === null ? null : total >= f.dc;
  const action = f.sides === 100 ? R.findAction(ACTIONS, f.action) : null;
  const row = action ? R.outcomeRow(action.rows, kept, total) : -1;
  const outcome = action ? R.outcomeText(action.rows, row) : '';
  const notes = [];
  if (f.sides === 100) {
    if (kept === 1 || kept === 100) notes.push(`Nat ${kept}`);
    if (f.c?.kind === 'individual' && !action?.noExp) notes.push(`${R.signed(R.expFor(kept, total))} EXP`);
    if (f.c?.kind === 'ascend' || f.c?.kind === 'decline') notes.push(`${R.signed(R.cycleFor(kept, f.c.kind))} Cycle Points`);
  }
  const dice = values.length > 1 ? `${R.modeLabel(f.extra)} (${values.join(', ')}) = ${kept}` : `d${f.sides} = ${kept}`;
  const sum = f.mod ? `${dice}, ${R.signed(f.mod)} = ${total}` : dice;
  const verdict = success === null ? '' : `${success ? 'Success' : 'Failure'} against DC ${f.dc}`;

  drawTrack(f, values, kept);
  drawAction(f, row);
  $('result').innerHTML = `<span class="total">${total}</span><div>
    ${verdict ? `<p class="${success ? 'good' : 'bad'}"><strong>${verdict}</strong></p>` : ''}
    ${outcome ? `<p class="outcome-text">${esc(outcome)}</p>` : ''}
    <p class="${outcome ? 'muted' : ''}">${sum}</p>${notes.length ? `<p><strong>${notes.join(', ')}</strong></p>` : ''}</div>`;
  const title = [f.c && nameOf(f.c), f.action, STATS[f.stat]].filter(Boolean).join(' · ') || 'Roll';
  addLog(`${title}: ${total}`, [outcome, verdict, sum, notes.join(', ')].filter(Boolean).join('\n'), real);
});

$('action-names').innerHTML = ACTIONS.map((a) => `<option value="${esc(a.name)}">`).join('');
let lastAction = null;
$('roll-form').oninput = (e) => {
  if (e.target.id === 'who') return;
  if (e.target.id === 'action') {
    // Picking an action selects its Stat. Population Actions skip this, since they don't use Stats.
    const a = R.findAction(ACTIONS, $('action').value);
    if (a && a !== lastAction) {
      const radio = document.querySelector(`[name=stat][value="${a.stat ?? ''}"]`);
      if (radio) radio.checked = true;
    }
    lastAction = a;
  }
  forecast();
};
$('who').onchange = () => resetForm();
$('fewer').onclick = () => { extraDice = Math.max(-9, extraDice - 1); forecast(); };
$('more').onclick = () => { extraDice = Math.min(9, extraDice + 1); forecast(); };

// Leftover modifiers from the previous roller are an easy mistake, so changing who rolls clears them.
function resetForm(action = '') {
  $('action').value = action;
  lastAction = R.findAction(ACTIONS, action);
  $('mod').value = 0;
  $('dc').value = '';
  $('sides').value = '100';
  extraDice = 0;
  document.querySelector('[name=stat][value=""]')?.click();
  renderStats();
}

// ---- Notables ----
let pendingNotables = null; // results waiting to be applied to the lists

function renderNotableLists() {
  $('roll-notables').disabled = !groups().length;
  $('notables-lists').innerHTML = groups().map((c) => `<div class="card" data-id="${c.id}">
    <label><strong>${esc(nameOf(c))}</strong><textarea data-f="notables" spellcheck="false">${esc(c.notables)}</textarea></label></div>`).join('') || emptyRoster;
}

function clearNotableResults() {
  pendingNotables = null;
  $('notables-results').innerHTML = '';
  $('notables-error').textContent = '';
}

$('roll-notables').onclick = whileBusy($('roll-notables'), async () => {
  clearNotableResults();
  const lists = [];
  for (const c of groups()) {
    try { lists.push({ c, source: c.notables, notables: R.parseNotables(c.notables) }); }
    catch (e) { $('notables-error').textContent = `${nameOf(c)}: ${e.message}`; return; }
  }
  if (!lists.some((l) => l.notables.length)) { $('notables-error').textContent = 'Add at least one Notable below.'; return; }

  let real = true;
  for (const list of lists) {
    list.results = [];
    for (const n of list.notables) {
      const s = R.survival(n.age, n.expectancy);
      const roll = await rollDice(R.diceMode(s.extra).count, 100);
      const natural = R.keep(roll.values, s.extra), outcome = R.fate(natural, s);
      const r = { n, s, values: roll.values, natural, outcome, note: '' };
      real &&= roll.real;
      if (outcome === 'stays' && n.opus) {
        const d10 = await rollDice(1, 10);
        real &&= d10.real;
        const gain = d10.values[0] + n.bonus;
        r.opus = R.advanceOpus(n.opus, gain);
        r.note = `Magnum Opus ${R.signed(gain)}: ${r.opus.treasure ? `complete, produces a Treasure (next bar 0/${r.opus.max})` : `${r.opus.progress}/${r.opus.max}`}`;
      }
      list.results.push(r);
    }
  }
  // Editing a list while the dice were rolling makes these results stale.
  if (lists.some((l) => l.source !== l.c.notables)) return;

  const rolled = lists.filter((l) => l.results.length);
  pendingNotables = rolled;
  const fateText = { dies: 'Dies', retires: 'Retires', stays: 'Stays' };
  $('notables-results').innerHTML = `<div class="scroll"><table>
    <tr><th>Notable</th><th>Roll</th><th>DCs</th><th>Outcome</th><th>Magnum Opus</th></tr>
    ${rolled.flatMap((l) => l.results.map((r) => `<tr>
      <td><strong>${esc(r.n.name)}</strong><br><span class="muted">${esc(nameOf(l.c))}, age ${r.n.age}</span></td>
      <td>${r.natural}${r.s.extra ? `<br><span class="muted">${R.modeLabel(r.s.extra)}: ${r.values.join(', ')}</span>` : ''}</td>
      <td class="muted nowrap">Death ${r.s.death}${r.s.retire ? `<br>Retirement ${r.s.retire}` : ''}</td>
      <td class="${r.outcome === 'stays' ? '' : 'bad'}"><strong>${fateText[r.outcome]}</strong></td>
      <td>${esc(r.note.replace('Magnum Opus ', ''))}</td></tr>`)).join('')}</table></div>
    <div class="actions"><button id="apply-notables">Update the lists for next Round</button>
    <span class="muted">Removes the dead and retired, adds ${R.YEARS_PER_ROUND} years, and saves Magnum Opus progress.</span></div>`;
  for (const l of rolled) {
    addLog(`${nameOf(l.c)} · Notables`, l.results.map((r) => `${r.n.name}: ${r.natural}, ${r.outcome}${r.note ? `. ${r.note}` : ''}`).join('\n'), real);
  }
});

$('notables-results').onclick = (e) => {
  if (e.target.id !== 'apply-notables' || !pendingNotables) return;
  for (const { c, results } of pendingNotables) {
    c.notables = results.filter((r) => r.outcome === 'stays').map((r) => R.formatNotable({
      ...r.n, age: r.n.age + R.YEARS_PER_ROUND, opus: r.opus && { progress: r.opus.progress, max: r.opus.max },
    })).join('\n');
  }
  save();
  clearNotableResults();
  renderNotableLists();
};
$('notables-lists').oninput = (e) => {
  cardItem(e.target, state.roster).notables = e.target.value;
  clearNotableResults();
  save();
};

// ---- Population Actions ----
function renderPopulation() {
  $('pick-all').disabled = !groups().length;
  $('population-lists').innerHTML = groups().map((c) => `<div class="card" data-id="${c.id}">
    <div class="card-head"><h3>${esc(nameOf(c))}</h3><button data-pick>Pick</button></div>
    <p class="picked" aria-live="polite" hidden></p>
    <textarea data-f="actions" spellcheck="false" aria-label="Population Actions of ${esc(nameOf(c))}">${esc(c.actions)}</textarea></div>`).join('') || emptyRoster;
}

async function pickFor(c) {
  const card = () => $('population-lists').querySelector(`[data-id="${c.id}"]`);
  const show = (html, bad) => {
    const p = card()?.querySelector('.picked');
    if (!p) return;
    p.hidden = false;
    p.className = 'picked' + (bad ? ' error' : '');
    p.innerHTML = html;
  };
  try {
    const { actions, total } = R.parseActions(c.actions);
    const { value, real } = await rollDie(total);
    const picked = R.pickAction(actions, value);
    show(`<strong>${esc(picked.name)}</strong> <span class="muted">(${percent(picked.weight / total)} chance)</span> <button data-roll="${esc(picked.name)}">Roll it</button>`);
    addLog(`${nameOf(c)} · Population Action`, `${picked.name} (${percent(picked.weight / total)} chance)`, real);
  } catch (e) { show(esc(e.message), true); }
}

$('pick-all').onclick = whileBusy($('pick-all'), async () => { for (const c of groups()) await pickFor(c); });
$('population-lists').oninput = (e) => { cardItem(e.target, state.roster).actions = e.target.value; save(); };
$('population-lists').onclick = (e) => {
  const c = cardItem(e.target, state.roster);
  if (e.target.hasAttribute('data-pick')) whileBusy(e.target, () => pickFor(c))();
  if (e.target.dataset.roll === undefined) return;
  $('who').value = c.id;
  resetForm(e.target.dataset.roll);
  location.hash = 'dice';
};

// ---- trade ----
let sides = {}; // owner key -> 'a' | 'b'

const parsed = (r) => ({ nodes: R.parseNodes(r.nodes), extra: r.extra });
const routeName = (r) => r.name.trim() || 'Unnamed route';

function renderRoutes() {
  $('routes').innerHTML = state.routes.map((r) => `<div class="card" data-id="${r.id}">
    <div class="card-head">
      <label>Route <input data-f="name" value="${esc(r.name)}" placeholder="Unnamed route"></label>
      <label>Extra Trade Value <input data-f="extra" type="number" step="any" value="${esc(fmt(r.extra))}"></label>
      <button data-do="delete">Delete</button>
    </div>
    <textarea data-f="nodes" spellcheck="false" placeholder="Port Vale, Cydonia, 3" aria-label="Nodes of ${esc(routeName(r))}">${esc(r.nodes)}</textarea>
    <p class="route-info" aria-live="polite"></p>
    <div class="actions route-tools"></div></div>`).join('');
  renderTrade();
}

// Everything computed from the routes. Leaves the text fields alone so typing isn't interrupted.
function renderTrade() {
  const good = [], owners = new Map();
  for (const r of state.routes) {
    const card = $('routes').querySelector(`[data-id="${r.id}"]`), info = card.querySelector('.route-info'), tools = card.querySelector('.route-tools');
    tools.innerHTML = '';
    info.className = 'route-info muted';
    let route;
    try { route = parsed(r); } catch (e) { info.className = 'route-info error'; info.textContent = e.message; continue; }
    if (!route.nodes.length) { info.textContent = 'Add at least one node.'; continue; }
    const stats = R.routeStats(route);
    info.textContent = `Trade Value ${fmt(stats.value)} from ${stats.levels} node levels.`
      + (stats.owners.size === 1 ? ' One owner holds every node. A route inside a single nation dissolves after 3 Rounds.' : '');
    good.push({ r, route, stats });
    for (const [k, o] of stats.owners) if (!owners.has(k)) owners.set(k, o.name);
    const others = state.routes.filter((x) => x !== r);
    tools.innerHTML = (route.nodes.length < 2 ? '' : `<select data-node aria-label="Node to cut at" style="width:auto">${options(route.nodes.map((n, i) => [String(i), n.name]))}</select>
      <button data-do="cut">Cut after node</button><button data-do="lose">Cut out node</button>`)
      + (others.length ? `<select data-other aria-label="Route to join" style="width:auto">${options(others.map((x) => [x.id, routeName(x)]))}</select><button data-do="join">Join</button>` : '');
  }
  if (!good.length) { $('trade-summary').innerHTML = ''; return; }

  const names = [...owners].sort((a, b) => a[1].localeCompare(b[1]));
  const war = good.flatMap(({ r, route }) => R.embargoes(route, sides).map((x) => ({ ...x, route: routeName(r) })));
  const atWar = ['a', 'b'].every((s) => names.some(([k]) => sides[k] === s));
  $('trade-summary').innerHTML = `<h3>Extraction this Round</h3>
    <div class="scroll"><table><tr><th>Owner</th>${good.map(({ r }) => `<th class="num">${esc(routeName(r))}</th>`).join('')}<th class="num">Total</th><th>War side</th></tr>
    ${names.map(([k, name]) => {
      const shares = good.map(({ stats }) => stats.owners.get(k)?.share ?? 0);
      return `<tr><td>${esc(name)}</td>${shares.map((s) => `<td class="num">${s ? fmt(s) : '<span class="muted">0</span>'}</td>`).join('')}
        <td class="num"><strong>${fmt(shares.reduce((a, b) => a + b, 0))}</strong></td>
        <td><select data-side="${esc(k)}" aria-label="War side of ${esc(name)}">${options([['', 'Not at war'], ['a', 'Side A'], ['b', 'Side B']], sides[k] ?? '')}</select></td></tr>`;
    }).join('')}</table></div>
    <h3>Embargoes</h3>
    ${war.length ? `<div class="scroll"><table><tr><th>Route</th><th>Can embargo</th><th>Target</th><th>Target's choice</th></tr>
      ${war.map((x) => `<tr><td>${esc(x.route)}</td><td>${esc(x.by.join(' + '))}</td><td>${esc(x.target)}</td><td>Lose ${fmt(x.loss)} Resource Value, or give ${x.leverage} Leverage</td></tr>`).join('')}</table></div>`
      : `<p class="muted">${atWar ? 'Neither side can embargo the other: they share no route, or hold equal node levels on it.' : 'Put nations on Side A and Side B in the table above to see who can embargo whom.'}</p>`}`;
}

$('add-route').onclick = () => {
  state.routes.push({ id: uid(), name: '', extra: 0, nodes: '' });
  save();
  renderRoutes();
  $('routes').lastElementChild.querySelector('input').focus();
};
$('routes').oninput = (e) => {
  const f = e.target.dataset.f;
  if (!f) return;
  cardItem(e.target, state.routes)[f] = f === 'extra' ? Number(e.target.value) || 0 : e.target.value;
  save();
  renderTrade();
};
$('routes').onclick = (e) => {
  const action = e.target.dataset.do, r = cardItem(e.target, state.routes);
  if (!action) return;
  const at = state.routes.indexOf(r), card = e.target.closest('.card');
  const make = (route, name) => ({ id: uid(), name, extra: route.extra, nodes: R.formatNodes(route.nodes) });
  if (action === 'delete') {
    if (!confirm(`Delete "${routeName(r)}"?`)) return;
    state.routes.splice(at, 1);
  } else if (action === 'join') {
    const other = state.routes.find((x) => x.id === card.querySelector('[data-other]').value);
    let joined;
    try { joined = R.joinRoutes(parsed(r), parsed(other)); } catch { return alert(`Fix the nodes of "${routeName(other)}" first.`); }
    if (!confirm(`Join "${routeName(other)}" to the end of "${routeName(r)}"?`)) return;
    state.routes[at] = make(joined, r.name);
    state.routes = state.routes.filter((x) => x !== other);
  } else {
    const i = Number(card.querySelector('[data-node]').value), route = parsed(r);
    const parts = R.cutRoute(route, i, action === 'lose');
    if (action === 'cut' && parts.length < 2) return alert('That is the last node, so there is nothing after it to cut.');
    if (!confirm(action === 'lose' ? `Remove ${route.nodes[i].name} from "${routeName(r)}"?` : `Cut "${routeName(r)}" after ${route.nodes[i].name}?`)) return;
    state.routes.splice(at, 1, ...parts.map((p, n) => make(p, parts.length > 1 ? `${routeName(r)} ${n + 1}` : r.name)));
  }
  save();
  renderRoutes();
};
$('trade-summary').onchange = (e) => {
  const k = e.target.dataset.side;
  if (k === undefined) return;
  sides[k] = e.target.value;
  renderTrade();
  $('trade-summary').querySelector(`[data-side="${CSS.escape(k)}"]`).focus();
};

// ---- roster ----
function renderRoster() {
  $('roster-list').innerHTML = state.roster.map((c) => `<div class="card" data-id="${c.id}">
    <div class="card-head">
      <label>Name <input data-f="name" value="${esc(c.name)}"></label>
      <label>Type <select data-f="kind">${options(Object.entries(KINDS), c.kind)}</select></label>
      <button data-delete>Delete</button>
    </div>
    <div class="stat-grid">${Object.entries(STATS).map(([id, label]) => `<div class="field"><span>${label}</span><div class="pair">
      <label><input type="number" step="1" data-stat="${id}" data-part="bonus" value="${c.stats[id].bonus}" aria-label="${label} bonus"><small>Bonus</small></label>
      <label><input type="number" step="1" min="0" data-stat="${id}" data-part="dice" value="${c.stats[id].dice}" aria-label="${label} extra dice"><small>Extra dice</small></label></div></div>`).join('')}</div></div>`).join('');
}

// Everything outside the Roster tab that depends on names and types.
function rosterChanged() {
  save();
  renderWho();
  clearNotableResults();
  renderNotableLists();
  renderPopulation();
}

$('add-character').onclick = () => {
  state.roster.push(...clean({ roster: [{}] }).roster);
  renderRoster();
  rosterChanged();
  $('roster-list').lastElementChild.querySelector('input').focus();
};
$('roster-list').oninput = (e) => {
  const c = cardItem(e.target, state.roster), { f, stat, part } = e.target.dataset;
  if (f) c[f] = e.target.value;
  if (stat) c.stats[stat][part] = part === 'dice' ? Math.max(0, int(e.target.value)) : int(e.target.value);
  rosterChanged();
};
$('roster-list').onclick = (e) => {
  if (!e.target.hasAttribute('data-delete')) return;
  const c = cardItem(e.target, state.roster);
  if (!confirm(`Delete "${nameOf(c)}" with its Notables and Population Actions?`)) return;
  state.roster = state.roster.filter((x) => x !== c);
  renderRoster();
  rosterChanged();
};

$('export').onclick = () => {
  const { roster, routes } = state, a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ roster, routes }, null, 1)], { type: 'application/json' }));
  a.download = `map-game-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (!Array.isArray(data?.roster) || !Array.isArray(data?.routes)) return alert("That file isn't an export from this page.");
  if ((state.roster.length || state.routes.length) && !confirm('Replace the current roster and trade routes with this file?')) return;
  const { roster, routes } = clean(data);
  Object.assign(state, { roster, routes });
  renderAll();
  save();
};

// ---- start ----
function renderAll() {
  renderRoster();
  renderWho();
  clearNotableResults();
  renderNotableLists();
  renderPopulation();
  renderRoutes();
  renderLog();
}
onStatus((real) => {
  $('rng').className = real ? '' : 'fallback';
  $('rng').textContent = real ? 'True random numbers from random.org' : "random.org isn't responding. Using the browser's generator.";
});
renderAll();
showTab();
refill();
