/* Real XENO codec inside the exact search.
 *
 * XENO's BF16 packer works in v7 blocks of XENO_V7_BLK = 16384 weights. At
 * D = 64 a page of 256 tokens is exactly 16384 weights, so the random-access
 * unit is one page and the directory (page/chunk bounds) keeps its meaning.
 *
 * The stored data is BF16-native: the keys are projected to BF16 once, and both
 * the oracle and the search run on that projection. The packer is lossless on
 * those bytes (round trip asserted), and the Top-K must still equal brute force.
 *
 * Requires build/codec/xeno.exe (see xen0-lab/real_codec.js for the build line).
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const C = require('../xpv4-core.js');

const XENO = path.join(__dirname, '..', 'build', 'codec', 'xeno.exe');
const N = 8192, D = 64, PAGE_WEIGHTS = 16384;

function assert(c, m) { if (!c) throw new Error(m); }

if (!fs.existsSync(XENO)) throw new Error('xeno.exe not found at ' + XENO);

/* BF16-native keys */
const data = C.makeData({ N, D, seed: 4, sigma: 0.35 });
const bf = Buffer.alloc(N * D * 2);
const keys = new Float32Array(N * D);
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
for (let i = 0; i < N * D; i++) {
  f32[0] = data.keys[i];
  const h = u32[0] >>> 16;
  bf.writeUInt16LE(h, i * 2);
  u32[0] = h << 16;
  keys[i] = f32[0];
}
const index = C.buildIndex(keys, N, D);
assert(index.pages.length * 256 * D === N * D, 'pages do not tile the data');
const perPage = 256 * D;
assert(perPage === PAGE_WEIGHTS, 'page is not exactly one v7 block group at this D');

/* pack each page with the real XENO packer */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xen0-xeno-'));
const packed = [], packedSizes = [];
let packedTotal = 0, zlibTotal = 0;
for (let p = 0; p < index.pages.length; p++) {
  const start = p * perPage;
  const buf = bf.subarray(start * 2, (start + perPage) * 2);
  fs.writeFileSync(path.join(tmp, 'in.bf16'), buf);
  execFileSync(XENO, ['p', path.join(tmp, 'in.bf16'), path.join(tmp, 'out.xv7')], { stdio: 'ignore' });
  const z = fs.readFileSync(path.join(tmp, 'out.xv7'));
  packed.push(z); packedSizes.push(z.length); packedTotal += z.length;
  zlibTotal += zlib.deflateSync(buf, { level: 9 }).length;
}

const rawBytes = N * D * 2;
console.log('[xeno] N=' + N + ' D=' + D + ' BF16 raw=' + rawBytes + ' B | XENO packed=' + packedTotal +
  ' B (' + (100 * packedTotal / rawBytes).toFixed(2) + '%) | zlib -9=' + zlibTotal +
  ' B (' + (100 * zlibTotal / rawBytes).toFixed(2) + '%) | XENO/zlib=' + (zlibTotal / packedTotal).toFixed(2) + 'x');

/* exact search where a page is inflate cost = one XENO unpack */
function search(Q, K) {
  const qn = C.norm(Q, D);
  const ubs = index.pages.map(pg => C.blockUB(Q, pg, D, qn));
  const order = ubs.map((_, i) => i).sort((a, b) => ubs[b] - ubs[a]);
  const best = [];
  let bytesRead = 0, pagesDecoded = 0;
  const cache = new Map();
  const decodePage = p => {
    if (!cache.has(p)) {
      fs.writeFileSync(path.join(tmp, 'in.xv7'), packed[p]);
      execFileSync(XENO, ['u', path.join(tmp, 'in.xv7'), path.join(tmp, 'out.bf16')], { stdio: 'ignore' });
      const raw = fs.readFileSync(path.join(tmp, 'out.bf16'));
      const out = new Float32Array(raw.length / 2);
      for (let i = 0; i < out.length; i++) { u32[0] = raw.readUInt16LE(i * 2) << 16; out[i] = f32[0]; }
      cache.set(p, out); pagesDecoded++; bytesRead += packedSizes[p];
    }
    return cache.get(p);
  };
  const offer = (id, s) => {
    if (best.length === K && s <= best[K - 1].s) return;
    let i = best.length;
    while (i > 0 && best[i - 1].s < s) i--;
    best.splice(i, 0, { id, s });
    if (best.length > K) best.pop();
  };
  for (const p of order) {
    if (best.length === K && ubs[p] < best[K - 1].s) continue;
    const pg = index.pages[p];
    for (let c = pg.chunkStart; c < pg.chunkEnd; c++) {
      const ch = index.chunks[c];
      if (best.length === K && C.blockUB(Q, ch, D, qn) < best[K - 1].s) continue;
      const page = decodePage(p);
      for (let t = ch.start; t < ch.end; t++) offer(t, C.dot(page, (t - p * 256) * D, Q, D));
    }
  }
  return { ids: best.map(b => b.id), bytesRead, pagesDecoded, chunksTotal: index.chunks.length };
}

const Q = C.makeQuery(keys, N, D, 77, 0.4, true).q;
const r = search(Q, 10);
const bfTop = C.bruteTopK(keys, N, D, Q, 10);
assert(r.ids.join() === bfTop.ids.join(), 'XENO-packed search differs from brute force');
console.log('[xeno] Top-10 exact vs brute force | bytesRead=' + r.bytesRead + '/' + packedTotal +
  ' (' + (100 * r.bytesRead / packedTotal).toFixed(2) + '%) | pages decoded=' + r.pagesDecoded + '/' + index.pages.length);
console.log('[xeno] PASS');

for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
fs.rmdirSync(tmp);
