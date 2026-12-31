import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from './rules.js';
import { rollDie, shuffle } from './rng.js';
import { ACTIONS } from './actions.js';

test('dice penalties turn into Worst of', () => {
  assert.deepEqual([2, 0, -1, -2].map(R.modeLabel), ['Best of 3', '1 die', 'Worst of 2', 'Worst of 3']);
  assert.equal(R.keep([12, 78], 1), 78);
  assert.equal(R.keep([12, 78], -1), 12);
});

test('each Nat 1 cancels the highest other die', () => {
  const kept = (values, extra = values.length - 1) => R.resolve(values, extra, 100).kept;
  assert.equal(kept([1, 70, 90]), 70);
  assert.equal(kept([1, 1, 3, 50, 100]), 3);
  assert.equal(kept([100, 1, 100]), 100);
  assert.equal(kept([1, 50, 100]), 50);
  assert.equal(kept([12, 70, 90]), 90);
  assert.equal(kept([1, 70]), 1);
  assert.equal(kept([1, 1, 100]), 1);
  assert.equal(kept([1, 1]), 1);
  assert.deepEqual(R.resolve([90, 1, 90], 2, 100), { paradox: false, kept: 90, keptIndex: 2, cancelled: [0] });
  assert.equal(kept([1, 70, 90], -2), 1); // Worst of is unchanged
  assert.equal(R.resolve([1, 5, 10], 2, 10).kept, 10); // only d100 has Nat 1 rules
});

test('critical paradox', () => {
  const paradox = (values, extra = values.length - 1) => R.resolve(values, extra, 100).paradox;
  assert.ok(paradox([1, 100]) && paradox([100, 1, 1, 100]) && paradox([1, 100], -1));
  assert.ok(!paradox([1, 100, 50]) && !paradox([1, 1, 100]) && !paradox([1]) && !paradox([100, 100]));
});

test('odds match every possible roll', () => {
  for (const [count, extra] of [[1, 0], [2, 1], [3, 2], [2, -1]]) {
    const hits = Array(101).fill(0), total = 100 ** count;
    let paradoxes = 0;
    for (let n = 0; n < total; n++) {
      const values = Array.from({ length: count }, (_, i) => (Math.floor(n / 100 ** i) % 100) + 1);
      const r = R.resolve(values, extra, 100);
      if (r.paradox) paradoxes++; else hits[r.kept]++;
    }
    const { p, paradox } = R.distribution(100, extra);
    p.forEach((c, v) => assert.ok(Math.abs(c - hits[v] / total) < 1e-9, `${count} dice, ${v}`));
    assert.ok(Math.abs(paradox - paradoxes / total) < 1e-9);
  }
  for (const extra of [3, 4, 9, 11]) {
    const { p, paradox } = R.distribution(100, extra);
    assert.ok(Math.abs(p.reduce((a, b) => a + b) + paradox - 1) < 1e-9);
  }
});

test('the DC has to be beaten', () => {
  assert.ok(!R.succeeds(50, 10, 60, 100) && R.succeeds(51, 10, 60, 100));
  assert.ok(R.succeeds(100, 0, 211, 100) && !R.succeeds(1, 50, 20, 100));
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(R.chance(100, 0, 0, 60), 0.4);
  near(R.chance(100, 0, 0, 211), 0.01);
  near(R.chance(100, 0, 20, 5), 0.99);
  near(R.chance(10, 0, 0, 5), 0.5);
});

test('EXP table', () => {
  const by = [0, 1, 20, 21, 40, 41, 60, 61, 80, 81, 100, 101].map((t) => R.expFor(50, t));
  assert.deepEqual(by, [80, 65, 65, 55, 55, 50, 50, 55, 55, 65, 65, 80]);
  assert.equal(R.expFor(1, 50), 100);
  assert.equal(R.expFor(100, 120), 100);
});

