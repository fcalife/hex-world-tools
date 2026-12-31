import { ACTIONS } from './actions.js';
import * as R from './rules.js';
import { onStatus, refill, rollDie, shuffle } from './rng.js';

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
const STORE = 'map-game-tools', LOG_LIMIT = 500;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const int = (v) => Math.trunc(Number(v)) || 0;
const text = (v) => String(v ?? '');
const roundNumber = (v) => (int(v) > 0 ? int(v) : null);

// `rolled` is the latest result and `order` is the one the Dice tab is playing through; both hold names.
// `turns` matches `order`: null until that entry has gone, then the form it rolled with, to allow re-rolls.
function cleanInitiative(v) {
  const names = (x) => (Array.isArray(x) ? x.map(text) : []);
  const order = names(v?.order);
  return {
    round: roundNumber(v?.round), names: text(v?.names), rolled: names(v?.rolled), order,
    turns: order.map((_, i) => {
      const t = v?.turns?.[i];
      return t && typeof t === 'object' ? {
        total: t.total == null || t.total === 'paradox' ? t.total ?? null : int(t.total), action: text(t.action), stat: STATS[t.stat] ? t.stat : '',
        mod: int(t.mod), dice: int(t.dice), dc: t.dc == null ? null : int(t.dc),
      } : null;
    }),
  };
}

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
    initiative: cleanInitiative(data?.initiative),
    log: list(data?.log).slice(0, LOG_LIMIT).map((e) => ({ time: text(e.time), title: text(e.title), detail: text(e.detail), total: e.total == null ? null : text(e.total), real: e.real !== false, round: roundNumber(e.round) })),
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
function addLog(title, detail, real, total = null) {
  state.log.unshift({ time: new Date().toISOString(), title, detail, total, real, round: state.initiative.round });
  state.log.length = Math.min(state.log.length, LOG_LIMIT);
  save();
  renderLog();
}

