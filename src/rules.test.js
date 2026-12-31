import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from './rules.js';
import { rollDie } from './rng.js';
import { ACTIONS } from './actions.js';

test('dice penalties turn into Worst of', () => {
  assert.deepEqual([2, 0, -1, -2].map(R.modeLabel), ['Best of 3', '1 die', 'Worst of 2', 'Worst of 3']);
  assert.equal(R.keep([12, 78], 1), 78);
  assert.equal(R.keep([12, 78], -1), 12);
});

test('chance of meeting a DC matches brute force', () => {
  const brute = (extra, mod, dc) => {
    let hits = 0;
    for (let a = 1; a <= 100; a++) for (let b = 1; b <= 100; b++) if (R.keep([a, b], extra) + mod >= dc) hits++;
    return hits / 10000;
  };
  assert.ok(Math.abs(R.chance(100, 1, 15, 60) - brute(1, 15, 60)) < 1e-9);
  assert.ok(Math.abs(R.chance(100, -1, -10, 40) - brute(-1, -10, 40)) < 1e-9);
  assert.equal(R.chance(100, 0, 0, 211), 0);
  assert.equal(R.chance(100, 0, 20, 5), 1);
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
    for (const extra of [0, 2, -1]) assert.ok(Math.abs(R.rowChances(rows, extra, 15).reduce((a, b) => a + b) - 1) < 1e-9);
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
  const chances = R.rowChances(rows, 0, 0).map((c) => Math.round(c * 100));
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