test('Cycle Points table', () => {
  assert.deepEqual([1, 10, 11, 91, 100].map((n) => R.cycleFor(n, 'ascend')), [1, 1, 2, 10, 10]);
  assert.deepEqual([1, 10, 11, 91, 100].map((n) => R.cycleFor(n, 'decline')), [-10, -10, -9, -1, -1]);
});

test('every action table covers every roll', () => {
  assert.equal(new Set(ACTIONS.map((a) => a.name)).size, ACTIONS.length);
  for (const { name, rows } of ACTIONS) {
    const hit = new Set();
    for (let total = -5; total <= 105; total++) {
      const i = R.outcomeRow(rows, 50, total);
      assert.ok(i >= 0, `${name}: no row for ${total}`);
      hit.add(i);
    }
    for (const n of [1, 100]) hit.add(R.outcomeRow(rows, n, 50));
    assert.equal(hit.size, rows.length, `${name}: unreachable row`);
    for (const [, text] of rows) assert.ok(text && !text.includes('['  + 'Action'), name);
    for (const extra of [0, 1, 2, -1]) {
      const { chances, paradox } = R.rowChances(rows, extra, 15);
      assert.ok(Math.abs(chances.reduce((a, b) => a + b) + paradox - 1) < 1e-9);
    }
  }
});

