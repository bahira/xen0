<div align="center">

# `xen0`

**One Dual Bound, Many Exact Problems — Interactive XPv4 Atlas & Verifiable HTTP RAG (`M1–M6`)**

[![CI](https://github.com/bahira/xen0/actions/workflows/ci.yml/badge.svg)](https://github.com/bahira/xen0/actions/workflows/ci.yml)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Live%20Atlas-1f6feb?logo=github)](https://bahira.github.io/xen0/)
[![Node.js](https://img.shields.io/badge/Runtime-Node.js%20Self--Tests-3fb950?logo=nodedotjs&logoColor=white)](#run)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Ko-fi](https://img.shields.io/badge/Support-Ko--fi-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/bahira)

**[Live Atlas (`bahira.github.io/xen0`)](https://bahira.github.io/xen0/)** · **[Dual-Bound Paper](docs/support-function-bnb.md)** · **[Run Tests](#run)** · **[Verified M1–M6](#what-the-lab-demonstrates)** · **[Honest Scope](#honest-scope)**

<br/>

<img src="docs/dashboard.svg" alt="bahira/xen0 Verified M1-M6 Telemetry Dashboard" width="900"/>

</div>

The **XENO / XPv4** study workspace: an interactive browser atlas (`index.html` + `xpv4-core.js`), a unifying paper (*Support-Function Branch-and-Bound*), and executable self-testing Node modules (`M1–M6`) proving exact Top-K pruning, LP-optimal acquisition, kernel operator lifts, cryptographic/bound certificates, and verifiable HTTP RAG.

---

## Quickstart & Run

Open `index.html` directly in a browser for the interactive atlas (zero build step), or execute every verified self-test locally:

```bash
node xpv4-core.js                   # atlas search core: exact Top-K == brute force, 0 bound violations
node xen0-lab/test_all.js           # runs every lab module; throws immediately on any false claim
node xen0-lab/m6_verified_rag.js    # end-to-end HTTP RAG + exact sampling service (/query, /sample)
node xen0-lab/bench_scale.js        # N = 2^20 scale benchmark (time, memory, bound slack)
node xen0-lab/real_data.js          # core on real embedding weights from a checkpoint
node xen0-lab/real_codec.js         # real XENO codec vs zlib on real weights (requires build/codec/xeno.exe)
node xen0-lab/real_codec_search.js  # exact search over pages packed by the real XENO codec
```

---

## Repository Map

| Path | Role |
| :--- | :--- |
| [`index.html`](index.html) + [`xpv4-core.js`](xpv4-core.js) | Interactive atlas: the dual support-function bound and live exact Top-K oracle |
| [`docs/support-function-bnb.md`](docs/support-function-bnb.md) | Paper *Support-Function Branch-and-Bound*: theorem, 46-repo lifting table, counter-examples |
| [`docs/xeno-repos-rapport.md`](docs/xeno-repos-rapport.md) | Survey of the 69-repo XENO ecosystem |
| [`docs/atlas.md`](docs/atlas.md) & [`docs/goal/`](docs/goal/) | Atlas verification methodology, goal-mode `PLAN.md`, and milestone logs (`M2.md`, `M4.md`, `M6.md`) |
| [`xen0-lab/`](xen0-lab/) | Self-testing Node modules `M1–M6`, real-codec harness, and `2^20` scale benchmarks |

---

## What the Lab Demonstrates (`selfTest()`)

Every module exports `selfTest()`, which throws an error if any claimed mathematical invariant is violated.

| # | File | Verified Claim | Measured Numbers |
| :--- | :--- | :--- | :--- |
| **M1** | [`m1_sampler.js`](xen0-lab/m1_sampler.js) | Exact Gibbs law sampling via dual-bound envelope without materializing weights | `χ² = 4107 < 4307` (`df = 4094`, `1%` level) over `60,000` draws; top-20 mass within `4σ`; acceptance `0.2585`, **`3.9` keys scanned/draw vs `4,096`** brute force |
| **M2** | [`m2_compressed.js`](xen0-lab/m2_compressed.js) | Exact Top-K with vectors stored compressed on disk and only directory in RAM | Top-K identical to brute force (`K=1, 16`); `33%` / `48%` bytes decoded; **honest limit:** `directory 211,072 B > 55,500 B saved` (no net RAM win yet) |
| **M3** | [`m3_acquisition.js`](xen0-lab/m3_acquisition.js) | Greedy `\|Q_d\|/c_d` read order is LP-optimal coordinate acquisition | LP duality certificate closes on **`2,000/2,000`** instances; never beaten over `720` perms (`D=6`); mean cost `5.74` vs `5.98` (`impact`) and `7.02` (`random`) |
| **M4** | [`m4_lifts.js`](xen0-lab/m4_lifts.js) | Minimum exact-lifting dimension equals kernel operator rank | Gaussian KDE `9 > D=8`, CVP `9 > D=8`, full-rank random `M=8`, Veronese-Plücker `10` in `128-d`; reconstruction error **`<= 2.27e-13`** |
| **M5** | [`m5_verify.js`](xen0-lab/m5_verify.js) | Client verifies argmax certificate in `O(pages·D)` vs scanning `2^20` keys | Honest ACCEPTED; `4` cheaters (runner-up, dropped chunks, tampered key, inflated score) REJECTED; **`200×` cheaper** than search |
| **M6** | [`m6_verified_rag.js`](xen0-lab/m6_verified_rag.js) | Full HTTP stack: compressed store, exact search, certificate, exact sampling | Honest ACCEPTED at **`167×`** (`K=1`) & **`78×`** (`K=8`); `3` cheaters REJECTED; `/query` & `/sample` verified over HTTP |

> **Scaling nuance (`M6`):** The verification ratio is **not an unconditional guarantee**: measured `7.6×` (`D=32`), `167×` (`D=64`), `48.9×` (`N=2^18, D=64`), and `167×` (`D=128`). It collapses whenever the dual bound stops pruning; see full tables in [`docs/goal/`](docs/goal/).

---

## Honest Scope

- **Pedagogical JS re-implementations:** The interactive atlas and `xen0-lab/` are JavaScript proofs-of-concept, not the compiled C99/AVX2 `XPv4` engine in [`bahira/xeno`](https://github.com/bahira/xeno).
- **External citations:** Monograph and repository table numbers come from their respective source repos; only `xen0-lab/` invariants run in `ci.yml`.
- **RNG & directory trust assumptions:** Clients certify the Gibbs envelope and defined probability law, not RNG unbiasedness; similarly, the verifiable-search directory is client-trusted state (a malicious directory breaks soundness).
- **UI testing:** Browser layout was not screenshotted inside headless CI; search and oracle logic are covered by `node xpv4-core.js` and `node xen0-lab/test_all.js`.

---

## License & Ecosystem

Part of the **[`bahira/xeno`](https://github.com/bahira/xeno)** ecosystem · Released under the **[MIT License](LICENSE)** · Support via **[Ko-fi (`ko-fi.com/bahira`)](https://ko-fi.com/bahira)**.
