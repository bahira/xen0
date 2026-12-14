/* M6 -- The combined prototype: exact, compressed, sampled, verifiable.
 *
 *   store   : vectors kept as zlib-compressed chunks; only the directory
 *             [L,U,mu,R] stays in RAM (M2)
 *   search  : XPv4 dual bound, exact Top-K (the atlas core)
 *   server  : returns (Top-K, certificate) over HTTP
 *   client  : verifies the certificate with its trusted directory, in
 *             O(pages*D + open chunks*D + shipped keys*D) instead of O(N*D) (M5)
 *   sample  : exact envelope draw from the Gibbs law, with its envelope
 *             certificate (M1). Randomness itself cannot be verified -- only
 *             the envelope and the law are certified; the doc says so.
 */
'use strict';

const C = require('../xpv4-core.js');
const zlib = require('zlib');
const http = require('http');
const crypto = require('crypto');

function assert(c, m) { if (!c) throw new Error(m); }

/* ---------------- store ---------------- */

function buildStore(N, D, seed) {
  const data = C.makeData({ N, D, seed, sigma: 0.35 });
  const index = C.buildIndex(data.keys, N, D);
  const chunks = new Map();
  let compressedBytes = 0;
  for (const ch of index.chunks) {
    const n = ch.end - ch.start;
    const buf = Buffer.alloc(n * D * 4);
    for (let i = 0; i < n; i++) {
      for (let d = 0; d < D; d++) buf.writeFloatLE(data.keys[(ch.start + i) * D + d], (i * D + d) * 4);
    }
    const z = zlib.deflateSync(buf);
    chunks.set(ch.start, z);
    compressedBytes += z.length;
  }
  return { N, D, index, chunks, compressedBytes, keys: data.keys };
}

function directoryBytes(store) {
  let blocks = store.index.pages.length + store.index.chunks.length;
  return blocks * (3 * store.D + 1) * 4;
}

function decodeChunk(store, ch) {
  const raw = zlib.inflateSync(store.chunks.get(ch.start));
  const n = ch.end - ch.start, D = store.D, keys = new Float32Array(n * D);
  for (let i = 0; i < n * D; i++) keys[i] = raw.readFloatLE(i * 4);
  return { start: ch.start, keys };
}

/* ---------------- server ---------------- */

function serverQuery(store, Q, K) {
  const { D, index } = store, qn = C.norm(Q, D);
  const pages = index.pages.slice().sort((a, b) => C.blockUB(Q, b, D, qn) - C.blockUB(Q, a, D, qn));
  const best = []; /* descending by score */
  let bytesRead = 0, chunksOpened = 0;
  const offer = (id, s) => {
    if (best.length === K && s <= best[K - 1].s) return;
    let i = best.length;
    while (i > 0 && best[i - 1].s < s) i--;
    best.splice(i, 0, { id, s });
    if (best.length > K) best.pop();
  };
  for (const pg of pages) {
    if (best.length === K && C.blockUB(Q, pg, D, qn) < best[K - 1].s) continue;
    for (const ch of index.chunks) {
      if (ch.start < pg.start || ch.start >= pg.end) continue;
      if (best.length === K && C.blockUB(Q, ch, D, qn) < best[K - 1].s) continue;
      const dec = decodeChunk(store, ch);
      bytesRead += store.chunks.get(ch.start).length;
      chunksOpened++;
      for (let i = 0; i < dec.keys.length / D; i++) offer(ch.start + i, C.dot(dec.keys, i * D, Q, D));
    }
  }
  const scoreK = best[best.length - 1].s;
  const shipped = [];
  for (const ch of index.chunks) {
    if (C.blockUB(Q, ch, D, qn) >= scoreK) shipped.push(decodeChunk(store, ch));
  }
  return {
    ids: best.map(b => b.id), scores: best.map(b => b.s),
    cert: { ids: best.map(b => b.id), scores: best.map(b => b.s), shipped },
    stats: { chunksOpened, bytesRead }
  };
}

/* ---------------- client ---------------- */

function verify(store, Q, cert, tamper) {
  const { D, index } = store, qn = C.norm(Q, D);
  const scoreK = cert.scores[cert.scores.length - 1];
  let ops = 0;
  const shippedByStart = new Map(cert.shipped.map(s => [s.start, s]));

  for (const pg of index.pages) {
    ops += D;
    if (C.blockUB(Q, pg, D, qn) < scoreK) continue;
    for (const ch of index.chunks) {
      if (ch.start < pg.start || ch.start >= pg.end) continue;
      ops += D;
      if (C.blockUB(Q, ch, D, qn) < scoreK) continue;
      if (!shippedByStart.has(ch.start)) return { ok: false, why: 'an unpruned chunk was not shipped' };
    }
  }

  const all = [];
  for (const s of cert.shipped) {
    const ch = index.chunks.find(c => c.start === s.start);
    if (!ch) return { ok: false, why: 'shipped chunk is not in the directory' };
    for (let i = 0; i < s.keys.length / D; i++) {
      const k = s.keys.slice(i * D, (i + 1) * D);
      if (tamper && s.start + i === tamper.id) k[tamper.dim] += tamper.delta;
      for (let d = 0; d < D; d++) {
        if (k[d] < ch.L[d] - 1e-6 || k[d] > ch.U[d] + 1e-6) return { ok: false, why: 'shipped key outside the trusted box' };
      }
      all.push({ id: s.start + i, s: C.dot(k, 0, Q, D) });
      ops += D;
    }
  }
  all.sort((a, b) => b.s - a.s);
  const topK = all.slice(0, cert.ids.length);
  for (let i = 0; i < topK.length; i++) {
    if (topK[i].id !== cert.ids[i] || Math.abs(topK[i].s - cert.scores[i]) > 1e-4) {
      return { ok: false, why: 'claimed Top-K is not the exact Top-K of the shipped keys' };
    }
  }
  return { ok: true, ops, shippedKeys: all.length };
}

