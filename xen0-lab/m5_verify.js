/* M5 -- Verifiable inference: the server returns (argmax, certificate) and the
 * client checks it in O(pages*D) instead of redoing the search over 2^20 keys.
 *
 * Trusted client state: the block directory [L,U,mu,R] (one entry per
 * page/chunk) -- not the 2^20 keys.
 *
 * Certificate for a claimed winner t* with score s*: the keys of every chunk
 * whose dual bound is not below s* (a chunk is "open" when UB_chunk >= s*).
 * Verification:
 *   (a) every page with UB_page < s* is proven: all its keys are below s*;
 *   (b) inside an open page, every chunk with UB_chunk < s* is proven too, so
 *       every non-shipped chunk must be one of those;
 *   (c) each shipped key must lie in its chunk's trusted box [L,U], and the
 *       exact max over the shipped keys must equal s* at t*.
 * Given a correct directory this is a sound deterministic proof of argmax.
 */
'use strict';

const C = require('../xpv4-core.js');

function assert(cond, msg) { if (!cond) throw new Error(msg); }

function makeModel(N, D, seed) {
  const data = C.makeData({ N, D, seed, sigma: 0.35 });
  const q = C.makeQuery(data.keys, N, D, seed * 13, 0.4, true);
  const index = C.buildIndex(data.keys, data.N, data.D);
  return { keys: data.keys, N, D, Q: q.q, target: q.target, index, qn: C.norm(q.q, D) };
}

function chunkKeys(model, ch) {
  const out = [];
  for (let t = ch.start; t < ch.end; t++) {
    const k = new Float32Array(model.D);
    for (let d = 0; d < model.D; d++) k[d] = model.keys[t * model.D + d];
    out.push({ id: t, k });
  }
  return out;
}

/* honest server: exact search, then it ships exactly the chunks it could not prune */
function serve(model) {
  const res = C.exactTopK(model.keys, model.N, model.D, model.Q, 1, model.index, 0, 0);
  const winner = res.ids[0], score = res.scores[0];
  const shipped = [];
  for (const ch of model.index.chunks) {
    if (C.blockUB(model.Q, ch, model.D, model.qn) >= score) shipped.push({ start: ch.start, keys: chunkKeys(model, ch) });
  }
  if (!shipped.some(s => winner >= s.start && winner < s.start + s.keys.length)) {
    const ch = model.index.chunks.find(c => winner >= c.start && winner < c.end);
    shipped.push({ start: ch.start, keys: chunkKeys(model, ch) });
  }
  return { winner, score, shipped };
}

function verify(model, cert, tamper) {
  const { Q, D, qn } = model;
  const score = cert.score;
  let ops = 0;

  const shippedByStart = new Map(cert.shipped.map(s => [s.start, s]));

  for (const pg of model.index.pages) {
    ops += D;
    if (C.blockUB(Q, pg, D, qn) < score) continue; /* whole page proven */
    for (const ch of model.index.chunks) {
      if (ch.start < pg.start || ch.start >= pg.end) continue;
      ops += D;
      if (C.blockUB(Q, ch, D, qn) < score) continue; /* chunk proven */
      if (!shippedByStart.has(ch.start)) return { ok: false, why: 'an unpruned chunk was not shipped' };
    }
  }

  let best = -Infinity, bestId = -1;
  for (const s of cert.shipped) {
    const ch = model.index.chunks.find(c => c.start === s.start);
    if (!ch) return { ok: false, why: 'shipped chunk is not in the directory' };
    for (const entry of s.keys) {
      const k = entry.k;
      if (tamper && entry.id === tamper.id) k[tamper.dim] += tamper.delta;
      for (let d = 0; d < D; d++) {
        if (k[d] < ch.L[d] - 1e-6 || k[d] > ch.U[d] + 1e-6) return { ok: false, why: 'shipped key outside the trusted box' };
      }
      const sc = C.dot(k, 0, Q, D); ops += D;
      if (sc > best) { best = sc; bestId = entry.id; }
    }
  }
  if (bestId !== cert.winner) return { ok: false, why: 'claimed winner is not the max of the shipped keys' };
  if (Math.abs(best - score) > 1e-4) return { ok: false, why: 'claimed score differs from the recomputed one' };
  return { ok: true, ops, shippedKeys: cert.shipped.reduce((n, s) => n + s.keys.length, 0) };
}

function selfTest(log) {
  log = log || function () {};
  const N = 1 << 18, D = 64;
  const model = makeModel(N, D, 3);
  log('[M5] N=' + N + ' D=' + D + ' pages=' + model.index.pages.length + ' chunks=' + model.index.chunks.length);

  const cert = serve(model);
  const good = verify(model, cert);
  assert(good.ok, 'honest certificate rejected: ' + good.why);

  const t1 = Date.now();
  const ref = C.exactTopK(model.keys, model.N, model.D, model.Q, 1, model.index, 0, 0);
  const sms = Date.now() - t1;
  assert(ref.ids[0] === cert.winner, 'certificate winner differs from an independent search');

  const searchOps = model.N * D;
  log('[M5] honest: ACCEPTED | shipped ' + good.shippedKeys + ' keys | verify ' + good.ops +
      ' flops vs search ' + searchOps + ' flops = ' + (searchOps / good.ops).toFixed(0) + 'x cheaper | ' +
      sms + ' ms for the search');
  assert(searchOps / good.ops >= 100, 'verification is not 100x cheaper than the search');

  /* cheater 1: claim the runner-up (the true winner's chunk is still shipped) */
  const second = C.exactTopK(model.keys, model.N, model.D, model.Q, 2, model.index, 0, 0).ids[1];
  const bad1 = verify(model, Object.assign({}, cert, { winner: second }));
  assert(!bad1.ok, 'a cheating certificate was accepted');
  log('[M5] cheater (claims runner-up): REJECTED -- ' + bad1.why);

  /* cheater 1b: claim the runner-up and drop the chunks that would expose it */
  const bad1b = verify(model, {
    winner: second,
    score: C.dot(model.keys, second * D, model.Q, D),
    shipped: cert.shipped.filter(s => !(cert.winner >= s.start && cert.winner < s.start + s.keys.length))
  });
  assert(!bad1b.ok, 'a cheating certificate with dropped chunks was accepted');
  log('[M5] cheater (claims runner-up, drops chunks): REJECTED -- ' + bad1b.why);

  /* cheater 2: one key pushed outside its trusted box */
  const bad2 = verify(model, cert, { id: cert.winner, dim: 0, delta: 100 });
  assert(!bad2.ok, 'a tampered key was accepted');
  log('[M5] cheater (tampered key): REJECTED -- ' + bad2.why);

  /* cheater 3: inflated score */
  const bad3 = verify(model, Object.assign({}, cert, { score: cert.score + 50 }));
  assert(!bad3.ok, 'an inflated score was accepted');
  log('[M5] cheater (inflated score): REJECTED -- ' + bad3.why);

  log('[M5] PASS');
  return true;
}

module.exports = { selfTest };
if (require.main === module) selfTest(console.log);
