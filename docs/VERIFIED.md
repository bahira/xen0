# Verified evidence (registry)

This file records what was **actually executed** on the development machine, with the
exact commands and real output excerpts, and what was not. Any claim absent from this
registry must be treated as unverified.

## Environment

- Windows 10 Pro, Intel Core i7-7660U (2 cores / 4 threads), 16 GB RAM, Node v24.13.0.
- No compiler, CUDA, browser automation or XENO codec binary is needed for the entries below.
- Timings vary with machine load; exactness and pass/fail verdicts are deterministic.

## Reproduction commands

```
node --version
node xpv4-core.js
node xen0-lab/test_all.js
npm test
```

## 1. `xpv4-core.js`: atlas search core

`node xpv4-core.js`, exit code 0:

```
[selftest] N=4096 D=32 K=7 -> exact match, 0 bound violation
[selftest] N=8192 D=64 K=1 -> exact match, 0 bound violation
[selftest] N=8192 D=16 K=32 -> exact match, 0 bound violation
[selftest] PASS
```

- Three configurations (including `K=1` and `K=32`) return the same Top-K as brute force.
- Limit: this is small-N self-test data generated in the script, not real weights.

## 2. `xen0-lab/test_all.js`: the 7 lab modules

`node xen0-lab/test_all.js`, exit code 0:

```
[selftest] N=4096 D=32 K=7 -> exact match, 0 bound violation
[selftest] N=8192 D=64 K=1 -> exact match, 0 bound violation
[selftest] N=8192 D=16 K=32 -> exact match, 0 bound violation
[selftest] PASS
[M3] gap decomposition  h_box(Q) - <Q,x> = sum_d |Q_d| e_d : 500/500 exact
[M3] LP duality certificate (greedy = fractional knapsack optimum) : 2000/2000 close
[M3] exhaustive over 720 permutations, D=6, 50 instances : greedy never beaten
[M3] mean cost-to-certify : ratio 5.74 | impact 5.98 | random 7.02 | ratio wins 204/300
[M3] PASS
[M1] beta=0.1188 | P(top)=0.0376 P(hot-tail)=0.0947 P(cold)=0.8677 | expected proposals 3.751 (measured 3.760)
[M1]   chi-square = 3995.44 (df=4094, critical 99% ~ 4307.41) | TV = 0.1015 (noise ~ 0.1042)
[M1] beta=1.0185 | P(top)=0.8449 P(hot-tail)=0.0689 P(cold)=0.0862 | expected proposals 590.758 (measured 602.431)
[M1]   chi-square = 696.91 (df=662, critical 99% ~ 749.57) | TV = 0.0306 (noise ~ 0.1042)
[M1]   note: exact but expensive at high beta (cost 1 + W_cold/Z = 591), the envelope slack dominates -- documented limit, not a failure
[M1] PASS
[M2] N=8192 D=32 raw=1048576 B  compressed=993076 B  compression ratio=0.947
[M2] directory: float32 211072 B -> int8 56576 B -> deflated 52586 B (4.0x smaller) | 0 bound violations
[M2] total footprint compressed data + directory = 1045662 B vs raw 1048576 B (0.997)
[M2] K=1 exact match | bytesRead=180496 B / 993076 B  decode ratio=0.182 | chunks 66/512 opened, pages 8/32
[M2] K=16 exact match | bytesRead=329813 B / 993076 B  decode ratio=0.332 | chunks 143/512 opened, pages 14/32
[M2] PASS
[Gaussian KDE (D=8)] claimed dim = 9, numeric rank = 9, recon err = 0.00e+0, rank > D=8: yes, PASS
[CVP (D=8)] claimed dim = 9, numeric rank = 9, recon err = 0.00e+0, rank > D=8: yes, PASS
[random full-rank symmetric M (D=8)] claimed dim = 8, numeric rank = 8, recon err = 7.11e-14, PASS
[Veronese-Pluecker ray trace] claimed dim = 10, numeric rank = 10, feature rank (128-d ambient) = 10, recon err = 2.27e-13, PASS
all lifting certificates PASS
[M5] N=262144 D=64 pages=1024 chunks=16384
[M5] honest: ACCEPTED | shipped 256 keys | verify 83968 flops vs search 16777216 flops = 200x cheaper | 5 ms for the search
[M5] cheater (claims runner-up): REJECTED -- claimed winner is not the max of the shipped keys
[M5] cheater (claims runner-up, drops chunks): REJECTED -- an unpruned chunk was not shipped
[M5] cheater (tampered key): REJECTED -- shipped key outside the trusted box
[M5] cheater (inflated score): REJECTED -- shipped key outside the trusted box
[M5] PASS
[M6] N=131072 D=64 compressed=31272434 B directory=6719488 B
[M6] K=1 honest: ACCEPTED | search 8388608 flops vs verify 50176 flops = 167x cheaper | bytesRead 61012/31272434 | search 236 ms, verify 43 ms | decode 0.3 MB/s
[M6] cheater (forged id): REJECTED -- claimed Top-K is not the exact Top-K of the shipped keys
[M6] cheater (tampered key): REJECTED -- shipped key outside the trusted box
[M6] cheater (dropped chunk): REJECTED -- an unpruned chunk was not shipped
[M6] K=8 honest: ACCEPTED | verify 107520 flops | shipped 912 keys | ratio 78x (no 100x claim at K=8)
[M6] directory pinning: honest hash 5434736d72d6359f... matches; a lying directory hashes to 1da90365066381ed... and is rejected before any bound is trusted
[M6] sample: token 109194 | weight 0.00582 in [0.00032, 0.08922] | acceptance 0.0640
[M6] PASS

7 module(s) ran, 0 skipped
```