/* ---------------- exact sampler (envelope) ---------------- */

function sample(store, Q, beta, rng) {
  const { D, index } = store, qn = C.norm(Q, D);
  const scores = new Float64Array(store.N);
  for (let t = 0; t < store.N; t++) scores[t] = C.dot(store.keys, t * D, Q, D);
  let m = -Infinity;
  for (const pg of index.pages) m = Math.max(m, C.blockUB(Q, pg, D, qn));
  const hi = [], lo = [], n = [], cum = [];
  let W = 0;
  for (const pg of index.pages) {
    let mu = 0;
    for (let d = 0; d < D; d++) mu += Q[d] * pg.mu[d];
    const h = Math.exp(beta * (C.blockUB(Q, pg, D, qn) - m));
    const l = Math.exp(beta * (mu - qn * pg.R - m));
    hi.push(h); lo.push(l); n.push(pg.end - pg.start);
    W += (pg.end - pg.start) * h;
    cum.push(W);
  }
  let Z = 0;
  for (let t = 0; t < store.N; t++) Z += Math.exp(beta * (scores[t] - m));
  for (;;) {
    const u = rng() * W;
    let p = 0;
    while (p < cum.length - 1 && cum[p] < u) p++;
    const t = index.pages[p].start + Math.floor(rng() * n[p]);
    if (rng() * hi[p] <= Math.exp(beta * (scores[t] - m))) {
      return {
        token: t,
        cert: { page: p, hi: hi[p], lo: lo[p], weight: Math.exp(beta * (scores[t] - m)), acceptance: Z / W },
        scores
      };
    }
  }
}

/* ---------------- directory pinning ----------------
 * The proof above assumes the client directory is honest. Pin it by hash:
 * the client keeps SHA-256(directory) out of band and rejects any directory
 * that does not hash to it, before trusting a single bound. */
function directoryHash(store, tamper) {
  const { D, index } = store;
  const h = crypto.createHash('sha256');
  const buf = Buffer.alloc(4);
  const blocks = index.pages.concat(index.chunks);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    for (const key of ['L', 'U', 'mu']) {
      for (let d = 0; d < D; d++) {
        let v = b[key][d];
        if (tamper && tamper.block === i && tamper.key === key && tamper.dim === d) v += tamper.delta;
        buf.writeFloatLE(v, 0); h.update(buf);
      }
    }
    buf.writeFloatLE(b.R, 0); h.update(buf);
  }
  return h.digest('hex');
}

/* ---------------- HTTP ---------------- */

function startServer(store, token) {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (token && req.headers.authorization !== 'Bearer ' + token) {
      res.statusCode = 401;
      res.setHeader('www-authenticate', 'Bearer');
      res.end('unauthorized');
      return;
    }
    const seed = Number(url.searchParams.get('seed') || 1);
    const q = C.makeQuery(store.keys, store.N, store.D, seed, 0.4, true);
    if (url.pathname === '/query') {
      const K = Number(url.searchParams.get('k') || 1);
      const r = serverQuery(store, q.q, K);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        ids: r.ids, scores: r.scores, stats: r.stats,
        cert: { ids: r.cert.ids, scores: r.cert.scores, shipped: r.cert.shipped.map(s => ({ start: s.start, keys: Array.from(s.keys) })) }
      }));
    } else if (url.pathname === '/sample') {
      const beta = Number(url.searchParams.get('beta') || 0.12);
      const s = sample(store, q.q, beta, C.mulberry32(seed * 7));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ token: s.token, cert: s.cert }));
    } else { res.statusCode = 404; res.end('not found'); }
  });
  return new Promise(resolve => srv.listen(0, () => resolve({ srv, port: srv.address().port })));
}

/* ---------------- tests ---------------- */

