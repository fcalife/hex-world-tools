import { key, visibleHexes } from './hex.js';

const TERRAIN_COLORS = {
  w: '#285aa0', p: '#aabe3c', f: '#1e641e', j: '#008c78', d: '#e6c878', b: '#dc6446',
  m: '#785032', s: '#f0f0fa', t: '#d7cdaa', x: '#8c3cb4', v: '#c81e14',
};
const FOG = 'rgba(8, 11, 16, 0.9)';
const DRAFT_KEY = 'hwt-draft';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const load = (path) => fetch(path, { cache: 'no-cache' }).then((r) => r.json());

const [map, served] = await Promise.all([load('data/map.json'), load('data/world.json')]);
let world = served;

// ponytail: a draft overrides the served files wholesale; if data/ changes elsewhere, discard the draft first.
try {
  const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
  if (draft) { map.terrain = draft.terrain; world = draft.world; showDraft(draft.saved); }
} catch { /* no storage: just use the served files */ }

function saveDraft() {
  const saved = new Date().toLocaleString();
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ terrain: map.terrain, world, saved })); } catch {}
  showDraft(saved);
}

function showDraft(saved) {
  $('draft').hidden = false;
  $('draft').textContent = `Unsaved draft (${saved}). Export to publish.`;
}

// ---- grid ----
const G = map.grid;
const center = (c, r) => [G.origin[0] + G.colSpacing * c, G.origin[1] + G.rowSpacing * (r + (c & 1) * 0.5)];
const CORNERS = [0, 1, 2, 3, 4, 5].map((i) => [G.size * Math.cos(i * Math.PI / 3), G.size * Math.sin(i * Math.PI / 3)]);

function hexPath(path, c, r) {
  const [x, y] = center(c, r);
  path.moveTo(x + CORNERS[0][0], y + CORNERS[0][1]);
  for (let i = 1; i < 6; i++) path.lineTo(x + CORNERS[i][0], y + CORNERS[i][1]);
  path.closePath();
}

function hexAt(x, y) {
  const c0 = Math.round((x - G.origin[0]) / G.colSpacing);
  let best = null, bestD = Infinity;
  for (let c = c0 - 1; c <= c0 + 1; c++) {
    const r0 = Math.round((y - G.origin[1]) / G.rowSpacing - (c & 1) * 0.5);
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      if (c < 0 || r < 0 || c >= G.cols || r >= G.rows) continue;
      const [cx, cy] = center(c, r), d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bestD) { bestD = d; best = [c, r]; }
    }
  }
  return best;
}

// ---- game state ----
let owner = new Map();
function indexOwners() {
  owner = new Map();
  for (const [id, n] of Object.entries(world.nations)) for (const h of n.hexes) owner.set(h, id);
}

const visionCache = new Map();
function vision(id) {
  if (!visionCache.has(id)) {
    const n = world.nations[id];
    const sources = n.hexes.map((h) => h.split(',').map(Number));
    visionCache.set(id, visibleHexes(map.terrain, sources, Number(n.range), n.seafaring));
  }
  return visionCache.get(id);
}

function changed() {
  visionCache.clear();
  indexOwners();
  saveDraft();
  draw();
}

let viewerId, mode = 'view', brush = null, overlayNation = '';
const user = () => world.users[viewerId] ?? { name: '?', tags: [] };
const isGM = () => user().tags.includes('*');
const canSee = (tag) => tag === 'public' || user().tags.includes('*') || user().tags.includes(tag);

// null means "everything" (GM without a vision overlay)
function visibleSet() {
  if (isGM()) return overlayNation ? vision(overlayNation) : null;
  const seen = new Set();
  for (const id in world.nations) if (canSee(id)) for (const k of vision(id).keys()) seen.add(k);
  return seen;
}

// ---- rendering ----
const canvas = $('map'), ctx = canvas.getContext('2d');
const img = new Image();
img.src = 'data/' + map.image;
const view = { s: 1, x: 0, y: 0 };

function fit() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  view.s = Math.min(w / img.width, h / img.height);
  view.x = (w - img.width * view.s) / 2;
  view.y = (h - img.height * view.s) / 2;
}

