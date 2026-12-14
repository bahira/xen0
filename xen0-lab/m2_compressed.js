/* M2 -- Compressed-domain exact search, with a quantized + compressed directory.
 *
 * The vectors live COMPRESSED (zlib deflate per chunk). The directory holds,
 * per page/chunk block, the box (L,U), the ball (mu,R) -- quantized to int8
 * with per-block scales and then deflated -- so the resident/on-disk metadata
 * is a fraction of the float32 version. A search walks the directory with
 * XPv4's dual bound UB(B)=min(box,ball) and inflates a chunk only when it is
 * actually opened.
 *
 * Soundness of the quantization:
 *   Lq = floor(L/s), Uq = ceil(U/s)  =>  Lq*s <= L  and  Uq*s >= U  (outward box)
 *   muq = round(mu/smu), R' = R + sqrt(D)*smu/2
 *     => for any Q, <Q,muq*smu> + |Q|R' >= <Q,mu> + |Q|R  (ball stays valid)
 * Both bounds are checked against the exact block max: 0 violations required.
 */
'use strict';

var zlib = require('zlib');
var core = require('../xpv4-core.js');

/* ---------------- quantized directory (plane-major int8 + scales) ---------------- */

function packDirectory(index, D) {
  var blocks = index.pages.concat(index.chunks);
  var B = blocks.length, rec = 3 * D + 8;
  var buf = Buffer.alloc(B * rec);
  var Loff = 0, Uoff = B * D, Moff = 2 * B * D, Soff = 3 * B * D;
  for (var b = 0; b < B; b++) {
    var blk = blocks[b], d, s = 0;
    for (d = 0; d < D; d++) s = Math.max(s, Math.abs(blk.L[d]), Math.abs(blk.U[d]), Math.abs(blk.mu[d]));
    s = s > 0 ? s / 127 : 1;
    for (d = 0; d < D; d++) {
      buf.writeInt8(Math.max(-127, Math.min(127, Math.floor(blk.L[d] / s))), Loff + b * D + d);
      buf.writeInt8(Math.max(-127, Math.min(127, Math.ceil(blk.U[d] / s))), Uoff + b * D + d);
      buf.writeInt8(Math.max(-127, Math.min(127, Math.round(blk.mu[d] / s))), Moff + b * D + d);
    }
    buf.writeFloatLE(s, Soff + b * 8);
    buf.writeFloatLE(blk.R + Math.sqrt(D) * s / 2, Soff + b * 8 + 4);
  }
  var compressed = zlib.deflateSync(buf);
  return { raw: buf, compressed: compressed, B: B, D: D, pages: index.pages.length, rec: rec };
}

function ubPacked(dir, b, Q, D, qn) {
  var buf = dir.raw, B = dir.B;
  var s = buf.readFloatLE(3 * B * D + b * 8);
  var R = buf.readFloatLE(3 * B * D + b * 8 + 4);
  var box = 0, ball = 0;
  for (var d = 0; d < D; d++) {
    var q = Q[d];
    var l = buf.readInt8(b * D + d) * s;
    var u = buf.readInt8(B * D + b * D + d) * s;
    box += q >= 0 ? q * u : q * l;
    ball += q * buf.readInt8(2 * B * D + b * D + d) * s;
  }
  return Math.min(box, ball + qn * R);
}

/* ---------------- compressed vectors ---------------- */

function buildCompressedStore(keys, index, D) {
  var data = new Map(), sizes = [], total = 0, raw = 0;
  for (var c = 0; c < index.chunks.length; c++) {
    var ch = index.chunks[c];
    var f = keys.subarray(ch.start * D, ch.end * D);
    var z = zlib.deflateSync(Buffer.from(f.buffer, f.byteOffset, f.byteLength));
    data.set(c, z); sizes[c] = z.length; total += z.length; raw += f.byteLength;
  }
  return { data: data, sizes: sizes, totalCompressed: total, rawBytes: raw };
}

function decodeChunk(store, c) {
  var raw = zlib.inflateSync(store.data.get(c));
  var out = new Float32Array(raw.length / 4);
  new Uint8Array(out.buffer).set(raw);
  return out;
}

/* ---------------- exact search over the quantized directory ---------------- */

function offer(best, id, s, K) {
  if (best.length === K && s <= best[K - 1].s) return;
  var i = best.length;
  while (i > 0 && best[i - 1].s < s) i--;
  best.splice(i, 0, { id: id, s: s });
  if (best.length > K) best.pop();
}

