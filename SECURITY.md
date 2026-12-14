# Security policy

## Supported versions

`xen0` is a research prototype. Fixes land on `main`; only the latest state is supported.

| Version | Supported |
|---|---|
| 0.1.x | yes |
| older | no |

## Reporting a vulnerability

Use GitHub's private reporting: https://github.com/bahira/xen0/security/advisories/new
(or open an issue at https://github.com/bahira/xen0/issues if private reporting is unavailable).
Please do not publish a working exploit before a fix is released.

## Scope

`xen0` is a pure JavaScript/Node lab: the atlas (`index.html` + `xpv4-core.js`) and
the `xen0-lab/` prototypes (exact sampling, compressed-domain search, acquisition,
lifts, verification, verifiable RAG). It has no network service, no native code and
no runtime dependencies declared in `package.json`, so there is no supply-chain
surface of its own.

In-scope reports:

- a crash or a hang on malformed input (bad shapes, empty arrays, huge `K`, non-finite
  weights, a truncated directory);
- an incorrect exact-search result on small inputs, where brute force is the oracle:
  the returned Top-K must match brute force, and the dual bound must not prune the
  true winners.

Out of scope, by design (documented in the README):

- the verifiable-search directory is client-side trusted state: a lying directory
  breaks the proof, and the certificate does not protect against it;
- randomness cannot be verified: the client certifies the envelope and the law it
  defines, not that the server used an unbiased RNG;
- numbers quoted from the paper or the atlas come from the source repositories'
  documents, not from a re-execution of the C engine.
