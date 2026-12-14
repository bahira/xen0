# Real-data validation (Top-10 must-have #4)

## Setup

`xen0-lab/real_data.js` reads a real checkpoint, `horus/.laya_test/model.safetensors`
(1.6 GB), parses the safetensors header, picks the largest 2-D tensor
(`encoder.embeddings.tok_embeddings.weight`, **F32**, shape 50368×1024), reads
32 768 full rows and slices the first D columns. XPv4 index over those rows;
Top-10 compared with brute force; needle = a real row + noise; a shuffled-row
control isolates the effect of the natural order.

## Real output (`node xen0-lab/real_data.js`)

```
[real] model.safetensors | tensor encoder.embeddings.tok_embeddings.weight F32 shape 50368,1024 | 126 2-D tensors | using 32768 rows
[real] needle, natural order D=64: Top-10 exact | chunks 2048/2048 (100.00%) | xpv4 117.33 ms vs brute 38.74 ms = 0.3x
[real] needle, shuffled order D=64: Top-10 exact | chunks 2048/2048 (100.00%) | xpv4 35.65 ms vs brute 29.01 ms = 0.8x
[real] needle, natural order D=128: Top-10 exact | chunks 2048/2048 (100.00%) | xpv4 59.72 ms vs brute 36.48 ms = 0.6x
[real] needle, shuffled order D=128: Top-10 exact | chunks 2048/2048 (100.00%) | xpv4 86.94 ms vs brute 77.27 ms = 0.9x
[real] PASS
```

## Reading

- **Exactness holds**: the Top-10 is identical to brute force in every case.
- **Pruning does not happen** on real embedding rows: 100 % of chunks open and
  XPv4 is slower than the plain scan (0.3x-0.9x). This is the honest negative
  result the synthetic cluster tests could not show.
- It is exactly what Proposition 5' predicts: the slack is bounded by `2||Q||R`,
  and real embedding blocks have a large intrinsic radius, so no block can be
  discarded. The dual bound is exact but not tight on this data.
- Timings are noisy and machine-dependent; the 100 % chunk fraction is not.

## What this suggests next

XENO-SORT (SimHash + Gray + radix reordering) is the only lever the theory
leaves: it shrinks `R` by making pages homogeneous. On this tensor the shuffled
control already shows the order barely matters at 100 % open, so the next step
is a locality ordering plus a smaller block size, measured on the same slice.

## Limits

- One tensor (F32 embeddings), one file, one query per configuration.
- `D` columns of a 1024-wide row: this is a projection, not the model's real
  attention keys.
- No timing repetition: single run per configuration.