test('action outcomes', () => {
  const at = (name, natural, total) => {
    const { rows } = R.findAction(ACTIONS, name);
    return R.outcomeText(rows, R.outcomeRow(rows, natural, total));
  };
  assert.equal(at('exploration', 45, 55), '6 Tiles revealed');
  assert.equal(at('Travel', 30, 30), '6 Tiles passed');
  assert.equal(at('Colonisation', 1, 16), 'The colonists form a splinter state (new NPC nation).');
  assert.equal(at('Travel', 100, 100).split('\n')[1], '(≥ 101: 25 Tiles passed)');
  assert.equal(at('Found/Reform/Schism Religion', 95, 110).split('\n')[1], '(81-100: Fully Schism or Reform an existing religion or found a new one)');
  assert.match(at('Rob Trade Route', 100, 120), /\(≥ 101: You steal 100%/);
  const { rows } = R.findAction(ACTIONS, 'Colonisation');
  const chances = R.rowChances(rows, 0, 0).chances.map((c) => Math.round(c * 100));
  assert.deepEqual(chances, [1, 0, 19, 20, 20, 20, 19, 0, 1]);
});

test('Notable survival', () => {
  assert.deepEqual(R.survival(30, 80), { retire: 9, death: 6, extra: 0 });
  assert.deepEqual(R.survival(39, 80), R.survival(30, 80)); // ages round down
  assert.equal(R.survival(80, 80).death, 12);
  assert.equal(R.survival(300, 80).death, 100);
  assert.deepEqual([100, 101, 150, 151, 200, 201].map((under) => R.survival(20, 20 + under).extra), [0, 1, 1, 2, 2, 3]);
  assert.deepEqual([6, 7, 9, 10].map((n) => R.fate(n, R.survival(30, 80))), ['dies', 'retires', 'retires', 'stays']);
});

test('Magnum Opus resets without carry-over', () => {
  assert.deepEqual(R.advanceOpus({ progress: 95, max: 100 }, 12), { progress: 0, max: 150, treasure: true });
  assert.deepEqual(R.advanceOpus({ progress: 1, max: 100 }, -5), { progress: 0, max: 100, treasure: false });
});

test('Notable lists survive a round trip', () => {
  const text = 'Mira, the Bold, 62, 80, +5, 40/100\nOld Tam, 71, 80';
  assert.equal(R.parseNotables(text).map(R.formatNotable).join('\n'), text);
  assert.equal(R.parseNotables('Mira\t62\t80\t-2')[0].bonus, -2);
  assert.throws(() => R.parseNotables('Mira'), /Can't read "Mira"/);
});

test('weighted Population Actions', () => {
  const { actions, total } = R.parseActions('Settle, 3\nPray\nNever, 0\nRiot, 2');
  assert.equal(total, 6);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((r) => R.pickAction(actions, r).name), ['Settle', 'Settle', 'Settle', 'Pray', 'Riot', 'Riot']);
  assert.throws(() => R.parseActions(''), /at least one/);
});

const route = { nodes: R.parseNodes('Port, Cydonia, 3\nFord, oasca, 2\nHold, cydonia, 1\nBay, Thenn, 4'), extra: 5 };

test('trade extraction shares', () => {
  const { levels, value, owners } = R.routeStats(route);
  assert.deepEqual([levels, value], [10, 15]);
  assert.deepEqual([...owners.values()].map((o) => [o.name, o.levels, o.share]), [['Cydonia', 4, 6], ['oasca', 2, 3], ['Thenn', 4, 6]]);
  assert.throws(() => R.parseNodes('Port, Cydonia, 6'), /level from 1 to 5/);
});

test('cutting and joining trade routes', () => {
  const parts = R.cutRoute(route, 1);
  assert.deepEqual(parts.map((p) => R.routeStats(p).value), [7.5, 7.5]);
  assert.equal(R.routeStats(R.joinRoutes(...parts)).value, 15);
  assert.deepEqual(R.cutRoute(route, 1, true).map((p) => R.routeStats(p).value), [4.5, 7.5]);
  assert.equal(R.cutRoute(route, 3).length, 1);
});

test('embargoes', () => {
  assert.deepEqual(R.embargoes(route, { cydonia: 'a', oasca: 'b' }), [{ by: ['Cydonia'], target: 'oasca', loss: 3, leverage: 2 }]);
  assert.deepEqual(R.embargoes(route, { cydonia: 'a', thenn: 'b' }), []); // equal shares
  assert.deepEqual(R.embargoes(route, { cydonia: 'a', oasca: 'b', thenn: 'b' })[0], { by: ['oasca', 'Thenn'], target: 'Cydonia', loss: 6, leverage: 2 });
  assert.deepEqual(R.embargoes(route, { cydonia: 'a' }), []);
});

test('dice use random.org, skip biased values, and fall back when it fails', async () => {
  const { fetch } = globalThis, { warn } = console;
  try {
    // The last value is drawn first. 65535 is past the last multiple of 100, so it must be skipped.
    const batch = [...Array(98).fill(0), 41, 65535].join('\n');
    globalThis.fetch = async () => new Response(batch);
    assert.deepEqual(await rollDie(100), { value: 42, real: true });
    globalThis.fetch = async () => new Response('quota', { status: 503 });
    console.warn = () => {};
    for (let i = 0; i < 98; i++) assert.deepEqual(await rollDie(100), { value: 1, real: true });
    for (let i = 0; i < 200; i++) {
      const { value, real } = await rollDie(6);
      assert.ok(!real && value >= 1 && value <= 6);
    }
  } finally {
    globalThis.fetch = fetch;
    console.warn = warn;
  }
});

test('initiative orders are equally likely', async () => {
  const { fetch } = globalThis, { warn } = console;
  globalThis.fetch = async () => { throw new Error('offline'); };
  console.warn = () => {};
  try {
    const names = ['A', 'B', 'C'], seen = {};
    for (let i = 0; i < 6000; i++) {
      const order = (await shuffle(names)).items.join('');
      seen[order] = (seen[order] ?? 0) + 1;
    }
    assert.deepEqual(names, ['A', 'B', 'C']);
    assert.equal(Object.keys(seen).length, 6);
    // 1000 expected each, standard deviation about 29
    for (const n of Object.values(seen)) assert.ok(Math.abs(n - 1000) < 200, JSON.stringify(seen));
    assert.deepEqual((await shuffle([])).items, []);
  } finally {
    globalThis.fetch = fetch;
    console.warn = warn;
  }
});
