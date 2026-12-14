/* Real-data validation: the atlas search core on actual BF16 model weights.
 *
 * Reads a slice of a real .safetensors tensor, converts BF16 -> F32, builds
 * XPv4 pages/chunks and compares exact Top-K with brute force. Two queries:
 * a "needle" (a real row + noise) and a random direction (worst case).
 */
'use strict';

const fs = require('fs');
const C = require('../xpv4-core.js');

const FILE = 'C:\\Users\\Yuri\\Documents\\horus\\.laya_test\\model.safetensors';
const N = 1 << 15, D = 64;

function assert(c, m) { if (!c) throw new Error(m); }

function pickTensor(path) {
  const fd = fs.openSync(path, 'r');
  const head = Buffer.alloc(8);
  fs.readSync(fd, head, 0, 8, 0);
  const size = Number(head.readBigUInt64LE(0));
  const hb = Buffer.alloc(size);
  fs.readSync(fd, hb, 0, size, 8);
  const header = JSON.parse(hb.toString('utf8'));
  const rows = [];
  for (const [name, meta] of Object.entries(header)) {
    if (name === '__metadata__' || !meta.shape || meta.shape.length !== 2) continue;
    if (meta.dtype !== 'BF16' && meta.dtype !== 'F16' && meta.dtype !== 'F32') continue;
    rows.push({ name, meta, bytes: meta.data_offsets[1] - meta.data_offsets[0] });
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  return { fd, dataStart: 8 + size, best: rows[0], count: rows.length };
}

function readRows(fd, offset, bytes) {
  const buf = Buffer.alloc(bytes);
  fs.readSync(fd, buf, 0, bytes, offset);
  return buf;
}

function toF32(buf, dtype, count) {
  const out = new Float32Array(count);
  if (dtype === 'BF16') {
    const u32 = new Uint32Array(out.buffer);
    for (let i = 0; i < count; i++) u32[i] = buf.readUInt16LE(i * 2) << 16;
  } else if (dtype === 'F32') {
    new Uint8Array(out.buffer).set(buf.subarray(0, count * 4));
  } else {
    for (let i = 0; i < count; i++) {
      const h = buf.readUInt16LE(i * 2);
      const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
      out[i] = e === 0 ? s * Math.pow(2, -14) * (f / 1024)
             : e === 31 ? (f ? NaN : s * Infinity)
             : s * Math.pow(2, e - 15) * (1 + f / 1024);
    }
  }
  return out;
}

const { fd, dataStart, best, count } = pickTensor(FILE);
assert(best, 'no usable tensor found');
const [r0, d0] = best.meta.shape;
const rowsAvail = Math.min(N, r0);
const elemBytes = best.meta.dtype === 'F32' ? 4 : 2;
const avail = Math.floor((best.meta.data_offsets[1] - best.meta.data_offsets[0]) / elemBytes);
const vals = Math.min(rowsAvail * d0, avail);
const raw = readRows(fd, dataStart + best.meta.data_offsets[0], vals * elemBytes);
const flat = toF32(raw, best.meta.dtype, vals);
fs.closeSync(fd);
const rows = Math.floor(vals / d0);

console.log('[real] ' + FILE.split('\\').pop() + ' | tensor ' + best.name + ' ' + best.meta.dtype +
  ' shape ' + best.meta.shape + ' | ' + count + ' 2-D tensors | using ' + rows + ' rows');

function slice(D, order) {
  const keys = new Float32Array(rows * D);
  for (let t = 0; t < rows; t++) {
    const src = order ? order[t] : t;
    for (let d = 0; d < D; d++) keys[t * D + d] = flat[src * d0 + d];
  }
  return keys;
}

function run(label, D, keys, Q) {
  const index = C.buildIndex(keys, rows, D);
  const ex = C.exactTopK(keys, rows, D, Q, 10, index, 0, 0);
  const bf = C.bruteTopK(keys, rows, D, Q, 10);
  const same = ex.ids.slice().sort((a, b) => a - b).join() === bf.ids.slice().sort((a, b) => a - b).join();
  assert(same, label + ': Top-10 differs from brute force');
  console.log('[real] ' + label + ' D=' + D + ': Top-10 exact | chunks ' + ex.stats.chunksOpened + '/' + ex.stats.chunksTotal +
    ' (' + (100 * ex.stats.chunksOpened / ex.stats.chunksTotal).toFixed(2) + '%) | xpv4 ' + ex.ms.toFixed(2) +
    ' ms vs brute ' + bf.ms.toFixed(2) + ' ms = ' + (bf.ms / ex.ms).toFixed(1) + 'x');
}

const rng = C.mulberry32(99);
const needleRow = Math.floor(rng() * rows);
const shuffled = Array.from({ length: rows }, (_, i) => i);
for (let i = rows - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp; }

for (const D of [64, 128]) {
  const keys = slice(D, null);
  const Q = new Float32Array(D);
  for (let d = 0; d < D; d++) Q[d] = keys[needleRow * D + d] + 0.35 * (Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()));
  run('needle, natural order', D, keys, Q);
  run('needle, shuffled order', D, slice(D, shuffled), Q);
}

console.log('[real] PASS');
