/* M1 -- Exact categorical sampling over the Gibbs law p_t ~ exp(beta s_t).
 *
 * Envelope rejection driven by the XPv4 dual bound, exact under an ideal
 * uniform RNG. Improvements over the page-level version:
 *   - the normalizer m is the EXACT max score (the search already returns it),
 *     not a loose upper bound;
 *   - the envelope is per CHUNK (16 keys) instead of per page (256 keys), so
 *     hi_c = exp(beta (UB_c - m)) is much tighter.
 * Per block: hi = exp(beta (UB - m)) >= max weight, lo = exp(beta (LB - m))
 * <= min weight, with LB = <Q,mu> - ||Q|| R. Sample a chunk with probability
 * n_c hi_c / W, a key uniformly in it, accept with probability w / hi_c.
 * Acceptance rate = Z / W.
 */
'use strict';

const C = require('../xpv4-core.js');

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function envelopes(index, Q, beta, m, D, qn, level) {
  const blocks = level === 'chunk' ? index.chunks : index.pages;
  const hi = new Float64Array(blocks.length), lo = new Float64Array(blocks.length);
  const n = new Int32Array(blocks.length);
  let W = 0;
  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    let mu = 0;
    for (let d = 0; d < D; d++) mu += Q[d] * blk.mu[d];
    hi[b] = Math.exp(beta * (C.blockUB(Q, blk, D, qn) - m));
    lo[b] = Math.exp(beta * (mu - qn * blk.R - m));
    n[b] = blk.end - blk.start;
    W += n[b] * hi[b];
  }
  return { blocks, hi, lo, n, W };
}

function selfTest(log) {
  log = log || function () {};
  const N = 4096, D = 16, seed = 11;
  const data = C.makeData({ N, D, seed, sigma: 0.5 });
  const { keys } = data;
  const Q = C.makeQuery(keys, N, D, seed * 7, 0.4, true).q;
  const qn = C.norm(Q, D);
  const index = C.buildIndex(keys, N, D);

  const scores = new Float64Array(N);
  for (let t = 0; t < N; t++) scores[t] = C.dot(keys, t * D, Q, D);
  let varr = 0, mean = 0;
  for (const s of scores) mean += s; mean /= N;
  for (const s of scores) varr += (s - mean) ** 2; varr /= N;
  const m = Math.max.apply(null, Array.from(scores)); /* exact max, known to the search */

  function acceptance(beta, level) {
    const env = envelopes(index, Q, beta, m, D, qn, level);
    let Z = 0;
    for (const s of scores) Z += Math.exp(beta * (s - m));
    return { env, Z, acc: Z / env.W };
  }

  for (const scale of [0.35, 1.0]) {
    const beta = scale / Math.sqrt(varr);
    const pg = acceptance(beta, 'page'), ck = acceptance(beta, 'chunk');
    log('[M1] beta=' + beta.toFixed(4) + ' | acceptance page-level ' + pg.acc.toFixed(4) +
        ' -> chunk-level ' + ck.acc.toFixed(4) + ' | keys scanned per draw ' +
        (1 / ck.acc).toFixed(1) + ' vs ' + N + ' brute force');
    assert(ck.acc >= pg.acc, 'chunk envelope is not better than the page envelope');
    if (scale === 0.35) {
      var mainBeta = beta; var main = ck;
    }
  }

  /* envelope validity, chunk by chunk */
  const beta = mainBeta, env = main.env;
  for (let b = 0; b < env.blocks.length; b++) {
    for (let t = env.blocks[b].start; t < env.blocks[b].end; t++) {
      const w = Math.exp(beta * (scores[t] - m));
      assert(w <= env.hi[b] + 1e-12, 'hi_c does not dominate a weight');
      assert(w >= env.lo[b] - 1e-12 || w === 0, 'lo_c exceeds a weight');
    }
  }
  log('[M1] envelope verified page by page: hi_c >= max weight and lo_c <= min weight on ' +
      env.blocks.length + ' chunks');

  /* draw */
  const S = 60000, rng = C.mulberry32(777), counts = new Float64Array(N);
  let squeezed = 0, expCalls = 0;
  const cum = new Float64Array(env.hi.length);
  for (let b = 0; b < env.hi.length; b++) cum[b] = (b ? cum[b - 1] : 0) + env.n[b] * env.hi[b];
  for (let k = 0; k < S; k++) {
    for (;;) {
      const u = rng() * env.W;
      let b = 0;
      while (b < cum.length - 1 && cum[b] < u) b++;
      const t = env.blocks[b].start + Math.floor(rng() * env.n[b]);
      const u2 = rng();
      if (u2 * env.hi[b] <= env.lo[b]) { counts[t]++; squeezed++; break; } /* squeeze: w >= lo, no exp needed */
      expCalls++;
      if (u2 * env.hi[b] <= Math.exp(beta * (scores[t] - m))) { counts[t]++; break; }
    }
  }
  log('[M1] squeeze: ' + (100 * squeezed / S).toFixed(1) + '% of the draws accepted without evaluating exp (' + expCalls + ' exp calls)');

  /* chi-square against the exact law, bins with expected >= 5 */
  let Z = 0;
  for (const s of scores) Z += Math.exp(beta * (s - m));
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
  const tvNoise = Math.sqrt(N / (2 * Math.PI * S));
  log('[M1] chi-square = ' + chi.toFixed(2) + ' (df=' + df + ', critical 99% ~ ' + crit.toFixed(2) +
      ') | total variation = ' + tv.toFixed(4) + ' (sampling noise ~ ' + tvNoise.toFixed(4) + ') over ' + S + ' draws');
  assert(chi < crit, 'chi-square rejects the sampler at 1%');
  assert(tv < 3 * tvNoise, 'total variation well above the sampling noise');

  /* support certificate: exact top-k mass reproduced within 4 sigma */
  const K = 20;
  const topS = Array.from({ length: N }, (_, t) => t).sort((a, b) => scores[b] - scores[a]).slice(0, K);
  let pMass = 0, oMass = 0;
  for (const t of topS) { pMass += Math.exp(beta * (scores[t] - m)) / Z; oMass += counts[t] / S; }
  const sigma = Math.sqrt(pMass * (1 - pMass) / S);
  log('[M1] top-20 mass certificate: exact ' + pMass.toFixed(5) + ' vs empirical ' + oMass.toFixed(5) +
      ' (4 sigma = ' + (4 * sigma).toFixed(5) + ')');
  assert(Math.abs(pMass - oMass) <= 4 * sigma, 'top-k mass certificate failed');

  log('[M1] PASS');
  return true;
}

module.exports = { selfTest };
if (require.main === module) selfTest(console.log);
