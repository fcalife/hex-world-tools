// Rulebook maths. No DOM and no randomness in here.

// Extra dice on top of the first one. Going below one die turns into Worst of: -1 is Worst of 2.
export const diceMode = (extra) => (extra >= 0 ? { count: 1 + extra, worst: false } : { count: 1 - extra, worst: true });
export const modeLabel = (extra) => {
  const { count, worst } = diceMode(extra);
  return count === 1 ? '1 die' : `${worst ? 'Worst' : 'Best'} of ${count}`;
};
export const keep = (values, extra) => (diceMode(extra).worst ? Math.min(...values) : Math.max(...values));

// Works out which die counts.
// On d100 with Best of dice, each Nat 1 cancels one of the highest other dice: 1, 70, 90 gives 70. If that
// leaves only Nat 1s, the result is a Nat 1. When the dice are nothing but Nat 1s and Nat 100s in equal
// numbers, no die counts and it's a critical paradox.
export function resolve(values, extra, sides) {
  const ones = values.filter((v) => v === 1).length, hundreds = values.filter((v) => v === 100).length;
  if (sides === 100 && ones && ones === hundreds && ones + hundreds === values.length) {
    return { paradox: true, kept: null, keptIndex: -1, cancelled: values.map((_, i) => i) };
  }
  const cancels = sides === 100 && !diceMode(extra).worst ? ones : 0;
  const cancelled = values.map((_, i) => i).filter((i) => values[i] !== 1)
    .sort((a, b) => values[b] - values[a]).slice(0, cancels);
  const kept = keep(values.filter((_, i) => !cancelled.includes(i)), extra);
  return { paradox: false, kept, keptIndex: values.findIndex((v, i) => v === kept && !cancelled.includes(i)), cancelled };
}

const choose = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i; return c; };

// Exact odds of resolve(): p[v] is the chance that v counts.
export function distribution(sides, extra) {
  const { count: n, worst } = diceMode(extra), p = Array(sides + 1).fill(0);
  const fill = (atMost, weight, from) => { for (let v = from; v <= sides; v++) p[v] += weight * (atMost(v) - atMost(v - 1)); };
  let paradox = 0;
  if (sides !== 100 || worst || n === 1) {
    fill((v) => (worst ? 1 - (1 - v / sides) ** n : (v / sides) ** n), 1, 1);
    if (sides === 100 && worst && n % 2 === 0) { paradox = choose(n, n / 2) * 0.01 ** n; p[1] -= paradox; }
    return { p, paradox };
  }
  for (let ones = 0; ones <= n; ones++) {
    const rest = n - ones, weight = choose(n, ones) * 0.01 ** ones * 0.99 ** rest;
    if (rest <= ones) { // every other die is cancelled
      const allHundreds = rest === ones ? (1 / 99) ** rest : 0;
      paradox += weight * allHundreds;
      p[1] += weight * (1 - allHundreds);
    } else { // the highest `ones` of the rest are cancelled, so the next one down counts
      fill((v) => {
        const above = (100 - v) / 99;
        let sum = 0;
        for (let j = 0; j <= ones; j++) sum += choose(rest, j) * above ** j * (1 - above) ** (rest - j);
        return sum;
      }, weight, 2);
    }
  }
  return { p, paradox };
}

// The DC has to be beaten: matching it fails. On d100, a Nat 1 always fails and a Nat 100 always succeeds.
export function succeeds(natural, mod, dc, sides) {
  if (sides === 100 && (natural === 1 || natural === 100)) return natural === 100;
  return natural + mod > dc;
}
export const chance = (sides, extra, mod, dc) =>
  distribution(sides, extra).p.reduce((sum, c, v) => (v && succeeds(v, mod, dc, sides) ? sum + c : sum), 0);

export function expFor(natural, total) {
  if (natural === 1 || natural === 100) return 100;
  if (total <= 0 || total >= 101) return 80;
  if (total <= 20 || total >= 81) return 65;
  if (total <= 40 || total >= 61) return 55;
  return 50;
}