function draw() {
  const dpr = devicePixelRatio;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b1018';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.s * dpr, 0, 0, view.s * dpr, view.x * dpr, view.y * dpr);
  if (img.complete) ctx.drawImage(img, 0, 0);

  // one Path2D per fill style keeps ~13k hexes cheap to draw
  const vis = visibleSet(), groups = new Map();
  const add = (style, c, r) => {
    if (!groups.has(style)) groups.set(style, new Path2D());
    hexPath(groups.get(style), c, r);
  };
  for (let r = 0; r < G.rows; r++) {
    for (let c = 0; c < G.cols; c++) {
      const k = key(c, r);
      if (vis && !vis.has(k)) { add(FOG, c, r); continue; }
      if (mode === 'terrain') add(TERRAIN_COLORS[map.terrain[r][c]] + 'aa', c, r);
      const o = owner.get(k);
      if (o) add(world.nations[o].color + '77', c, r);
    }
  }
  for (const [style, path] of groups) { ctx.fillStyle = style; ctx.fill(path); }
}

// ---- interaction ----
const toWorld = (e) => {
  const b = canvas.getBoundingClientRect();
  return [(e.clientX - b.left - view.x) / view.s, (e.clientY - b.top - view.y) / view.s];
};

function describe(e) {
  const h = hexAt(...toWorld(e));
  if (!h) return 'Off the map.';
  const [c, r] = h, k = key(c, r), vis = visibleSet();
  if (vis && !vis.has(k)) return `Hex ${k} · unknown`;
  const o = owner.get(k);
  let text = `Hex ${k} · ${map.terrainTypes[map.terrain[r][c]]}${o ? ' · ' + esc(world.nations[o].name) : ''}`;
  if (isGM() && overlayNation && vis.has(k)) text += `<br>Vision cost ${vis.get(k)} of ${world.nations[overlayNation].range}`;
  return text;
}

function paint(e) {
  const h = hexAt(...toWorld(e));
  if (!h) return false;
  const [c, r] = h, k = key(c, r);
  if (mode === 'terrain') {
    if (map.terrain[r][c] === brush) return false;
    map.terrain[r] = map.terrain[r].slice(0, c) + brush + map.terrain[r].slice(c + 1);
  } else {
    const cur = owner.get(k) ?? '';
    if (cur === brush) return false;
    if (cur) world.nations[cur].hexes = world.nations[cur].hexes.filter((x) => x !== k);
    if (brush) world.nations[brush].hexes.push(k);
  }
  return true;
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, paint: isGM() && mode !== 'view' && e.button === 0, dirty: false };
  if (drag.paint && paint(e)) { drag.dirty = true; visionCache.clear(); indexOwners(); draw(); }
});
canvas.addEventListener('pointermove', (e) => {
  $('info').innerHTML = describe(e);
  if (!drag) return;
  if (drag.paint) {
    if (paint(e)) { drag.dirty = true; visionCache.clear(); indexOwners(); draw(); }
    return;
  }
  view.x += e.clientX - drag.x;
  view.y += e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  draw();
});
canvas.addEventListener('pointerup', () => {
  if (drag?.dirty) { saveDraft(); renderNations(); }
  drag = null;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const b = canvas.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
  const s = Math.min(8, Math.max(0.2, view.s * Math.exp(-e.deltaY * 0.0015)));
  view.x = mx - (mx - view.x) * (s / view.s);
  view.y = my - (my - view.y) * (s / view.s);
  view.s = s;
  draw();
}, { passive: false });
new ResizeObserver(draw).observe(canvas);
img.onload = () => { fit(); draw(); };

