/* XPv4 exact search core -- pure, no DOM.
 * Dual bound: UB(B) = min( box (Holder), ball (Cauchy-Schwarz) ).
 * Works in browser (global XPv4Core) and in node (module.exports).
 */
(function (global) {
  'use strict';

  var PAGE = 256, CHUNK = 16;

  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gauss(rng) {
    var u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /* Page-clustered data: one prototype per page + gaussian jitter. */
  function makeData(opts) {
    var N = opts.N, D = opts.D, seed = opts.seed || 1, sigma = opts.sigma == null ? 0.35 : opts.sigma;
    var rng = mulberry32(seed);
    var keys = new Float32Array(N * D);
    for (var p = 0; p * PAGE < N; p++) {
      var proto = new Float32Array(D);
      for (var d = 0; d < D; d++) proto[d] = rng() * 2 - 1;
      var end = Math.min(N, (p + 1) * PAGE);
      for (var t = p * PAGE; t < end; t++) {
        var off = t * D;
        for (var e = 0; e < D; e++) keys[off + e] = proto[e] + sigma * gauss(rng);
      }
    }
    return { keys: keys, N: N, D: D };
  }

  /* Query: noisy copy of a planted key (needle) or a random direction. */
  function makeQuery(keys, N, D, seed, noise, needle) {
    var rng = mulberry32(seed);
    var q = new Float32Array(D);
    if (needle) {
      var idx = Math.floor(rng() * N), off = idx * D;
      for (var d = 0; d < D; d++) q[d] = keys[off + d] + noise * gauss(rng);
      return { q: q, target: idx };
    }
    for (var e = 0; e < D; e++) q[e] = rng() * 2 - 1;
    return { q: q, target: -1 };
  }

  function norm(v, D) {
    var s = 0;
    for (var d = 0; d < D; d++) s += v[d] * v[d];
    return Math.sqrt(s);
  }

  function blockStats(keys, start, end, D) {
    var L = new Float32Array(D), U = new Float32Array(D), mu = new Float64Array(D);
    var d, t, off, v;
    for (d = 0; d < D; d++) { L[d] = Infinity; U[d] = -Infinity; }
    for (t = start; t < end; t++) {
      off = t * D;
      for (d = 0; d < D; d++) {
        v = keys[off + d];
        if (v < L[d]) L[d] = v;
        if (v > U[d]) U[d] = v;
        mu[d] += v;
      }
    }
    var n = end - start;
    for (d = 0; d < D; d++) mu[d] /= n;
    var R2 = 0;
    for (t = start; t < end; t++) {
      off = t * D;
      var s = 0;
      for (d = 0; d < D; d++) { var e = keys[off + d] - mu[d]; s += e * e; }
      if (s > R2) R2 = s;
    }
    return { L: L, U: U, mu: Float32Array.from(mu), R: Math.sqrt(R2), start: start, end: end };
  }

  function buildIndex(keys, N, D) {
    var pages = [], chunks = [];
    for (var p = 0; p * PAGE < N; p++) {
      var start = p * PAGE, end = Math.min(N, start + PAGE);
      var page = blockStats(keys, start, end, D);
      page.chunkStart = chunks.length;
      for (var c = start; c < end; c += CHUNK) chunks.push(blockStats(keys, c, Math.min(end, c + CHUNK), D));
      page.chunkEnd = chunks.length;
      pages.push(page);
    }
    return { pages: pages, chunks: chunks, PAGE: PAGE, CHUNK: CHUNK };
  }

  function ubBox(Q, L, U, D) {
    var s = 0;
    for (var d = 0; d < D; d++) { var q = Q[d]; s += q >= 0 ? q * U[d] : q * L[d]; }
    return s;
  }

  function ubBall(Q, mu, R, D, qn) {
    var s = 0;
    for (var d = 0; d < D; d++) s += Q[d] * mu[d];
    return s + qn * R;
  }

  function blockUB(Q, b, D, qn) {
    var box = ubBox(Q, b.L, b.U, D);
    var ball = ubBall(Q, b.mu, b.R, D, qn);
    return box < ball ? box : ball;
  }

  function dot(keys, off, Q, D) {
    var s = 0;
    for (var d = 0; d < D; d++) s += keys[off + d] * Q[d];
    return s;
  }

  /* Sorted-ascending top-K of {id, s}. */
  function offer(best, id, s, K) {
    var i, t;
    if (best.length < K) {
      i = best.length;
      best.push({ id: id, s: s });
      while (i > 0 && best[i - 1].s > s) { best[i] = best[i - 1]; best[i - 1] = { id: id, s: s }; i--; }
    } else if (s > best[0].s) {
      best[0] = { id: id, s: s };
      i = 0;
      while (i + 1 < best.length && best[i].s > best[i + 1].s) {
        t = best[i]; best[i] = best[i + 1]; best[i + 1] = t; i++;
      }
    }
  }

  function descending(best) {
    return best.slice().sort(function (a, b) { return b.s - a.s; });
  }

  function exactTopK(keys, N, D, Q, K, index, DP, DC) {
    DP = DP || 0; DC = DC || 0;
    var t0 = now();
    var qn = norm(Q, D);
    var P = index.pages.length, p, c;
    var ubs = new Float64Array(P);
    for (p = 0; p < P; p++) ubs[p] = blockUB(Q, index.pages[p], D, qn);
    var order = new Array(P);
    for (p = 0; p < P; p++) order[p] = p;
    order.sort(function (a, b) { return ubs[b] - ubs[a]; });

    var best = [], pagesOpened = 0, chunksOpened = 0, dots = 0;
    for (var oi = 0; oi < P; oi++) {
      p = order[oi];
      if (best.length === K && ubs[p] < best[0].s - DP) continue;
      pagesOpened++;
      var pg = index.pages[p];
      for (c = pg.chunkStart; c < pg.chunkEnd; c++) {
        var ch = index.chunks[c];
        if (best.length === K && blockUB(Q, ch, D, qn) < best[0].s - DC) continue;
        chunksOpened++;
        for (var t = ch.start; t < ch.end; t++) { offer(best, t, dot(keys, t * D, Q, D), K); dots++; }
      }
    }
    return {
      ids: descending(best).map(function (b) { return b.id; }),
      scores: descending(best).map(function (b) { return b.s; }),
      ms: now() - t0,
      stats: { pagesOpened: pagesOpened, pagesTotal: P, chunksOpened: chunksOpened, chunksTotal: index.chunks.length, dots: dots }
    };
  }

  function bruteTopK(keys, N, D, Q, K) {
    var t0 = now(), best = [];
    for (var t = 0; t < N; t++) offer(best, t, dot(keys, t * D, Q, D), K);
    return {
      ids: descending(best).map(function (b) { return b.id; }),
      scores: descending(best).map(function (b) { return b.s; }),
      ms: now() - t0
    };
  }

  /* Asserts: exact Top-K == brute force, and no page bound is violated. */
  function selfTest(log) {
    log = log || function () {};
    var configs = [
      { N: 4096, D: 32, K: 7, sigma: 0.4 },
      { N: 8192, D: 64, K: 1, sigma: 0.6 },
      { N: 8192, D: 16, K: 32, sigma: 0.2 }
    ];
    for (var ci = 0; ci < configs.length; ci++) {
      var cfg = configs[ci];
      for (var seed = 1; seed <= 4; seed++) {
        var data = makeData({ N: cfg.N, D: cfg.D, seed: seed, sigma: cfg.sigma });
        var index = buildIndex(data.keys, data.N, data.D);
        var qq = makeQuery(data.keys, data.N, data.D, seed * 17, 0.4, seed % 2 === 0);
        var Q = qq.q, qn = norm(Q, cfg.D);

        for (var p = 0; p < index.pages.length; p++) {
          var ubp = blockUB(Q, index.pages[p], cfg.D, qn), mx = -Infinity;
          for (var t = index.pages[p].start; t < index.pages[p].end; t++) {
            var s = dot(data.keys, t * cfg.D, Q, cfg.D);
            if (s > mx) mx = s;
          }
          if (ubp < mx - 1e-3) throw new Error('page bound violated: UB=' + ubp + ' max=' + mx);
        }
        var ex = exactTopK(data.keys, data.N, cfg.D, Q, cfg.K, index, 0, 0);
        var bf = bruteTopK(data.keys, data.N, cfg.D, Q, cfg.K);
        var A = ex.ids.slice().sort(function (a, b) { return a - b; }).join(',');
        var B = bf.ids.slice().sort(function (a, b) { return a - b; }).join(',');
        if (A !== B) throw new Error('top-K mismatch: ' + A + ' vs ' + B);
        for (var k = 0; k < cfg.K; k++) {
          if (Math.abs(ex.scores[k] - bf.scores[k]) > 1e-3) throw new Error('score mismatch');
        }
      }
      log('[selftest] N=' + cfg.N + ' D=' + cfg.D + ' K=' + cfg.K + ' -> exact match, 0 bound violation');
    }
    log('[selftest] PASS');
    return true;
  }

  var api = {
    PAGE: PAGE, CHUNK: CHUNK,
    makeData: makeData, makeQuery: makeQuery, buildIndex: buildIndex,
    ubBox: ubBox, ubBall: ubBall, blockUB: blockUB, dot: dot, norm: norm,
    exactTopK: exactTopK, bruteTopK: bruteTopK, selfTest: selfTest, mulberry32: mulberry32
  };
  global.XPv4Core = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) selfTest(function (m) { console.log(m); });
})(this);