function exactTopKOverCompressed(store, dir, index, Q, K, D, DP, DC) {
  DP = DP || 0; DC = DC || 0;
  var qn = core.norm(Q, D), P = dir.pages, p, c, t;
  var ubs = new Float64Array(P);
  for (p = 0; p < P; p++) ubs[p] = ubPacked(dir, p, Q, D, qn);
  var order = [];
  for (p = 0; p < P; p++) order.push(p);
  order.sort(function (a, b) { return ubs[b] - ubs[a]; });

  var best = [], pagesOpened = 0, chunksOpened = 0;
  var bytesRead = dir.compressed.length; /* the directory is read once */
  for (var oi = 0; oi < P; oi++) {
    p = order[oi];
    if (best.length === K && ubs[p] < best[K - 1].s - DP) continue;
    pagesOpened++;
    var pg = index.pages[p];
    for (c = pg.chunkStart; c < pg.chunkEnd; c++) {
      var bidx = P + c;
      if (best.length === K && ubPacked(dir, bidx, Q, D, qn) < best[K - 1].s - DC) continue;
      chunksOpened++;
      var dec = decodeChunk(store, c);
      bytesRead += store.sizes[c];
      for (t = index.chunks[c].start; t < index.chunks[c].end; t++) {
        offer(best, t, core.dot(dec, (t - index.chunks[c].start) * D, Q, D), K);
      }
    }
  }
  return {
    ids: best.map(function (b) { return b.id; }),
    scores: best.map(function (b) { return b.s; }),
    bytesRead: bytesRead, pagesOpened: pagesOpened, chunksOpened: chunksOpened,
    chunksTotal: index.chunks.length
  };
}

function selfTest(log) {
  log = log || function () {};
  var N = 8192, D = 32;
  var data = core.makeData({ N: N, D: D, seed: 7, sigma: 0.35 });
  var index = core.buildIndex(data.keys, N, D);
  var store = buildCompressedStore(data.keys, index, D);
  var dir = packDirectory(index, D);
  var Q = core.makeQuery(data.keys, N, D, 123, 0.4, true).q;
  var qn = core.norm(Q, D);

  /* bound validity of the quantized directory: no block UB below its true max */
  var viol = 0, blocks = index.pages.concat(index.chunks);
  for (var b = 0; b < blocks.length; b++) {
    var mx = -Infinity;
    for (var t = blocks[b].start; t < blocks[b].end; t++) mx = Math.max(mx, core.dot(data.keys, t * D, Q, D));
    if (ubPacked(dir, b, Q, D, qn) < mx - 1e-3) viol++;
  }
  if (viol) throw new Error('M2 quantized directory violates ' + viol + ' block bounds');

  var floatDir = blocks.length * (3 * D + 1) * 4;
  log('[M2] N=' + N + ' D=' + D + ' raw=' + store.rawBytes + ' B  compressed=' +
      store.totalCompressed + ' B  compression ratio=' +
      (store.totalCompressed / store.rawBytes).toFixed(3));
  log('[M2] directory: float32 ' + floatDir + ' B -> int8 ' + dir.raw.length +
      ' B -> deflated ' + dir.compressed.length + ' B (' + (floatDir / dir.compressed.length).toFixed(1) +
      'x smaller) | 0 bound violations');
  var footprint = store.totalCompressed + dir.compressed.length;
  log('[M2] total footprint compressed data + directory = ' + footprint + ' B vs raw ' +
      store.rawBytes + ' B (' + (footprint / store.rawBytes).toFixed(3) + ')');
  if (!(footprint < store.rawBytes)) throw new Error('M2 footprint is not below raw');

  [1, 16].forEach(function (K) {
    var bf = core.bruteTopK(data.keys, N, D, Q, K);
    var ex = exactTopKOverCompressed(store, dir, index, Q, K, D);
    for (var k = 0; k < K; k++) {
      if (ex.ids[k] !== bf.ids[k]) throw new Error('M2 Top-K id mismatch, K=' + K);
      if (Math.abs(ex.scores[k] - bf.scores[k]) > 1e-3) throw new Error('M2 score mismatch, K=' + K);
    }
    if (!(ex.bytesRead < store.totalCompressed)) throw new Error('M2 bytesRead >= compressed total');
    log('[M2] K=' + K + ' exact match | bytesRead=' + ex.bytesRead + ' B / ' +
        store.totalCompressed + ' B  decode ratio=' +
        (ex.bytesRead / store.totalCompressed).toFixed(3) + ' | chunks ' +
        ex.chunksOpened + '/' + ex.chunksTotal + ' opened, pages ' +
        ex.pagesOpened + '/' + index.pages.length);
  });
  log('[M2] PASS');
  return true;
}

module.exports = { selfTest: selfTest };
if (require.main === module) selfTest(console.log);