- Every module exports `selfTest()` and throws on a false claim; all 7 ran, none skipped.
- The `167x` M6 ratio is data-dependent, not a guarantee (README documents 7.6x-167x).
- Limits: the HTTP client/server demo of `m6_verified_rag.js` is not part of `test_all` and
  was not run; the browser atlas was not opened.

## 3. `npm test`: equivalent entry point

`npm test` (script `node xen0-lab/test_all.js`), exit code 0, same verdicts
(`7 module(s) ran, 0 skipped`). The only differences are timings, e.g. the M6 line
read `search 257 ms, verify 35 ms | decode 0.2 MB/s` on the second run versus
`236 ms / 43 ms / 0.3 MB/s` above: timings are not reproducible, verdicts are.

## 4. Sanitizers (ASan/UBSan): not applicable

ASan/UBSan instrument native code. `xen0` is pure JavaScript running on Node:
`package.json` declares no dependencies, and the repository contains no
`binding.gyp`, no `*.node` addon and no `*.wasm` binary. There is nothing for the
sanitizers to instrument, so the deliverable is this documented N/A, not a CI job.

What CI does instead (`.github/workflows/ci.yml`): on Node 24, it runs both entry
points, `node xpv4-core.js` and `node xen0-lab/test_all.js`, so every lab assertion
and the brute-force oracle comparisons execute on each push and pull request.

## 5. Not verified here

- **GitHub Actions CI**: the workflow file exists, but no CI run was executed or
  inspected from this machine.
- `xen0-lab/bench_scale.js` (N = 2^20 measurement): not run.
- `xen0-lab/real_data.js`: not run (reads a checkpoint at a hard-coded local path).
- `xen0-lab/real_codec.js` and `real_codec_search.js`: not run (need `build/codec/xeno.exe`,
  which is absent and gitignored).
- `node xen0-lab/m6_verified_rag.js` HTTP client/server demo: not run.
- `index.html` browser rendering: not checked (no browser automation here).
- GitHub topics and release commands: not executed (write operations).

## Verdicts

| Item | Verdict |
|---|---|
| `node xpv4-core.js` exits 0, Top-K == brute force, 0 bound violation | TRUE |
| `node xen0-lab/test_all.js` exits 0, 7 modules ran, 0 skipped | TRUE |
| `npm test` equivalent to `test_all.js` | TRUE (same verdicts; timings differ) |
| ASan/UBSan apply to this repository | FALSE (pure Node JS, no native addon) |
| CI runs both entry points on Node 24 | TRUE by file inspection, UNVERIFIED by a run |
| Benchmarks and demos listed in section 5 | UNVERIFIED (not run) |
