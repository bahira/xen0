/* Real XENO codec vs zlib on the same real weights.
 *
 * Needs the XENO CLI built from XENO-2765:
 *   gcc -O3 -mavx2 -mbmi2 -mfma -DUNIFIED4K_LIB -I usecases/part3 cli/xeno.c \
 *       cli/xeno_bf16.c usecases/part3/external/unified4k_selfspec.c \
 *       cli/miniz/miniz.c cli/miniz/miniz_tdef.c cli/miniz/miniz_tinfl.c \
 *       -o <this repo>/build/codec/xeno.exe -lm
 *
 * Reads a real embedding tensor, writes it BF16, and measures:
 *   zlib -9, XENO auto (xeno c), XENO BF16 packer (xeno p),
 * with a bit-exact round trip for every codec that claims one.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const XENO = path.join(__dirname, '..', 'build', 'codec', 'xeno.exe');
const FILE = 'C:\\Users\\Yuri\\Documents\\horus\\.laya_test\\model.safetensors';
const ROWS = 1024;

function assert(c, m) { if (!c) throw new Error(m); }
function run(args) { execFileSync(XENO, args, { stdio: ['ignore', 'pipe', 'pipe'] }); }

if (!fs.existsSync(XENO)) {
  throw new Error('xeno.exe not found at ' + XENO + ' -- build it first (see the header of this file)');
}

/* read ROWS x d0 of the largest 2-D tensor */
const fd = fs.openSync(FILE, 'r');
const head = Buffer.alloc(8);
fs.readSync(fd, head, 0, 8, 0);
const hs = Number(head.readBigUInt64LE(0));
const hb = Buffer.alloc(hs);
fs.readSync(fd, hb, 0, hs, 8);
const header = JSON.parse(hb.toString('utf8'));
let best = null;
for (const [name, m] of Object.entries(header)) {
  if (name === '__metadata__' || !m.shape || m.shape.length !== 2 || m.dtype !== 'F32') continue;
  if (!best || m.shape[1] > best.m.shape[1]) best = { name, m };
}
assert(best, 'no F32 2-D tensor');
const d0 = best.m.shape[1];
const f32 = Buffer.alloc(ROWS * d0 * 4);
fs.readSync(fd, f32, 0, f32.length, 8 + hs + best.m.data_offsets[0]);
fs.closeSync(fd);

/* BF16 representation: high 16 bits of every float32 */
const bf16 = Buffer.alloc(ROWS * d0 * 2);
for (let i = 0; i < ROWS * d0; i++) bf16.writeUInt16LE(f32.readUInt32LE(i * 4) >>> 16, i * 2);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xen0-codec-'));
const P = name => path.join(tmp, name);
fs.writeFileSync(P('emb.f32'), f32);
fs.writeFileSync(P('emb.bf16'), bf16);

function ratio(label, n, total) {
  console.log('[codec] ' + label.padEnd(22) + String(total).padStart(10) + ' B  ' +
    (100 * total / n).toFixed(2) + '%');
  return total / n;
}

console.log('[codec] tensor ' + best.name + ' F32 ' + best.m.shape + ' | ' + ROWS + ' rows x ' + d0 + ' = ' +
  (ROWS * d0) + ' values');
const rZ = ratio('zlib -9 (f32)', f32.length, zlib.deflateSync(f32, { level: 9 }).length);
const rZb = ratio('zlib -9 (bf16)', bf16.length, zlib.deflateSync(bf16, { level: 9 }).length);

run(['c', P('emb.f32'), P('emb.f32.xn27')]);
ratio('xeno auto (f32)', f32.length, fs.statSync(P('emb.f32.xn27')).size);
run(['d', P('emb.f32.xn27'), P('emb.f32.out')]);
assert(Buffer.compare(fs.readFileSync(P('emb.f32.out')), f32) === 0, 'xeno f32 round trip is not bit-exact');

run(['c', P('emb.bf16'), P('emb.bf16.xn27')]);
ratio('xeno auto (bf16)', bf16.length, fs.statSync(P('emb.bf16.xn27')).size);

run(['p', P('emb.bf16'), P('emb.packed')]);
const rP = ratio('xeno BF16 packer', bf16.length, fs.statSync(P('emb.packed')).size);
run(['u', P('emb.packed'), P('emb.unpacked')]);
assert(Buffer.compare(fs.readFileSync(P('emb.unpacked')), bf16) === 0, 'xeno BF16 packer round trip is not bit-exact');

console.log('[codec] BF16 packer vs zlib on the same BF16 bytes: ' + (rZb / rP).toFixed(2) + 'x smaller');
console.log('[codec] PASS (round trips bit-exact)');

for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
fs.rmdirSync(tmp);
