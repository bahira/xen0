/* M2 -- Compressed-domain exact search.
 *
 * The vectors live COMPRESSED (zlib deflate per chunk) and only a small
 * directory stays in RAM: per page/chunk block the box (L,U), the ball
 * (mu,R) and the range (start,end), as floats. A search scores the
 * directory with XPv4's dual bound UB(B)=min(box,ball), opens pages and
 * chunks in UB order, and inflates a chunk only when it is actually
 * opened. We count bytes read = directory bytes + compressed bytes of
 * every decoded chunk, not just the number of chunks.
 *
 * The result must be bit-for-bit the brute-force Top-K: pruning only
 * ever skips blocks whose UB cannot beat the K-th best score.
 */
'use strict';

var zlib = require('zlib');
var core = require('../xpv4-core.js');

/* Directory entry = L,U,mu (3*D floats) + R (1 float) per block. */
function directoryBytes(index, D) {
  return (index.pages.length + index.chunks.length) * (3 * D + 1) * 4;
}

function buildCompressedStore(keys, index, D) {
  var data = new Map(), sizes = [], total = 0, raw = 0;
  for (var c = 0; c < index.chunks.length; c++) {
    var ch = index.chunks[c];
    var f = keys.subarray(ch.start * D, ch.end * D);
    var buf = Buffer.from(f.buffer, f.byteOffset, f.byteLength);
    var z = zlib.deflateSync(buf);
    data.set(c, z);
    sizes[c] = z.length;
    total += z.length;
    raw += f.byteLength;
  }
  return {
    data: data, sizes: sizes,
    totalCompressed: total, rawBytes: raw,
    directoryBytes: directoryBytes(index, D)
  };
}

/* Inflate one chunk to an aligned Float32Array. */
function decodeChunk(store, c) {
  var raw = zlib.inflateSync(store.data.get(c));
  var out = new Float32Array(raw.length / 4);
  new Uint8Array(out.buffer).set(raw);
  return out;
}

/* Same insertion order / tie-breaking as xpv4-core's internal offer(). */
function offer(best, id, s, K) {
  var i, tmp;
  if (best.length < K) {
    i = best.length;
    best.push({ id: id, s: s });
    while (i > 0 && best[i - 1].s > s) { best[i] = best[i - 1]; best[i - 1] = { id: id, s: s }; i--; }
  } else if (s > best[0].s) {
    best[0] = { id: id, s: s };
    i = 0;
    while (i + 1 < best.length && best[i].s > best[i + 1].s) {
      tmp = best[i]; best[i] = best[i + 1]; best[i + 1] = tmp; i++;
    }
  }
}

function descending(best) {
  return best.slice().sort(function (a, b) { return b.s - a.s; });
}

function exactTopKOverCompressed(store, index, Q, K, D, DP, DC) {
  DP = DP || 0; DC = DC || 0;
  var qn = core.norm(Q, D), P = index.pages.length, p, c, t;
  var ubs = new Float64Array(P);
  for (p = 0; p < P; p++) ubs[p] = core.blockUB(Q, index.pages[p], D, qn);
  var order = [];
  for (p = 0; p < P; p++) order.push(p);
  order.sort(function (a, b) { return ubs[b] - ubs[a]; });

  var best = [], pagesOpened = 0, chunksOpened = 0, chunksDecoded = 0;
  var bytesRead = store.directoryBytes; // the whole directory is resident
  for (var oi = 0; oi < P; oi++) {
    p = order[oi];
    if (best.length === K && ubs[p] < best[0].s - DP) continue;
    pagesOpened++;
    var pg = index.pages[p];
    for (c = pg.chunkStart; c < pg.chunkEnd; c++) {
      var ch = index.chunks[c];
      if (best.length === K && core.blockUB(Q, ch, D, qn) < best[0].s - DC) continue;
      chunksOpened++;
      var dec = decodeChunk(store, c);
      chunksDecoded++;
      bytesRead += store.sizes[c];
      for (t = ch.start; t < ch.end; t++) offer(best, t, core.dot(dec, (t - ch.start) * D, Q, D), K);
    }
  }
  var sorted = descending(best);
  return {
    ids: sorted.map(function (b) { return b.id; }),
    scores: sorted.map(function (b) { return b.s; }),
    bytesRead: bytesRead, pagesOpened: pagesOpened,
    chunksOpened: chunksOpened, chunksDecoded: chunksDecoded,
    chunksTotal: index.chunks.length
  };
}

function selfTest(log) {
  log = log || function () {};
  var N = 8192, D = 32;
  var data = core.makeData({ N: N, D: D, seed: 7, sigma: 0.35 });
  var index = core.buildIndex(data.keys, N, D);
  var store = buildCompressedStore(data.keys, index, D);
  var Q = core.makeQuery(data.keys, N, D, 123, 0.4, true).q;

  log('[M2] N=' + N + ' D=' + D + ' raw=' + store.rawBytes + ' B  compressed=' +
      store.totalCompressed + ' B  compression ratio=' +
      (store.totalCompressed / store.rawBytes).toFixed(3));
  log('[M2] directory kept in RAM (L,U,mu,R)=' + store.directoryBytes + ' B');

  [1, 16].forEach(function (K) {
    var bf = core.bruteTopK(data.keys, N, D, Q, K);
    var ex = exactTopKOverCompressed(store, index, Q, K, D);
    for (var k = 0; k < K; k++) {
      if (ex.ids[k] !== bf.ids[k]) throw new Error('M2 Top-K id mismatch, K=' + K);
      if (Math.abs(ex.scores[k] - bf.scores[k]) > 1e-3) throw new Error('M2 score mismatch, K=' + K);
    }
    if (!(ex.bytesRead < store.totalCompressed)) throw new Error('M2 bytesRead >= compressed total');
    log('[M2] K=' + K + ' exact match | bytesRead=' + ex.bytesRead + ' B / ' +
        store.totalCompressed + ' B  decode ratio=' +
        (ex.bytesRead / store.totalCompressed).toFixed(3) + ' | chunks ' +
        ex.chunksOpened + '/' + ex.chunksTotal + ' opened (' + ex.chunksDecoded +
        ' decoded), pages ' + ex.pagesOpened + '/' + index.pages.length);
  });
  log('[M2] PASS');
  return true;
}

module.exports = { selfTest: selfTest };
if (require.main === module) selfTest(console.log);
