# XENO Atlas

Static, dependency-free page presenting the universal XPv4 bound and a live
exact Top-K demo.

## Files

- `index.html` — the page (markup, CSS, UI).
- `xpv4-core.js` (repo root) — pure search core: page/chunk index, dual bound
  `UB = min(Hölder box, Cauchy-Schwarz ball)`, exact Top-K, brute-force oracle,
  self-test.

## Run

Open `index.html` directly (double-click). No server, no build step.

## What was verified

- `node xpv4-core.js` runs the self-test: exact Top-K equals brute force on
  3 configurations × 4 seeds, and every page bound is checked against the exact
  page max (0 violations).
- The inline script is syntax-checked in Node.

## What was NOT verified

- No browser could be driven in this environment (the embedded browser page
  crashed on `about:blank`), so the visual rendering and the canvas interaction
  were not screenshotted. The demo logic itself is the tested core above.

## Scope

The demo is a pedagogical JavaScript re-implementation of the algorithm, not
the compiled XPv4 C engine. The catalogue figures come from the READMEs of
`xeno-repos`; nothing there was re-executed.
