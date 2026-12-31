// Dice backed by random.org (atmospheric noise), with the browser's crypto generator as a fallback.
// Numbers are fetched in batches of 16-bit values, so rolls are instant and any die size can use them.

const BATCH = 100, LOW = 40, SPAN = 65536;
const URL = `https://www.random.org/integers/?num=${BATCH}&min=0&max=${SPAN - 1}&col=1&base=10&format=plain&rnd=new`;

let pool = [], pending = null, retryAt = 0, notify = () => {};

// Calls fn(true) when random.org numbers are available, fn(false) when it could not be reached.
export const onStatus = (fn) => { notify = fn; };

async function fetchBatch() {
  try {
    const res = await fetch(URL, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    // random.org asks clients that are over quota to wait 10 minutes.
    if (!res.ok) throw Object.assign(new Error(`random.org: HTTP ${res.status}`), { wait: 600_000 });
    const values = (await res.text()).trim().split(/\s+/).map(Number);
    if (values.length !== BATCH || !values.every((v) => Number.isInteger(v) && v >= 0 && v < SPAN)) {
      throw new Error('random.org: unexpected response');
    }
    pool = values.concat(pool);
    notify(true);
  } catch (e) {
    console.warn(e);
    retryAt = Date.now() + (e.wait ?? 30_000);
    if (!pool.length) notify(false);
  }
  pending = null;
}

export function refill() {
  if (!pending && pool.length < LOW && Date.now() >= retryAt) pending = fetchBatch();
  return pending;
}

// Rolls one die. `real` is false when the browser generator had to be used.
export async function rollDie(sides) {
  for (;;) {
    refill();
    if (!pool.length) await pending;
    const real = pool.length > 0;
    if (!real) notify(false);
    const v = real ? pool.pop() : crypto.getRandomValues(new Uint16Array(1))[0];
    // Values past the last full multiple of `sides` would favour low numbers, so skip them.
    if (v < SPAN - (SPAN % sides)) return { value: (v % sides) + 1, real };
  }
}

// Puts a list in random order (Fisher-Yates). Every order is equally likely.
export async function shuffle(items) {
  const out = [...items];
  let allReal = true;
  for (let i = out.length - 1; i > 0; i--) {
    const { value, real } = await rollDie(i + 1);
    allReal &&= real;
    [out[i], out[value - 1]] = [out[value - 1], out[i]];
  }
  return { items: out, real: allReal };
}
