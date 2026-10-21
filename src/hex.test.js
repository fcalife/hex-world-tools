import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neighbors, visibleHexes } from './hex.js';

// A single row is a straight line: each hex's only in-bounds neighbours are left and right.
const line = (row, range, sea) => visibleHexes([row], [[0, 0]], range, sea);

test('land costs 1 per hex', () => {
  const v = line('ppppp', 2, 'none');
  assert.equal(v.get('2,0'), 2);
  assert.equal(v.has('3,0'), false);
});

test('no seafaring crosses one water hex but not two', () => {
  assert.equal(line('pwp', 5, 'none').get('2,0'), 2);
  const v = line('pwwp', 5, 'none');
  assert.equal(v.get('1,0'), 1);
  assert.equal(v.has('2,0'), false);
  assert.equal(v.has('3,0'), false);
});

test('basic seafaring: water costs the same as land', () => {
  assert.equal(line('pwwp', 3, 'basic').get('3,0'), 3);
});

test('advanced seafaring: water costs half', () => {
  assert.equal(line('pwwwwp', 3, 'advanced').get('5,0'), 3);
  assert.equal(line('pwp', 1.5, 'advanced').get('2,0'), 1.5);
});

test('odd-q neighbours', () => {
  assert.deepEqual(neighbors(2, 2).map(String).sort(), ['1,1', '1,2', '2,1', '2,3', '3,1', '3,2']);
  assert.deepEqual(neighbors(3, 2).map(String).sort(), ['2,2', '2,3', '3,1', '3,3', '4,2', '4,3']);
});