// ---- sidebar ----
const options = (entries, selected) =>
  entries.map(([v, label]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(label)}</option>`).join('');

function renderViewer() {
  $('viewer').innerHTML = options(Object.entries(world.users).map(([id, u]) => [id, u.name]), viewerId);
  $('gm').hidden = !isGM();
  if (!isGM()) { mode = 'view'; document.querySelector('[name=mode][value=view]').checked = true; }
}

function renderBrush() {
  $('brush-label').hidden = mode === 'view';
  const entries = mode === 'terrain'
    ? Object.entries(map.terrainTypes)
    : [...Object.entries(world.nations).map(([id, n]) => [id, n.name]), ['', '(unclaimed)']];
  if (!entries.some(([v]) => v === brush)) brush = entries[0][0];
  $('brush').innerHTML = options(entries, brush);
}

function renderOverlay() {
  if (!world.nations[overlayNation]) overlayNation = '';
  $('overlay').innerHTML = options([['', '(none)'], ...Object.entries(world.nations).map(([id, n]) => [id, n.name])], overlayNation);
}

function renderNations() {
  $('nations').innerHTML = '<tr class="muted"><td>Name</td><td></td><td>Range</td><td>Seafaring</td><td>Hexes</td><td></td></tr>' +
    Object.entries(world.nations).map(([id, n]) => `<tr data-id="${esc(id)}">
      <td><input type="text" data-f="name" value="${esc(n.name)}" title="id: ${esc(id)}"></td>
      <td><input type="color" data-f="color" value="${esc(n.color)}"></td>
      <td><input type="number" data-f="range" min="0" step="0.5" value="${esc(n.range)}"></td>
      <td><select data-f="seafaring">${options([['none', 'None'], ['basic', 'Basic'], ['advanced', 'Advanced']], n.seafaring)}</select></td>
      <td>${n.hexes.length}</td>
      <td><button data-del title="Delete nation">✕</button></td></tr>`).join('');
  renderBrush();
  renderOverlay();
}

function renderUsers() {
  $('users').innerHTML = Object.entries(world.users).map(([id, u]) => `<tr data-id="${esc(id)}">
    <td><input type="text" data-f="name" value="${esc(u.name)}" title="id: ${esc(id)}"></td>
    <td><input type="text" data-f="tags" value="${esc(u.tags.join(', '))}"></td>
    <td><button data-del title="Delete user">✕</button></td></tr>`).join('');
  renderViewer();
}

// Editable tables: one delegated handler per table
function bindTable(tableId, collection, render, parse = (f, v) => v) {
  $(tableId).addEventListener('change', (e) => {
    const id = e.target.closest('tr').dataset.id, f = e.target.dataset.f;
    if (!f) return;
    world[collection][id][f] = parse(f, e.target.value);
    render();
    changed();
  });
  $(tableId).addEventListener('click', (e) => {
    if (!e.target.hasAttribute('data-del')) return;
    const id = e.target.closest('tr').dataset.id;
    if (!confirm(`Delete "${world[collection][id].name}"?`)) return;
    delete world[collection][id];
    render();
    changed();
  });
}
bindTable('nations', 'nations', renderNations, (f, v) => (f === 'range' ? Number(v) : v));
bindTable('users', 'users', renderUsers, (f, v) => (f === 'tags' ? v.split(',').map((t) => t.trim()).filter(Boolean) : v));

const slug = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function addFrom(inputId, collection, make, render) {
  const name = $(inputId).value.trim(), id = slug(name);
  if (!id) return;
  if (world[collection][id]) return alert(`"${id}" already exists.`);
  world[collection][id] = make(name, id);
  $(inputId).value = '';
  render();
  changed();
}
$('add-nation').onclick = () => addFrom('new-nation', 'nations',
  (name) => ({ name, color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'), range: 8, seafaring: 'none', hexes: [] }),
  renderNations);
$('add-user').onclick = () => addFrom('new-user', 'users', (name, id) => ({ name, tags: ['public', id] }), renderUsers);

$('viewer').onchange = (e) => {
  viewerId = e.target.value;
  try { localStorage.setItem('hwt-viewer', viewerId); } catch {}
  renderViewer();
  draw();
};
document.querySelectorAll('[name=mode]').forEach((el) => el.onchange = () => { mode = el.value; renderBrush(); draw(); });
$('brush').onchange = (e) => { brush = e.target.value; };
$('overlay').onchange = (e) => { overlayNation = e.target.value; draw(); };

function download(name, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1) + '\n'], { type: 'application/json' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
$('export').onclick = () => { download('map.json', map); download('world.json', world); };
$('discard').onclick = () => {
  if (!confirm('Discard all unsaved edits and reload the published data?')) return;
  try { localStorage.removeItem(DRAFT_KEY); } catch {}
  location.reload();
};

// ---- start ----
let stored = null;
try { stored = localStorage.getItem('hwt-viewer'); } catch {}
viewerId = [new URLSearchParams(location.search).get('as'), stored].find((id) => id && world.users[id]) ?? Object.keys(world.users)[0];
indexOwners();
renderUsers();
renderNations();