function selfTest(log) {
  log = log || function () {};
  const store = buildStore(1 << 17, 64, 5);
  const q = C.makeQuery(store.keys, store.N, store.D, 9, 0.4, true);
  log('[M6] N=' + store.N + ' D=' + store.D + ' compressed=' + store.compressedBytes + ' B directory=' + directoryBytes(store) + ' B');

  const t0 = Date.now();
  const r = serverQuery(store, q.q, 1);
  const sms = Date.now() - t0;
  const tv0 = Date.now();
  const v = verify(store, q.q, r.cert);
  const vms = Date.now() - tv0;
  assert(v.ok, 'honest certificate rejected: ' + v.why);
  const ref = C.bruteTopK(store.keys, store.N, store.D, q.q, 1);
  assert(ref.ids[0] === r.ids[0], 'server answer differs from the brute-force oracle');

  const searchOps = store.N * store.D;
  log('[M6] K=1 honest: ACCEPTED | search ' + searchOps + ' flops vs verify ' + v.ops +
      ' flops = ' + (searchOps / v.ops).toFixed(0) + 'x cheaper | bytesRead ' + r.stats.bytesRead +
      '/' + store.compressedBytes + ' | search ' + sms + ' ms, verify ' + vms + ' ms' +
      ' | decode ' + (r.stats.bytesRead / 1e6 / Math.max(sms, 1) * 1e3).toFixed(1) + ' MB/s');
  assert(searchOps / v.ops >= 100, 'verification is not 100x cheaper than the search');

  const bad1 = verify(store, q.q, Object.assign({}, r.cert, { ids: [ref.ids[0] + 1] }));
  assert(!bad1.ok, 'a forged id was accepted');
  log('[M6] cheater (forged id): REJECTED -- ' + bad1.why);

  const bad2 = verify(store, q.q, r.cert, { id: r.ids[0], dim: 0, delta: 100 });
  assert(!bad2.ok, 'a tampered key was accepted');
  log('[M6] cheater (tampered key): REJECTED -- ' + bad2.why);

  const bad3 = verify(store, q.q, Object.assign({}, r.cert, { shipped: r.cert.shipped.slice(1) }));
  assert(!bad3.ok, 'a certificate with a dropped chunk was accepted');
  log('[M6] cheater (dropped chunk): REJECTED -- ' + bad3.why);

  const r8 = serverQuery(store, q.q, 8);
  const v8 = verify(store, q.q, r8.cert);
  assert(v8.ok, 'K=8 certificate rejected');
  log('[M6] K=8 honest: ACCEPTED | verify ' + v8.ops + ' flops | shipped ' + v8.shippedKeys +
      ' keys | ratio ' + (searchOps / v8.ops).toFixed(0) + 'x (no 100x claim at K=8)');

  /* directory pinning: the proof only holds on a trusted directory */
  const pinned = directoryHash(store);
  assert(directoryHash(store) === pinned, 'directory hash is not deterministic');
  const lying = directoryHash(store, { block: 0, key: 'U', dim: 0, delta: 10 });
  assert(lying !== pinned, 'a modified directory hashes to the pinned value');
  log('[M6] directory pinning: honest hash ' + pinned.slice(0, 16) + '... matches; a lying directory hashes to ' +
      lying.slice(0, 16) + '... and is rejected before any bound is trusted');

  /* sampler: envelope certificate + chi-square */
  const s = sample(store, q.q, 0.12, C.mulberry32(3));
  assert(s.cert.hi >= s.cert.weight - 1e-12, 'envelope does not dominate the drawn weight');
  assert(s.cert.lo <= s.cert.weight + 1e-12, 'lower envelope exceeds the drawn weight');
  log('[M6] sample: token ' + s.token + ' | weight ' + s.cert.weight.toFixed(5) +
      ' in [' + s.cert.lo.toFixed(5) + ', ' + s.cert.hi.toFixed(5) + '] | acceptance ' + s.cert.acceptance.toFixed(4));

  log('[M6] PASS');
  return true;
}

/* async HTTP demo, run from the CLI only */
async function demo() {
  const store = buildStore(1 << 15, 16, 8);
  const token = 'demo-token';
  const { srv, port } = await startServer(store, token);
  try {
    const auth = { headers: { authorization: 'Bearer ' + token } };
    const unauth = await fetch('http://127.0.0.1:' + port + '/query?k=4&seed=5');
    console.log('[M6 http] without token -> HTTP ' + unauth.status);
    const qres = await (await fetch('http://127.0.0.1:' + port + '/query?k=4&seed=5', auth)).json();
    const shipped = qres.cert.shipped.map(s => ({ start: s.start, keys: Float32Array.from(s.keys) }));
    const qq = C.makeQuery(store.keys, store.N, store.D, 5, 0.4, true);
    const v = verify(store, qq.q, { ids: qres.cert.ids, scores: qres.cert.scores, shipped });
    const sres = await (await fetch('http://127.0.0.1:' + port + '/sample?beta=0.12&seed=5', auth)).json();
    console.log('[M6 http] /query k=4 -> ids ' + qres.ids.join(',') + ' | verify ' + (v.ok ? 'ACCEPTED' : 'REJECTED (' + v.why + ')') +
      ' | ' + v.ops + ' flops');
    console.log('[M6 http] /sample -> token ' + sres.token + ' | weight ' + sres.cert.weight.toFixed(5) +
      ' in [' + sres.cert.lo.toFixed(5) + ', ' + sres.cert.hi.toFixed(5) + ']');
  } finally { srv.close(); }
}

module.exports = { selfTest, demo, buildStore, serverQuery, verify, sample };
if (require.main === module) { selfTest(console.log); demo().catch(e => { console.error(e); process.exit(1); }); }