// Uses the number on the die, before modifiers.
export function cycleFor(natural, phase) {
  const step = Math.ceil(natural / 10);
  return phase === 'decline' ? step - 11 : step;
}

// ---- Common Actions ----
export const findAction = (actions, name) => actions.find((a) => a.name.toLowerCase() === name.trim().toLowerCase());

// Index of the outcome row for a roll. A natural 1 or 100 wins over the total.
export function outcomeRow(rows, natural, total) {
  const result = natural === 1 || natural === 100 ? `Nat ${natural}` : total <= 0 ? '≤ 0' : total >= 101 ? '≥ 101' : null;
  return rows.findIndex(([r]) => {
    if (result) return r === result;
    const [low, high] = r.split('-').map(Number);
    return total >= low && total <= high;
  });
}

// The outcome in full, including the row it builds on ("As ≥ 101 plus...").
export function outcomeText(rows, index) {
  const [, text] = rows[index];
  const base = /^(You )?as (≥ )?101/i.test(text) ? '≥ 101' : /^as above/i.test(text) ? rows[index - 1][0] : null;
  return base ? `${text}\n(${base}: ${rows.find(([r]) => r === base)[1]})` : text;
}

// Chance of landing on each row, and of a critical paradox, which has no row.
export function rowChances(rows, extra, mod) {
  const { p, paradox } = distribution(100, extra), chances = rows.map(() => 0);
  for (let v = 1; v <= 100; v++) chances[outcomeRow(rows, v, v + mod)] += p[v];
  return { chances, paradox };
}

// ---- Notables ----
// Years from average life expectancy -> [Retirement DC, Death DC]
const SURVIVAL = {
  '-100': [15, 1], '-90': [13, 2], '-80': [12, 3], '-70': [11, 4], '-60': [10, 5], '-50': [9, 6],
  '-40': [9, 7], '-30': [9, 8], '-20': [0, 9], '-10': [0, 10], 0: [0, 12], 10: [0, 22], 20: [0, 34],
  30: [0, 47], 40: [0, 60], 50: [0, 72], 60: [0, 82], 70: [0, 90], 80: [0, 95], 90: [0, 98], 100: [0, 100],
};

export const YEARS_PER_ROUND = 10;
const floor10 = (n) => Math.floor(n / 10) * 10;

// Ages always round down to a multiple of 10. More than 100 years under the life expectancy adds
// Best of dice: 101-150 years is Best of 2, 151-200 is Best of 3, and so on.
export function survival(age, expectancy) {
  const diff = floor10(age) - expectancy;
  const [retire, death] = SURVIVAL[Math.min(100, Math.max(-100, floor10(diff)))];
  return { retire, death, extra: Math.max(0, Math.ceil((-diff - 100) / 50)) };
}

export const fate = (natural, { retire, death }) => (natural <= death ? 'dies' : natural <= retire ? 'retires' : 'stays');

// The bar resets to 0 with no carry-over, and its maximum grows by 50.
export function advanceOpus({ progress, max }, gain) {
  const next = Math.max(0, progress + gain);
  return next >= max ? { progress: 0, max: max + 50, treasure: true } : { progress: next, max, treasure: false };
}

const lines = (text) => text.split('\n').map((l) => l.replace(/\t+/g, ', ').trim()).filter(Boolean);
const NOTABLE = /^(.+?)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([+-]?\d+)(?:\s*,\s*(\d+)\s*\/\s*(\d+))?)?$/;

// "Name, age, life expectancy[, stat bonus[, progress/max]]". Without a stat bonus there is no Magnum Opus.
export function parseNotables(text) {
  return lines(text).map((line) => {
    const m = line.match(NOTABLE);
    if (!m) throw new Error(`Can't read "${line}". Use: name, age, life expectancy, stat bonus, progress/max`);
    const opus = m[4] === undefined ? null : { progress: Number(m[5] ?? 0), max: Number(m[6] ?? 100) };
    if (opus && opus.max < 1) throw new Error(`Can't read "${line}". The Magnum Opus maximum must be at least 1.`);
    return { name: m[1], age: Number(m[2]), expectancy: Number(m[3]), bonus: Number(m[4] ?? 0), opus };
  });
}

