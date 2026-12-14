/* M1 -- Exact categorical sampling over 2^20 weights (Op 2, completed).
 *
 * The repos compute argmax, logZ and posterior means of the Gibbs law
 *   p_t = exp(beta * s_t) / Z,  s_t = <Q, K_t>.
 * They never DRAW from it. Here: an envelope rejection sampler driven by the
 * same dual bound, exact under an ideal uniform RNG, without materialising the
 * 2^20 weights.
 *
 * Per page p (n_p keys):  hi_p = exp(beta (UB_p - m))  >= max weight in p
 *                         lo_p = exp(beta (LB_p - m))  <= min weight in p
 * with UB_p the XPv4 dual bound and LB_p = <Q,mu> - ||Q|| R (valid for every
 * key of the page). Sample a page with prob n_p hi_p / W (W = sum n_p hi_p),
 * a key uniformly inside it, and accept with prob weight / hi_p. The law of
 * the accepted key is exactly p_t; the acceptance rate is Z / W.
 */
'use strict';

const C = require('../xpv4-core.js');

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function softmaxMass(scores, beta, m) {
  let Z = 0;
  for (const s of scores) Z += Math.exp(beta * (s - m));
  return Z;
}

function selfTest(log) {
  log = log || function () {};
  const N = 4096, D = 16, seed = 11, betaScale = 0.35;
  const data = C.makeData({ N, D, seed, sigma: 0.5 });
  const { keys } = data;
  const q = C.makeQuery(keys, N, D, seed * 7, 0.4, true);
  const Q = q.q, qn = C.norm(Q, D);
  const index = C.buildIndex(keys, N, D);

  const scores = new Float64Array(N);
  for (let t = 0; t < N; t++) scores[t] = C.dot(keys, t * D, Q, D);
  let mean = 0; for (const s of scores) mean += s; mean /= N;
  let varr = 0; for (const s of scores) varr += (s - mean) ** 2; varr /= N;
  const beta = betaScale / Math.sqrt(varr);

  /* upper bound on every score (and hence on the global max) */
  let m = -Infinity;
  const pageUB = [], pageLB = [], pageHi = [], pageLo = [], pageN = [];
  for (const pg of index.pages) {
    const ub = C.blockUB(Q, pg, D, qn);
    let mu = 0, lb;
    for (let d = 0; d < D; d++) mu += Q[d] * pg.mu[d];
    lb = mu - qn * pg.R;
    m = Math.max(m, ub);
    pageUB.push(ub); pageLB.push(lb); pageN.push(pg.end - pg.start);
  }
  for (let p = 0; p < pageUB.length; p++) {
    pageHi.push(Math.exp(beta * (pageUB[p] - m)));
    pageLo.push(Math.exp(beta * (pageLB[p] - m)));
  }

  /* the envelope must really enclose every weight */
  for (const pg of index.pages) {
    const p = index.pages.indexOf(pg);
    for (let t = pg.start; t < pg.end; t++) {
      const w = Math.exp(beta * (scores[t] - m));
      assert(w <= pageHi[p] + 1e-12, 'hi_p does not dominate a weight');
      assert(w >= pageLo[p] - 1e-12 || w === 0, 'lo_p exceeds a weight');
    }
  }
  log('[M1] envelope verified: hi_p >= max weight and lo_p <= min weight on all ' + pageUB.length + ' pages');

  const Z = softmaxMass(scores, beta, m);
  let W = 0;
  for (let p = 0; p < pageHi.length; p++) W += pageN[p] * pageHi[p];
  log('[M1] N=' + N + ' D=' + D + ' beta=' + beta.toFixed(4) +
      ' | acceptance rate Z/W = ' + (Z / W).toFixed(4) +
      ' | keys scanned per accepted draw: ' + (W / Z).toFixed(1) + ' vs ' + N + ' brute');
  /* the envelope is exact but its efficiency decays like exp(beta * slack of
     the dual bound): refuse to run a test that would take forever. */
  assert(W / Z < 500, 'acceptance too low for a bounded test (raise slack: lower beta)');

  /* draw */
  const S = 60000;
  let rng = C.mulberry32(777);
  const counts = new Float64Array(N);
  const cum = new Float64Array(pageHi.length);
  for (let p = 0; p < pageHi.length; p++) cum[p] = (p ? cum[p - 1] : 0) + pageN[p] * pageHi[p];
  for (let k = 0; k < S; k++) {
    for (;;) {
      const u = rng() * W;
      let p = 0;
      while (p < cum.length - 1 && cum[p] < u) p++;
      const t = index.pages[p].start + Math.floor(rng() * pageN[p]);
      if (rng() * pageHi[p] <= Math.exp(beta * (scores[t] - m))) { counts[t]++; break; }
    }
  }

  /* chi-square against the exact law, bins with expected >= 5 */
  const order = Array.from({ length: N }, (_, t) => t).sort((a, b) => scores[b] - scores[a]);
  const bins = []; let cur = [], curE = 0;
  for (const t of order) {
    const E = S * Math.exp(beta * (scores[t] - m)) / Z;
    cur.push(t); curE += E;
    if (curE >= 5) { bins.push({ tokens: cur, E: curE }); cur = []; curE = 0; }
  }
  if (cur.length) { if (bins.length) { bins[bins.length - 1].tokens.push(...cur); bins[bins.length - 1].E += curE; } else bins.push({ tokens: cur, E: curE }); }
  let chi = 0, tv = 0;
  for (const b of bins) {
    let O = 0; for (const t of b.tokens) O += counts[t];
    chi += (O - b.E) ** 2 / b.E;
  }
  for (let t = 0; t < N; t++) tv += Math.abs(counts[t] / S - Math.exp(beta * (scores[t] - m)) / Z);
  tv /= 2;
  const df = bins.length - 1, z = 2.326; /* 99th percentile */
  const crit = df * Math.pow(1 - 2 / (9 * df) + z * Math.sqrt(2 / (9 * df)), 3);
  const tvNoise = Math.sqrt(N / (2 * Math.PI * S));
  log('[M1] chi-square = ' + chi.toFixed(2) + ' (df=' + df + ', critical 99% ~ ' + crit.toFixed(2) +
      ') | total variation = ' + tv.toFixed(4) + ' (sampling noise ~ ' + tvNoise.toFixed(4) + ') over ' + S + ' draws');
  assert(chi < crit, 'chi-square rejects the sampler at 1%');
  assert(tv < 3 * tvNoise, 'total variation well above the sampling noise');

  /* support certificate: the exact top-k mass is reproduced within 4 sigma.
     (At this beta the law is nearly flat, so comparing mode SETS would only
     measure Poisson noise; a cumulative mass check is meaningful at any beta.) */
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