const when = (e) => new Date(e.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (e.real ? '' : ' · browser generator');
const heading = (e) => (e.total === null ? e.title : `${e.title}: ${e.total}`);
const inRound = (e) => (e.round ? `Round ${e.round} · ` : '');

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function renderLog() {
  $('clear-log').hidden = !state.log.length;
  $('log').innerHTML = state.log.map((e, i) => {
    const order = e.title === 'Initiative' ? e.detail.split('\n') : null; // long lists stay folded
    return `<li><p class="entry"><strong>${esc(e.title)}</strong><strong>${esc(e.total ?? '')}</strong></p>
      ${order ? `<details><summary>${esc(order[0].replace(/^1\. /, ''))} goes first of ${order.length}</summary><p>${esc(e.detail)}</p></details>` : `<p class="detail">${esc(e.detail)}</p>`}
      <p class="meta"><span>${esc(inRound(e) + when(e))}</span><button data-copy="${i}">Copy</button></p></li>`;
  }).join('')
    || '<li class="empty">Rolls show up here, ready to copy into chat.</li>';
}

$('log').onclick = async (e) => {
  const entry = state.log[e.target.dataset.copy];
  if (!entry) return;
  try { await navigator.clipboard.writeText(`${inRound(entry)}${heading(entry)}\n${entry.detail}`); e.target.textContent = 'Copied'; }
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
const MAX_DICE = 12;
const capExtra = (n) => Math.min(MAX_DICE - 1, Math.max(1 - MAX_DICE, n));
const who = () => state.roster.find((c) => c.id === $('who').value);
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const inRoster = (name) => state.roster.find((c) => sameName(c.name, name));
// Initiative entries that aren't in the roster are listed under their name instead of an id.
const TEMP = 'name:';
const entryValue = (i) => inRoster(state.initiative.order[i])?.id ?? TEMP + state.initiative.order[i];
const whoName = () => (who() ? nameOf(who()) : $('who').value.startsWith(TEMP) ? $('who').value.slice(TEMP.length) : '');
const pickedStat = () => document.querySelector('[name=stat]:checked')?.value ?? '';

function readForm() {
  const c = who(), stat = pickedStat(), s = c?.stats[stat] ?? { bonus: 0, dice: 0 };
  return {
    c, stat, name: whoName(), action: $('action').value.trim(), sides: Number(document.querySelector('[name=sides]:checked').value),
    mod: int($('mod').value) + s.bonus, statDice: s.dice, extra: capExtra(extraDice + s.dice),
    dc: $('dc').value === '' ? null : int($('dc').value),
  };
}

function renderWho() {
  const selected = $('who').value;
  const temporary = [...new Set(state.initiative.order.filter((n) => !inRoster(n)))];
  $('who').innerHTML = options([['', 'Anyone'], ...state.roster.map((c) => [c.id, nameOf(c)])], selected)
    + (temporary.length ? `<optgroup label="This Round">${options(temporary.map((n) => [TEMP + n, n]), selected)}</optgroup>` : '');
  if (current !== null) $('who').value = entryValue(current);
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
  renderMode();
}
const renderMode = () => { $('mode').textContent = R.modeLabel(readForm().extra); };

// Dice are cut glass. Each shape is an outline and its panes, plus where its number goes: x, baseline and size.
// The panes only add light and shade, so CSS picks the glass colour through --glass.
const DICE = (() => {
  const ring = (n, r, turn = 0) => Array.from({ length: n }, (_, i) => {
    const a = ((i + turn) * 2 * Math.PI) / n;
    return [50 + r * Math.sin(a), 50 - r * Math.cos(a)];
  });
  const mirror = (panes) => [...panes, ...panes.map((p) => p.map(([x, y]) => [100 - x, y]))];
  const rim = ring(10, 48, 0.5), table = ring(10, 36);
  const penta = ring(10, 48), pentaIn = ring(5, 30);
  const hexa = ring(6, 48), hexaIn = ring(3, 34);
  return {
    100: { number: [50, 61, 32], outline: rim, panes: rim.flatMap((p, i) => {
      const j = (i + 1) % 10;
      return [[rim[(i + 9) % 10], p, table[i]], [p, table[i], table[j]]];
    }) },
    20: { number: [50, 61, 27], outline: hexa, panes: hexaIn.flatMap((p, i) => {
      const h = (n) => hexa[(2 * i + n + 6) % 6];
      return [[p, h(-1), h(0)], [p, h(0), h(1)], [p, h(1), hexaIn[(i + 1) % 3]]];
    }) },
    12: { number: [50, 61, 32], outline: penta, panes: pentaIn.map((p, i) =>
      [p, penta[2 * i], penta[2 * i + 1], penta[(2 * i + 2) % 10], pentaIn[(i + 1) % 5]]) },
    10: { number: [50, 57, 30], outline: [[50, 2], [95, 40], [95, 58], [50, 98], [5, 58], [5, 40]],
      panes: mirror([[[50, 2], [95, 40], [95, 58], [77, 60]], [[77, 60], [95, 58], [50, 98], [50, 76]]]) },
    8: { number: [50, 64, 32], outline: hexa, panes: [...mirror([[hexa[0], hexa[1], hexa[2]]]), [hexa[2], hexa[3], hexa[4]]] },
    6: { number: [39, 73, 36], outline: [[6, 28], [28, 6], [94, 6], [94, 72], [72, 94], [6, 94]],
      panes: [[[6, 28], [28, 6], [94, 6], [72, 28]], [[72, 28], [94, 6], [94, 72], [72, 94]]] },
    4: { number: [44, 78, 32], outline: [[50, 5], [97, 74], [75, 94], [3, 86]], panes: [[[50, 5], [97, 74], [75, 94]]] },
    3: { number: [36, 81, 32], outline: [[36, 20], [66, 5], [97, 76], [69, 93], [3, 93]], panes: [[[36, 20], [66, 5], [97, 76], [69, 93]]] },
  };
})();
{
  const points = (list) => list.map((p) => p.map((n) => n.toFixed(1)).join()).join(' ');
  const pane = (list) => {
    const [x, y] = [0, 1].map((i) => list.reduce((sum, p) => sum + p[i], 0) / list.length);
    const light = ((50 - y) * 0.8 + (50 - x) * 0.6) / 48; // from the top left
    return `<polygon points="${points(list)}" fill="${light > 0 ? '#fff' : '#050608'}" fill-opacity="${(Math.abs(light) * (light > 0 ? 0.4 : 0.5)).toFixed(2)}"/>`;
  };
  document.body.insertAdjacentHTML('beforeend', `<svg class="defs" aria-hidden="true">${Object.entries(DICE).map(([sides, d]) => `<symbol id="d${sides}" viewBox="0 0 100 100" overflow="visible">
    <g class="lead"><polygon class="glass" points="${points(d.outline)}"/>${d.panes.map(pane).join('')}</g></symbol>`).join('')}
    <clipPath id="d100-edge"><polygon points="${points(DICE[100].outline)}"/></clipPath></svg>`);
  $('sides').innerHTML = [100, 20, 12, 10, 8, 6, 4, 3].map((n) => `<label><input type="radio" name="sides" value="${n}"${n === 100 ? ' checked' : ''}>
    <svg viewBox="0 0 100 100" aria-hidden="true"><use href="#d${n}"/></svg><span>d${n}</span></label>`).join('');
}

// Blank dice before the roll. After it, the die that counts is lit, a Nat 1 is ruby and a Nat 100 is gold.
const GLINT = `<g clip-path="url(#d100-edge)"><g class="glint"><path d="M-6-10h22v120h-22zM24-10h7v120h-7z"/></g></g>
  <path class="spark" d="M80 0Q82 18 100 20 82 22 80 40 78 22 60 20 78 18 80 0Z"/>`;
function drawDice(count, sides, values = [], { paradox, keptIndex, cancelled = [] } = {}) {
  const [x, y, size] = DICE[sides].number;
  $('dice-row').innerHTML = Array.from({ length: count }, (_, i) => {
    const v = values[i], out = !paradox && cancelled.includes(i), kept = i === keptIndex;
    const nat = sides === 100 && (v === 1 || v === 100) ? `nat${v}` : '';
    const caption = out ? 'Cancelled' : kept && count > 1 ? 'Result' : nat ? `Nat ${v}` : '';
    return `<div class="die ${v === undefined ? '' : 'rolled'} ${kept ? 'kept' : ''} ${out ? 'cancelled' : ''} ${nat}">
      <svg viewBox="0 0 100 100"><use href="#d${sides}"/>${out ? '<path class="x" d="M12 12 88 88M88 12 12 88"/>' : ''}
      <text x="${x}" y="${y}" font-size="${size}" text-anchor="middle">${v ?? ''}</text>${nat === 'nat100' ? GLINT : ''}</svg><small>${caption}</small></div>`;
  }).join('');
}

// Critical success: gold and cobalt shards burst out of the die that counts. Critical paradox: ruby and gold
// shards rush in from both sides and cancel out in the middle. The frame stays until the form changes.
function celebrate(kind) {
  const burst = $('burst');
  burst.className = kind;
  burst.innerHTML = '';
  if (!kind) return;
  const box = burst.getBoundingClientRect(), die = document.querySelector('.die.kept svg')?.getBoundingClientRect();
  const crit = kind === 'crit', x = crit ? die.x + die.width / 2 - box.x : box.width / 2, y = crit ? die.y + die.height / 2 - box.y : box.height / 2;
  burst.innerHTML = Array.from({ length: crit ? 36 : 32 }, (_, i) => {
    const angle = i * 2.4, far = crit ? 0.35 + ((i * 7) % 13) / 13 : 1; // 2.4 is the golden angle: an even, unordered spread
    const dx = crit ? Math.cos(angle) * far * box.width * 0.75 : (i % 2 ? 1 : -1) * (box.width / 2 + 20);
    const dy = crit ? Math.sin(angle) * far * box.height * 0.8 : (((i * 5) % 16) / 15 - 0.5) * box.height * 1.1;
    return `<i style="left:${x}px;top:${y}px;--dx:${dx.toFixed()}px;--dy:${dy.toFixed()}px;--turn:${(i % 2 ? 1 : -1) * (120 + i * 9)}deg;--size:${13 + ((i * 5) % 12)}px;--wait:${(i % 8) * 25}ms"></i>`;
  }).join('');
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
  const { chances } = R.rowChances(a.rows, f.extra, f.mod);
  $('action-table').innerHTML = `<h3>${esc(a.name)}</h3>
    <p class="hint">${a.stat ? `${STATS[a.stat]}.` : ''} ${esc(a.note ?? '')}</p>
    <div class="scroll"><table><tr><th>Result</th><th>Outcome</th><th class="num">Chance</th></tr>
    ${a.rows.map(([result, text], i) => `<tr class="${i === hit ? 'hit' : chances[i] ? '' : 'zero'}"><td>${result}</td><td>${esc(text)}</td><td class="num muted">${percent(chances[i])}</td></tr>`).join('')}</table></div>`;
}

// Shown before rolling. Any change to the form returns here.
function forecast() {
  const f = readForm();
  renderMode();
  drawDice(R.diceMode(f.extra).count, f.sides);
  celebrate('');
  drawAction(f);
  $('result').innerHTML = `<p class="muted">${R.modeLabel(f.extra)}, ${R.signed(f.mod)}`
    + (f.dc === null ? (R.findAction(ACTIONS, f.action) ? '.' : '. Set a DC to see the chance of success.') : `. <strong class="good">${percent(R.chance(f.sides, f.extra, f.mod, f.dc))}</strong> chance to beat DC ${f.dc}.`) + '</p>';
}

$('roll-form').onsubmit = whileBusy($('roll'), async () => {
  const f = readForm(), entry = current;
  const turn = { action: f.action, stat: f.stat, mod: int($('mod').value), dice: extraDice, dc: f.dc };
  const { values, real } = await rollDice(R.diceMode(f.extra).count, f.sides);
  const r = R.resolve(values, f.extra, f.sides), { kept, paradox } = r;
  const total = paradox ? 'paradox' : kept + f.mod;

  const crit = f.sides === 100 && (kept === 1 || kept === 100);
  const success = paradox || (f.dc === null && !crit) ? null : R.succeeds(kept, f.mod, f.dc, f.sides);
  const verdict = paradox ? 'The dice cancel out. The GM decides what happens.'
    : crit ? `Natural ${kept}: critical ${success ? 'success' : 'failure'}`
    : success === null ? '' : `${success ? 'Success' : 'Failure'} against DC ${f.dc}`;
  const action = f.sides === 100 ? R.findAction(ACTIONS, f.action) : null;
  const row = action && !paradox ? R.outcomeRow(action.rows, kept, total) : -1;
  const outcome = row < 0 ? '' : R.outcomeText(action.rows, row);
  const notes = [];
  if (f.sides === 100 && !paradox) {
    if (f.c?.kind === 'individual' && !action?.noExp) notes.push(`${R.signed(R.expFor(kept, total))} EXP`);
    if (f.c?.kind === 'ascend' || f.c?.kind === 'decline') notes.push(`${R.signed(R.cycleFor(kept, f.c.kind))} Cycle Points`);
  }
  const dice = (values.length > 1 ? `${R.modeLabel(f.extra)} (${values.join(', ')})` : `d${f.sides}`) + (paradox ? '' : ` = ${kept}`);
  const sum = (f.mod && !paradox ? `${dice}, ${R.signed(f.mod)} = ${total}` : dice)
    + (r.cancelled.length && !paradox ? `. ${r.cancelled.length > 1 ? 'Nat 1s cancel' : 'Nat 1 cancels'} ${r.cancelled.map((i) => values[i]).join(' and ')}.` : '');
  const shown = paradox ? 'Critical paradox' : total;

  drawDice(values.length, f.sides, values, r);
  drawAction(f, row);
  const title = [f.name, f.action, STATS[f.stat]].filter(Boolean).join(' · ') || 'Roll';
  $('result').innerHTML = `<span class="total ${paradox ? 'paradox' : crit ? `nat${kept}` : ''}">${shown}</span><div>
    ${title === 'Roll' ? '' : `<p>${esc(title)}</p>`}
    ${verdict ? `<p class="${success === null ? '' : success ? 'good' : 'bad'}"><strong>${verdict}</strong></p>` : ''}
    ${outcome ? `<p class="outcome-text">${esc(outcome)}</p>` : ''}
    <p class="muted">${sum}</p>${notes.length ? `<p><strong>${notes.join(', ')}</strong></p>` : ''}</div>`;
  celebrate(paradox ? 'paradox' : crit && kept === 100 ? 'crit' : '');
  addLog(title, [outcome, verdict, sum, notes.join(', ')].filter(Boolean).join('\n'), real, shown);

  // Actions are always d100, so other dice are side rolls that don't use up a turn.
  if (!state.initiative.order.length || f.sides !== 100) return;
  if (entry !== null) state.initiative.turns[entry] = { ...turn, total };
  goTo(nextUp(), true);
  if (matchMedia('(pointer: fine)').matches) $('action').focus();
  // The form now belongs to someone else, so a stray double click must not roll for them.
  await new Promise((done) => setTimeout(done, 600));
});

// The arrow beside the text field is a native select. Its blank option stands for a typed action.
$('action-pick').innerHTML = '<option value="" hidden></option>' + [...Object.entries(STATS), [null, 'Other']].map(([id, label]) =>
  `<optgroup label="${label}">${options(ACTIONS.filter((a) => (a.stat ?? null) === id).map((a) => [a.name, a.name]))}</optgroup>`).join('');
let lastAction = null;
$('roll-form').oninput = (e) => {
  if (e.target.id === 'who') return;
  if (e.target.id === 'action-pick') $('action').value = e.target.value;
  if (e.target.id === 'action' || e.target.id === 'action-pick') {
    // Picking an action selects its Stat. Population Actions skip this, since they don't use Stats.
    const a = R.findAction(ACTIONS, $('action').value);
    if (a && a !== lastAction) {
      const radio = document.querySelector(`[name=stat][value="${a.stat ?? ''}"]`);
      if (radio) radio.checked = true;
    }
    lastAction = a;
    $('action-pick').value = a?.name ?? '';
  }
  forecast();
};
$('who').onchange = () => {
  // Choosing someone from the initiative order here is the same as clicking them in the tracker.
  const { order, turns } = state.initiative, matches = order.map((_, i) => i).filter((i) => sameName(order[i], whoName()));
  if (matches.length) return goTo(matches.find((i) => !turns[i]) ?? matches[0]);
  current = null;
  resetForm();
  renderTurns();
};
// The limit counts the dice that come with the Stat.
const addDice = (n) => { const f = readForm(); extraDice = capExtra(f.extra + n) - f.statDice; forecast(); };
$('fewer').onclick = () => addDice(-1);
$('more').onclick = () => addDice(1);

// Leftover modifiers from the previous roller are an easy mistake, so changing who rolls clears them.
// With `keepResult`, the last roll stays on screen until the form is edited.
function resetForm({ action = '', stat = '', mod = 0, dice = 0, dc = null } = {}, keepResult = false) {
  $('action').value = action;
  lastAction = R.findAction(ACTIONS, action);
  $('action-pick').value = lastAction?.name ?? '';
  $('mod').value = mod;
  $('dc').value = dc ?? '';
  document.querySelector('[name=sides][value="100"]').checked = true;
  extraDice = dice;
  renderStats();
  const radio = document.querySelector(`[name=stat][value="${stat}"]`);
  if (radio) radio.checked = true;
  if (keepResult) renderMode(); else forecast();
}

// ---- initiative ----
const initiativeNames = () => state.initiative.names.split('\n').map((n) => n.trim()).filter(Boolean);
const missingFromList = () => {
  const listed = initiativeNames();
  return state.roster.map((c) => c.name.trim()).filter((n) => n && !listed.some((l) => sameName(l, n)));
};

function renderInitiative() {
  $('round').value = state.initiative.round ?? '';
  $('initiative-names').value = state.initiative.names;
  $('add-roster').disabled = !missingFromList().length;
  renderInitiativeResult();
}

function renderInitiativeResult() {
  const { rolled, round } = state.initiative;
  $('roll-initiative').textContent = rolled.length ? 'Roll again' : 'Roll initiative';
  $('roll-initiative').className = rolled.length ? '' : 'primary';
  $('initiative-result').innerHTML = !rolled.length ? '' : `<ol class="order">${rolled.map((n, i) =>
    `<li style="animation-delay:${Math.min(i * 60, 900)}ms">${esc(n)}</li>`).join('')}</ol>
    <div class="actions"><button class="primary" id="use-order">Start ${round ? `Round ${round}` : 'the Round'}</button><span class="muted">Opens the Dice tab with ${esc(rolled[0])} up first.</span></div>`;
}

$('round').onchange = (e) => {
  const s = state.initiative, round = roundNumber(e.target.value), old = s.round;
  if (round || !s.order.length) {
    s.round = round;
    // Changing the number after rolling initiative is a correction, so what was logged moves with it.
    if (round && (s.order.length || s.rolled.length)) for (const entry of state.log) if (entry.round === old) entry.round = round;
  }
  $('initiative-error').textContent = '';
  save();
  renderInitiative();
  renderTurns();
  renderLog();
};
$('initiative-names').oninput = (e) => {
  state.initiative.names = e.target.value;
  state.initiative.rolled = []; // the list changed, so the result no longer matches it
  $('add-roster').disabled = !missingFromList().length;
  $('initiative-error').textContent = '';
  save();
  renderInitiativeResult();
};
$('add-roster').onclick = () => {
  state.initiative.names = [...initiativeNames(), ...missingFromList()].join('\n');
  state.initiative.rolled = [];
  $('initiative-error').textContent = '';
  save();
  renderInitiative();
};
$('roll-initiative').onclick = whileBusy($('roll-initiative'), async () => {
  const source = state.initiative.names, names = initiativeNames();
  const problem = !state.initiative.round ? 'Enter the Round number first.' : names.length ? '' : 'Add at least one name first.';
  $('initiative-error').textContent = problem;
  if (problem) return;
  $('finished').hidden = true;
  const { items, real } = await shuffle(names);
  if (source !== state.initiative.names) return;
  state.initiative.rolled = items;
  addLog('Initiative', items.map((n, i) => `${i + 1}. ${n}`).join('\n'), real);
  renderInitiativeResult();
});
$('initiative-result').onclick = (e) => {
  if (e.target.id !== 'use-order') return;
  const s = state.initiative;
  if (s.turns.some(Boolean) && s.turns.includes(null) && !confirm('The current Round still has turns left. Start a new one anyway?')) return;
  s.order = s.rolled;
  s.turns = s.order.map(() => null);
  s.rolled = [];
  save();
  goTo(0);
  renderInitiativeResult();
  location.hash = 'dice';
};

// The entry being rolled for, as an index in the order. Null when rolling outside the order.
let current = null;
const nextUp = () => { const i = state.initiative.turns.indexOf(null); return i < 0 ? null : i; };

// Puts an entry in the dice form. Entries that already went get their last roll's settings back.
function goTo(index, keepResult = false) {
  const { turns } = state.initiative;
  current = index;
  save();
  if (index === null) $('who').value = '';
  renderWho();
  resetForm(turns[index] ?? {}, keepResult);
  renderTurns();
}

function renderTurns() {
  const { order, turns, round } = state.initiative, next = nextUp();
  $('turns').hidden = $('order').hidden = !order.length;
  const heading = current !== null ? esc(order[current]) : next === null ? 'Everyone has gone' : esc(whoName() || 'Anyone');
  const status = [round && `Round ${round}`, current !== null ? (turns[current] ? 'rolling again' : `turn ${current + 1} of ${order.length}`) : next === null ? '' : 'outside the order'];
  $('turns').innerHTML = `<h2>${heading} <span class="muted">${status.filter(Boolean).join(', ')}</span></h2>
    <button class="quiet" data-clear>Clear order</button>
    ${current !== null && !turns[current] ? '<button data-skip>Skip</button>' : ''}
    <button data-finish${next === null ? ' class="primary"' : ''}>Finish Round</button>`;
  $('order').innerHTML = order.map((n, i) => `<li><button data-turn="${i}" class="${turns[i] ? 'done' : ''}"${i === current ? ' aria-current="step"' : ''}>
    <span>${i + 1}</span><span>${esc(n)}</span><strong>${turns[i] ? turns[i].total ?? 'skipped' : ''}</strong></button></li>`).join('');
  // Where the list scrolls (phones), keep whoever is up in view.
  if (current !== null) $('order').scrollTop = $('order').children[current].offsetTop - 60;
}

// Saves this Round's log as a file, clears the order and moves on to the next Round number.
function finishRound() {
  const s = state.initiative, { round } = s;
  if (s.turns.includes(null) && !confirm('Some turns are left. Finish the Round anyway?')) return;
  const file = `map-game-round${round ? `-${round}` : ''}.txt`;
  const entries = state.log.filter((e) => e.round === round).reverse(); // the log is newest first
  download(file, `${round ? `Round ${round}` : 'Round'}\n\n${entries.map((e) => `${heading(e)}\n${e.detail}\n(${when(e)})\n`).join('\n')}`, 'text/plain');
  Object.assign(s, { order: [], turns: [], rolled: [], round: round && round + 1 });
  goTo(null);
  renderInitiative();
  $('finished').textContent = `${round ? `Round ${round}` : 'The Round'} is finished. Its log was downloaded as ${file}.`;
  $('finished').hidden = false;
  location.hash = 'initiative';
}

$('turns').onclick = $('order').onclick = (e) => {
  const button = e.target.closest('button'), s = state.initiative;
  if (!button) return;
  if (button.dataset.turn !== undefined) {
    goTo(Number(button.dataset.turn));
    $('order').children[current].firstElementChild.focus();
  }
  if (button.hasAttribute('data-skip')) {
    s.turns[current] = { total: null };
    goTo(nextUp());
  }
  if (button.hasAttribute('data-clear') && confirm('Clear the initiative order without saving a log file?')) {
    s.order = [];
    s.turns = [];
    goTo(null);
  }
  if (button.hasAttribute('data-finish')) finishRound();
};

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
      const { kept: natural, paradox, cancelled } = R.resolve(roll.values, s.extra, 100);
      const outcome = paradox ? 'paradox' : R.fate(natural, s);
      const r = { n, s, natural: natural ?? '–', outcome, note: '', dice: roll.values.map((v, i) => (cancelled.includes(i) && !paradox ? `${v} (cancelled)` : v)).join(', ') };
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
  const fateText = { dies: 'Dies', retires: 'Retires', stays: 'Stays', paradox: 'Critical paradox, GM decides' };
  $('notables-results').innerHTML = `<div class="scroll"><table>
    <tr><th>Notable</th><th>Roll</th><th>DCs</th><th>Outcome</th><th>Magnum Opus</th></tr>
    ${rolled.flatMap((l) => l.results.map((r) => `<tr>
      <td><strong>${esc(r.n.name)}</strong><br><span class="muted">${esc(nameOf(l.c))}, age ${r.n.age}</span></td>
      <td>${r.natural}${r.s.extra ? `<br><span class="muted">${R.modeLabel(r.s.extra)}: ${r.dice}</span>` : ''}</td>
      <td class="muted nowrap">Death ${r.s.death}${r.s.retire ? `<br>Retirement ${r.s.retire}` : ''}</td>
      <td class="${r.outcome === 'stays' ? '' : 'bad'}"><strong>${fateText[r.outcome]}</strong></td>
      <td>${esc(r.note.replace('Magnum Opus ', ''))}</td></tr>`)).join('')}</table></div>
    <div class="actions"><button id="apply-notables">Update the lists for next Round</button>
    <span class="muted">Removes the dead and retired, adds ${R.YEARS_PER_ROUND} years, and saves Magnum Opus progress.${rolled.some((l) => l.results.some((r) => r.outcome === 'paradox')) ? ' Anyone with a critical paradox stays listed until you decide.' : ''}</span></div>`;
  for (const l of rolled) {
    addLog(`${nameOf(l.c)} · Notables`, l.results.map((r) => `${r.n.name}: ${r.s.extra ? `${R.modeLabel(r.s.extra)} (${r.dice})${r.outcome === 'paradox' ? '' : ' = '}` : ''}${r.outcome === 'paradox' ? ', critical paradox' : `${r.natural}, ${r.outcome}`}${r.note ? `. ${r.note}` : ''}`).join('\n'), real);
  }
});

