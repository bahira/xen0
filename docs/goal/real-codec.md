# Real XENO codec (Top-10 must-have #5)

## What was done

The XENO CLI was built from `XENO-2765` with MinGW gcc 15.2 (no OpenMP):

```
gcc -O3 -mavx2 -mbmi2 -mfma -DUNIFIED4K_LIB -I usecases/part3 cli/xeno.c \
    cli/xeno_bf16.c usecases/part3/external/unified4k_selfspec.c \
    cli/miniz/miniz.c cli/miniz/miniz_tdef.c cli/miniz/miniz_tinfl.c \
    -o build/codec/xeno.exe -lm
```

(`-DUNIFIED4K_LIB` drops the router's own `main()`; without it the link fails on a
duplicate `main`.) `xen0-lab/real_codec.js` then reads a real checkpoint tensor,
converts it to BF16, and compares codecs on the same bytes, checking every round
trip bit-exactly.

## Real output (`node xen0-lab/real_codec.js`)

```
[codec] tensor head.layers.0.linear2.weight F32 1024,4096 | 1024 rows x 4096 = 4194304 values
[codec] zlib -9 (f32)           15485586 B  92.30%
[codec] zlib -9 (bf16)           6477084 B  77.21%
[codec] xeno auto (f32)         14690411 B  87.56%
[codec] xeno auto (bf16)         7331494 B  87.40%
[codec] xeno BF16 packer         5280806 B  62.95%
[codec] BF16 packer vs zlib on the same BF16 bytes: 1.23x smaller
[codec] PASS (round trips bit-exact)
```

## Reading

- The **BF16 packer** (the path XENO is designed for) reaches **62.95 %** on real
  weights, against 77.21 % for zlib on the same BF16 bytes: **1.23x smaller**.
- The generic `xeno c` auto-router does worse (87.4-87.6 %): it does not know the
  data is BF16 weights, so the specialized path matters.
- Both round trips are bit-exact (asserted, not assumed).

## What it changes for M2

M2's directory was 5 % of raw and zlib saved 5.3 %, hence a 0.3 % net win. With
the BF16 packer the data is 63 % and the directory ~5 %: the total would be
~68 % of raw, a real win. This is an **estimate** (data ratio measured here,
directory ratio from M2) -- not yet measured end to end in the M2 pipeline.

## Limits

- One tensor, one file, MinGW build without OpenMP (throughput is not
  representative; only ratios are).
- The BF16 conversion is a truncation of the F32 tensor, not the model's native
  BF16 weights.
- Per-chunk subprocess use of the CLI is not integrated in the search yet;
  random access would need a per-chunk container.
