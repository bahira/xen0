/* M1 -- Exact categorical sampling over the Gibbs law p_t ~ exp(beta s_t).
 *
 * Hybrid sampler for large beta:
 *   1. the top-k weights are handled EXACTLY (cumulative draw over k tokens);
 *   2. the tail is drawn by envelope rejection over the chunks, with the same
 *      dual bounds, and with top-k tokens rejected.
 * The mixture is exact: p = (Z_top/Z) p_top + (Z_tail/Z) p_tail. The expected
 * number of proposals is 1 + (Z_tail/Z)(W_tail/Z_tail), so the expensive tail
 * path is taken with probability Z_tail/Z, which vanishes as beta grows --
 * exactly where the plain envelope collapses.
 *
 * Envelope facts: hi_c = exp(beta (UB_c - m)) >= max weight of the chunk,
 * lo_c = exp(beta (LB_c - m)) <= min weight, m = exact max (the search returns
 * it), LB = <Q,mu> - ||Q||R. Acceptance of the plain sampler is Z/W.
 */
'use strict';

const C = require('../xpv4-core.js');

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function envelopes(index, Q, beta, m, D, qn) {
  const blocks = index.chunks;
  const hi = new Float64Array(blocks.length), lo = new Float64Array(blocks.length);
  const n = new Int32Array(blocks.length);
  let W = 0;
  const cum = new Float64Array(blocks.length);
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    let mu = 0;
    for (let d = 0; d < D; d++) mu += Q[d] * blk.mu[d];
    hi[b] = Math.exp(beta * (C.blockUB(Q, blk, D, qn) - m));
    lo[b] = Math.exp(beta * (mu - qn * blk.R - m));
    n[b] = blk.end - blk.start;
    W += n[b] * hi[b];
    cum[b] = W;
  }
  return { blocks, hi, lo, n, W, cum };
}

function chiSquare(counts, S, scores, beta, m, Z) {
  const N = scores.length;
  const order = Array.from({ length: N }, (_, t) => t).sort((a, b) => scores[b] - scores[a]);
  const bins = []; let cur = [], curE = 0;
  for (const t of order) {
    cur.push(t); curE += S * Math.exp(beta * (scores[t] - m)) / Z;
    if (curE >= 5) { bins.push({ tokens: cur, E: curE }); cur = []; curE = 0; }
  }
  if (cur.length) { bins[bins.length - 1].tokens.push(...cur); bins[bins.length - 1].E += curE; }
  let chi = 0, tv = 0;
  for (const b of bins) {
    let O = 0; for (const t of b.tokens) O += counts[t];
    chi += (O - b.E) ** 2 / b.E;
  }
  for (let t = 0; t < N; t++) tv += Math.abs(counts[t] / S - Math.exp(beta * (scores[t] - m)) / Z);
  tv /= 2;
  const df = bins.length - 1, z99 = 2.326;
  const crit = df * Math.pow(1 - 2 / (9 * df) + z99 * Math.sqrt(2 / (9 * df)), 3);
  return { chi, df, crit, tv, tvNoise: Math.sqrt(N / (2 * Math.PI * S)) };
}

function hybridDraw(env, beta, m, rng, topSet, topIds, topCum, pTop, scores) {
  if (rng() < pTop) {
    const u = rng() * topCum[topCum.length - 1];
    let lo = 0, hiI = topIds.length - 1;
    while (lo < hiI) { const mid = (lo + hiI) >> 1; if (topCum[mid] < u) lo = mid + 1; else hiI = mid; }
    return { token: topIds[lo], tailTries: 0 };
  }
  const cum = env.cum;
  for (let tries = 1; ; tries++) {
    const u = rng() * env.W;
    let b = 0;
    while (b < cum.length - 1 && cum[b] < u) b++;
    const t = env.blocks[b].start + Math.floor(rng() * env.n[b]);
    if (topSet.has(t)) continue;
    const threshold = rng() * env.hi[b];
    if (threshold <= env.lo[b]) return { token: t, tailTries: tries }; /* squeeze: w >= lo_c */
    if (threshold <= Math.exp(beta * (scores[t] - m))) return { token: t, tailTries: tries };
  }
}

function selfTest(log) {
  log = log || function () {};
  const N = 4096, D = 16, seed = 11, S = 60000;
  const data = C.makeData({ N, D, seed, sigma: 0.5 });
  const { keys } = data;
  const Q = C.makeQuery(keys, N, D, seed * 7, 0.4, true).q;
  const qn = C.norm(Q, D);
  const index = C.buildIndex(keys, N, D);

  const scores = new Float64Array(N);
  for (let t = 0; t < N; t++) scores[t] = C.dot(keys, t * D, Q, D);
  const m = Math.max.apply(null, Array.from(scores));
  let mean = 0, varr = 0;
  for (const s of scores) mean += s; mean /= N;
  for (const s of scores) varr += (s - mean) ** 2; varr /= N;

  const KTOP = 64;
  const order = Array.from({ length: N }, (_, t) => t).sort((a, b) => scores[b] - scores[a]);
  const topIds = order.slice(0, KTOP);
  const topSet = new Set(topIds);

  for (const scale of [0.35, 3.0]) {
    const beta = scale / Math.sqrt(varr);
    const env = envelopes(index, Q, beta, m, D, qn);
    let Z = 0, Ztop = 0;
    for (const s of scores) Z += Math.exp(beta * (s - m));
    const topW = topIds.map(t => Math.exp(beta * (scores[t] - m)));
    for (const w of topW) Ztop += w;
    const topCum = []; let acc = 0;
    for (const w of topW) { acc += w; topCum.push(acc); }
    const pTop = Ztop / Z;

    /* correctness of the envelopes */
    for (let b = 0; b < env.blocks.length; b++) {
      for (let t = env.blocks[b].start; t < env.blocks[b].end; t++) {
        const w = Math.exp(beta * (scores[t] - m));
        assert(w <= env.hi[b] + 1e-12, 'hi_c does not dominate a weight');
        assert(w >= env.lo[b] - 1e-12 || w === 0, 'lo_c exceeds a weight');
      }
    }

    const rng = C.mulberry32(777), counts = new Float64Array(N);
    let tries = 0;
    for (let k = 0; k < S; k++) {
      const r = hybridDraw(env, beta, m, rng, topSet, topIds, topCum, pTop, scores);
      counts[r.token]++; tries += r.tailTries;
    }
    const plainAcc = Z / env.W;
    const expectedTries = 1 + (1 - pTop) * (env.W / (Z - Ztop));
    const test = chiSquare(counts, S, scores, beta, m, Z);
    log('[M1] beta=' + beta.toFixed(4) + ' | plain acceptance ' + plainAcc.toFixed(5) +
        ' | hybrid: P(tail)=' + (1 - pTop).toFixed(4) + ', expected proposals ' + expectedTries.toFixed(3) +
        ' (measured ' + (1 + tries / S).toFixed(3) + ')');
    log('[M1]   chi-square = ' + test.chi.toFixed(2) + ' (df=' + test.df + ', critical 99% ~ ' + test.crit.toFixed(2) +
        ') | TV = ' + test.tv.toFixed(4) + ' (noise ~ ' + test.tvNoise.toFixed(4) + ')');
    assert(test.chi < test.crit, 'chi-square rejects the hybrid sampler at 1%');
    assert(test.tv < 3 * test.tvNoise + 0.01, 'total variation above the sampling noise');
    if (scale === 3.0) assert(expectedTries < 1.5, 'hybrid is not efficient at high beta');
  }

  log('[M1] PASS');
  return true;
}

module.exports = { selfTest };
if (require.main === module) selfTest(console.log);