export const signed = (n) => (n < 0 ? String(n) : `+${n}`);
export const formatNotable = (n) =>
  [n.name, n.age, n.expectancy, ...(n.opus ? [signed(n.bonus), `${n.opus.progress}/${n.opus.max}`] : [])].join(', ');

// ---- Population Actions ----
// "Action[, weight]". The weight defaults to 1.
export function parseActions(text) {
  const actions = lines(text).map((line) => {
    const m = line.match(/^(.+?)\s*,\s*(\d+)$/);
    return m ? { name: m[1], weight: Number(m[2]) } : { name: line, weight: 1 };
  });
  const total = actions.reduce((sum, a) => sum + a.weight, 0);
  if (!total) throw new Error('Add at least one action with a weight above 0.');
  if (total > 1000) throw new Error('Weights can add up to 1000 at most.');
  return { actions, total };
}

// `roll` is 1 to the total weight.
export const pickAction = (actions, roll) => actions.find((a) => (roll -= a.weight) <= 0);

// ---- Trade ----
// A route is { nodes: [{ name, owner, level }], extra }, with nodes in order along the line.
// `extra` is Trade Value beyond the base, which is the sum of the node levels.
export const ownerKey = (name) => name.trim().toLowerCase();

// "Node, owner, level"
export function parseNodes(text) {
  return lines(text).map((line) => {
    const m = line.match(/^(.+?)\s*,\s*([^,]+?)\s*,\s*([1-5])$/);
    if (!m) throw new Error(`Can't read "${line}". Use: node, owner, level from 1 to 5`);
    return { name: m[1], owner: m[2], level: Number(m[3]) };
  });
}
export const formatNodes = (nodes) => nodes.map((n) => `${n.name}, ${n.owner}, ${n.level}`).join('\n');

const sumLevels = (nodes) => nodes.reduce((sum, n) => sum + n.level, 0);

export function routeStats({ nodes, extra }) {
  const levels = sumLevels(nodes), value = levels + extra, owners = new Map();
  for (const n of nodes) {
    const k = ownerKey(n.owner);
    if (!owners.has(k)) owners.set(k, { name: n.owner, levels: 0, share: 0 });
    const o = owners.get(k);
    o.levels += n.level;
    o.share = (value / levels) * o.levels;
  }
  return { levels, value, owners };
}

// Splits a route after node `i`, or around it when the node itself is lost.
// Trade Value is divided by node levels, so the extra value splits in the same proportion.
export function cutRoute({ nodes, extra }, i, removeNode = false) {
  const levels = sumLevels(nodes);
  return [nodes.slice(0, removeNode ? i : i + 1), nodes.slice(i + 1)]
    .filter((part) => part.length)
    .map((part) => ({ nodes: part, extra: (extra * sumLevels(part)) / levels }));
}

export const joinRoutes = (a, b) => ({ nodes: [...a.nodes, ...b.nodes], extra: a.extra + b.extra });

// `sides` maps an owner key to 'a' or 'b'. The side with more node levels on a shared route can embargo
// each opponent there. The target either loses their extraction share or gives up the leverage.
export function embargoes(route, sides) {
  const { owners } = routeStats(route);
  const on = (side) => [...owners].filter(([k]) => sides[k] === side).map(([, o]) => o);
  const [a, b] = [on('a'), on('b')];
  if (!a.length || !b.length) return [];
  const [la, lb] = [a, b].map((side) => side.reduce((sum, o) => sum + o.levels, 0));
  if (la === lb) return [];
  const [by, targets, strength] = la > lb ? [a, b, la] : [b, a, lb];
  return targets.map((t) => ({ by: by.map((o) => o.name), target: t.name, loss: t.share, leverage: strength - t.levels }));
}
