// Hex grid math for flat-topped hexes in "odd-q" offset layout:
// odd columns sit half a row lower. Hexes are addressed by (col, row).

export const key = (c, r) => c + ',' + r;

const DIRS = [
  [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]], // even columns
  [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]],   // odd columns
];

export const neighbors = (c, r) => DIRS[c & 1].map(([dc, dr]) => [c + dc, r + dr]);

// Hexes within `range` of any source hex, as Map(key -> cost).
// Land costs 1. Water depends on seafaring:
//   none:     costs 1, but never two water hexes in a row (land-water-land passes, land-water-water does not)
//   basic:    costs 1
//   advanced: costs 0.5
// `terrain` is an array of row strings, one char per hex; 'w' is water.
export function visibleHexes(terrain, sources, range, seafaring) {
  const rows = terrain.length, cols = terrain[0].length;
  const isWater = (c, r) => terrain[r][c] === 'w';
  const waterCost = seafaring === 'advanced' ? 0.5 : 1;
  // Costs are multiples of 0.5, so a bucket queue indexed by cost*2 replaces a heap.
  const best = new Map(), buckets = [sources.slice()];
  for (let i = 0; i < buckets.length; i++) {
    for (const [c, r] of buckets[i] ?? []) {
      const k = key(c, r);
      if (best.has(k)) continue;
      best.set(k, i / 2);
      for (const [nc, nr] of neighbors(c, r)) {
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const water = isWater(nc, nr);
        if (water && seafaring === 'none' && isWater(c, r)) continue;
        const j = i + (water ? waterCost : 1) * 2;
        if (j <= range * 2) (buckets[j] ??= []).push([nc, nr]);
      }
    }
  }
  return best;
}
