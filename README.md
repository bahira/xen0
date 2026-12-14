# xen0

[![ci](https://github.com/bahira/xen0/actions/workflows/ci.yml/badge.svg)](https://github.com/bahira/xen0/actions/workflows/ci.yml)

**One dual bound, many exact problems.** The XENO / XPv4 study workspace: an
interactive atlas, a short paper unifying the pruning bound, and executable
prototypes that prove each idea.

The site is live at **https://bahira.github.io/xen0/**.

## What is here

| Path | What |
|---|---|
| `index.html` + `xpv4-core.js` | Interactive atlas: the dual support-function bound, and a live exact Top-K demo with a brute-force oracle |
| `docs/support-function-bnb.md` | Paper *Support-Function Branch-and-Bound*: theorem, the 46-repo lifting table, counter-examples |
| `docs/xeno-repos-rapport.md` | Survey of the local `xeno-repos` collection (69 repos) |
| `docs/atlas.md` | How the atlas was verified |
| `docs/goal/` | Goal-mode plan and per-milestone notes (`PLAN.md`, `M2.md`, `M4.md`, `M6.md`) |
| `xen0-lab/` | Node prototypes M1–M6, one file each, every claim asserted by a self-test |

## Run

```sh
node xpv4-core.js            # atlas search core: exact Top-K == brute force, 0 bound violations
node xen0-lab/test_all.js    # every lab module; throws on a false claim
node xen0-lab/m6_verified_rag.js   # also runs the HTTP client/server demo
node xen0-lab/bench_scale.js      # N = 2^20 scale bench (time, memory, bound slack)
node xen0-lab/real_data.js       # the core on real embedding weights from a checkpoint
node xen0-lab/real_codec.js      # real XENO codec vs zlib on real weights (needs build/codec/xeno.exe)
node xen0-lab/real_codec_search.js  # exact search over pages packed by the real XENO codec
```

Open `index.html` in a browser for the atlas; no server or build step.

## What the lab demonstrates

Each module exports `selfTest()`, which throws if the claimed property is false.

| # | File | Claim | Verified here |
|---|---|---|---|
| M1 | `m1_sampler.js` | Exact sampling of the Gibbs law over N weights by an envelope driven by the dual bound, without materializing the weights | χ² = 4107 < 4307 (df 4094, 1% level) over 60 000 draws; top-20 mass within 4σ; acceptance 0.2585, 3.9 keys scanned per draw vs 4096 brute force |
| M2 | `m2_compressed.js` | Exact Top-K when the vectors live compressed on disk and only the directory is in RAM | Top-K identical to brute force (K=1, 16); 33% / 48% of the compressed bytes decoded; **directory 211 072 B > 55 500 B saved**, so no net memory win yet |
| M3 | `m3_acquisition.js` | The greedy `\|Q_d\|/c_d` read order is the LP-optimal coordinate acquisition | LP duality certificate closes on 2000/2000 instances; never beaten over 720 permutations (D=6); mean cost 5.74 vs 5.98 (`impact`) and 7.02 (random) |
| M4 | `m4_lifts.js` | Minimum exact-lifting dimension = rank of the kernel operator | Gaussian KDE 9 > D=8, CVP 9 > D=8, full-rank random M = 8, Veronese-Plücker = 10 in 128-d; reconstruction error ≤ 2.27e-13 |
| M5 | `m5_verify.js` | A client verifies an argmax certificate in O(pages·D) instead of searching 2^20 keys | honest ACCEPTED, 4 cheaters (runner-up, dropped chunks, tampered key, inflated score) REJECTED; **200× cheaper** than the search |
| M6 | `m6_verified_rag.js` | The whole stack in one HTTP service: compressed store, exact search, certificate, exact sampling | honest ACCEPTED at **167×** (K=1) and 78× (K=8); 3 cheaters REJECTED; sampler envelope certified; `/query` and `/sample` verified over HTTP |

The M6 verification ratio is **not a guarantee**: measured 7.6× (D=32), 167×
(D=64), 48.9× (N=2^18, D=64), 167× (D=128). It collapses when the dual bound
stops pruning. Full tables in `docs/goal/`.

## Honest scope

- The atlas demo and the lab are pedagogical JavaScript re-implementations of
  the algorithm, not the compiled XPv4 C engine.
- Numbers in the paper and the atlas come from the READMEs and monographs of the
  source repositories; no C experiment was re-executed here.
- Randomness cannot be verified: the client certifies the envelope and the law
  it defines, not that the server used an unbiased RNG.
- The verifiable-search directory is client-side trusted state; a lying
  directory breaks the proof.
- The browser rendering was not screenshotted (no working browser in the build
  environment); the search logic is covered by the Node self-test.

## License

MIT.