$('notables-results').onclick = (e) => {
  if (e.target.id !== 'apply-notables' || !pendingNotables) return;
  for (const { c, results } of pendingNotables) {
    c.notables = results.filter((r) => r.outcome === 'stays' || r.outcome === 'paradox').map((r) => R.formatNotable({
      ...r.n, age: r.n.age + R.YEARS_PER_ROUND, opus: r.opus ?? r.n.opus,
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
  current = null; // a Population Action is extra, so it doesn't use up the turn
  resetForm({ action: e.target.dataset.roll });
  renderTurns();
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
  forecast();
  $('add-roster').disabled = !missingFromList().length;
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
  const { roster, routes, initiative } = state;
  download(`map-game-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ roster, routes, initiative }, null, 1), 'application/json');
};
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { /* handled below */ }
  if (!Array.isArray(data?.roster) || !Array.isArray(data?.routes)) return alert("That file isn't an export from this page.");
  if ((state.roster.length || state.routes.length || state.initiative.names) && !confirm('Replace the current roster, trade routes and initiative with this file?')) return;
  const { roster, routes, initiative } = clean(data);
  Object.assign(state, { roster, routes, initiative });
  renderAll();
  save();
};

// ---- start ----
function renderAll() {
  renderRoster();
  goTo(nextUp());
  renderInitiative();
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
