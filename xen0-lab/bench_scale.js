/* Scale bench: the atlas search core at N = 2^20, D = 64.
 * Reports wall time and peak heap for build, exact search, brute force and the
 * pruning ratio. Not part of test_all (it is a measurement, not an assertion).
 */
'use strict';

const C = require('../xpv4-core.js');

const N = 1 << 20, D = 64;
function mem() { const m = process.memoryUsage(); return (m.heapUsed / 1e6).toFixed(0) + ' MB heap, ' + (m.rss / 1e6).toFixed(0) + ' MB rss'; }
function time(label, fn) {
  const t0 = process.hrtime.bigint();
  const r = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log('[' + label + '] ' + ms.toFixed(1) + ' ms');
  return { r, ms };
}

const data = time('data   N=2^20 D=64', () => C.makeData({ N, D, seed: 21, sigma: 0.35 })).r;
const Q = C.makeQuery(data.keys, N, D, 5, 0.4, true).q;
const built = time('index   pages=4096 chunks=65536', () => C.buildIndex(data.keys, N, D));
const ex = time('xpv4  exact Top-1', () => C.exactTopK(data.keys, N, D, Q, 1, built.r, 0, 0));
const bf = time('brute force Top-1', () => C.bruteTopK(data.keys, N, D, Q, 1));

if (ex.r.ids[0] !== bf.r.ids[0]) throw new Error('scale bench: XPv4 and brute force disagree');
const opened = ex.r.stats.chunksOpened / ex.r.stats.chunksTotal;
console.log('[result] same argmax (' + ex.r.ids[0] + ') | chunks opened ' + ex.r.stats.chunksOpened + '/' +
  ex.r.stats.chunksTotal + ' (' + (100 * opened).toFixed(3) + '%) | speedup ' +
  (bf.ms / ex.r.ms).toFixed(1) + 'x | ' + mem());

/* Proposition 5': 0 <= UB - h_B <= 2 ||Q|| R for every block */
const t0 = process.hrtime.bigint(), qn = C.norm(Q, D);
let sum = 0, mxRatio = 0, n = 0;
for (const ch of built.r.chunks) {
  let h = -Infinity;
  for (let t = ch.start; t < ch.end; t++) h = Math.max(h, C.dot(data.keys, t * D, Q, D));
  const ub = C.blockUB(Q, ch, D, qn), cap = 2 * qn * ch.R;
  if (cap > 1e-9) { const ratio = (ub - h) / cap; sum += ratio; mxRatio = Math.max(mxRatio, ratio); n++; }
}
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
if (mxRatio > 1 + 1e-6) throw new Error('Proposition 5-prime violated');
console.log('[slack ] UB - h_B over ' + n + ' chunks: mean ' + (sum / n).toFixed(3) + ' | max ' +
  mxRatio.toFixed(3) + ' of 2||Q||R (cap 1, holds: ' + (mxRatio <= 1 + 1e-6) + ') | ' + ms.toFixed(0) + ' ms');
