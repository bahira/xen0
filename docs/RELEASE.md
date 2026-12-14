# Release convention

Semantic Versioning, Keep a Changelog for the notes, and one GitHub release per tag.
No release tooling is installed: the convention is manual and costs nothing.

## Repository topics

Proposed, derived from the repository content (not yet applied):

```
gh repo edit bahira/xen0 --add-topic branch-and-bound \
  --add-topic exact-search --add-topic support-function \
  --add-topic dual-bound --add-topic top-k \
  --add-topic verifiable-inference --add-topic atlas \
  --add-topic javascript
```

Rationale: `branch-and-bound`, `exact-search`, `support-function`, `dual-bound` and
`top-k` name the core algorithm; `verifiable-inference` covers M5/M6; `atlas` covers
the interactive site; `javascript` names the implementation language.

## First release: v0.1.0

`package.json` and `CITATION.cff` already say `0.1.0`, so the first tag is `v0.1.0`
on `main`. Notes must contain:

- the one-line thesis: one dual support-function bound, many exact problems;
- the three artifacts: the interactive atlas, the paper
  (`docs/support-function-bnb.md`), and the executable M1-M6 prototypes;
- what is asserted: every lab claim is a `selfTest()` that throws on failure, and
  `node xpv4-core.js` matches brute force with 0 bound violations;
- the honest limits: pedagogical JS re-implementations, not the compiled XPv4 C
  engine; numbers from the paper are not re-executed here; the directory is trusted
  client state; `167x` is data-dependent, not a guarantee;
- the verified entry points and their evidence (`docs/VERIFIED.md`);
- the license (MIT).

Not in the notes: benchmarks that were not run (see `docs/VERIFIED.md`, section 5),
and no ASan/UBSan claim (not applicable to Node JS without native code).

Commands (not run yet):

```
git tag -a v0.1.0 -m "xen0 0.1.0"
git push origin v0.1.0
gh release create v0.1.0 --title "xen0 0.1.0" --notes-file <notes.md>
```
