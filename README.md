# xen0

**One dual bound, many exact problems.** The XENO / XPv4 study workspace: an
interactive atlas, a short paper unifying the pruning bound, and prototypes.

The site is live at **https://bahira.github.io/xen0/**.

## What is here

| Path | What |
|---|---|
| `index.html` + `xpv4-core.js` | Interactive atlas: the dual support-function bound and a live exact Top-K demo with a brute-force oracle |
| `docs/support-function-bnb.md` | Paper *Support-Function Branch-and-Bound*: theorem, the 46-repo lifting table, counter-examples |
| `docs/xeno-repos-rapport.md` | Survey of the local `xeno-repos` collection (69 repos) |
| `docs/atlas.md` | How the atlas was verified |
| `docs/goal/` | Goal-mode plan and milestone notes |
| `xen0-lab/` | Node prototypes: exact sampling (M1), compressed-domain search (M2), optimal acquisition (M3), lifting compiler (M4), verifiable inference (M5), verified RAG service (M6) |

## Run the lab

```sh
node xen0-lab/test_all.js   # every module's self-test, throws on a false claim
```

## Run locally

Open `index.html` in a browser; no server or build step. The search core can be
tested on its own:

```sh
node xpv4-core.js   # exact Top-K == brute force, 0 bound violations
```

## Honest scope

The demo is a pedagogical JavaScript re-implementation of the algorithm, not the
compiled XPv4 C engine. Numbers in the paper and the atlas come from the READMEs
and monographs of the source repositories; no C experiment was re-executed here.
The browser rendering was not screenshotted (no working browser in the build
environment), but the search logic is covered by the Node self-test.

## License

MIT.
