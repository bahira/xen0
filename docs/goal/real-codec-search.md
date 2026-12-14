# Real XENO codec inside the exact search

## What was done

XENO's BF16 packer works in v7 block groups of 16 384 weights. At D=64 a page
of 256 tokens is exactly 16 384 weights, so the random-access unit is one page
and the page/chunk directory keeps its meaning. `xen0-lab/real_codec_search.js`:

- projects the keys to BF16 once (the stored data is BF16-native) and runs both
  the oracle and the search on that projection;
- packs every page with the real `xeno.exe` (`xeno p`), so the stored bytes are
  the actual XENO format;
- prunes with the dual bound and inflates a page (`xeno u`) only when a chunk
  in it is opened, counting packed bytes read;
- asserts the Top-10 equals brute force and the packer round-trips.

## Real output (`node xen0-lab/real_codec_search.js`)

```
[xeno] N=8192 D=64 BF16 raw=1048576 B | XENO packed=686505 B (65.47%) | zlib -9=813215 B (77.55%) | XENO/zlib=1.18x
[xeno] Top-10 exact vs brute force | bytesRead=21347/686505 (3.11%) | pages decoded=1/32
[xeno] PASS
```

## Reading

- **65.47 %** with the real XENO vs **77.55 %** for zlib on the same BF16 bytes:
  XENO is 1.18x smaller.
- The exact search touched **3.11 %** of the packed bytes and decoded **1 page
  out of 32**, while returning exactly the brute-force Top-10.
- This closes the loop M2 left open: with the real codec the compressed search is
  both exact and byte-efficient on this instance.

## Limits

- One instance (N=8192, D=64, sigma=0.35, needle query); the pruning fraction
  depends on the query, as the real-data note showed.
- The packer's block granularity (16 384 weights) sets the decode unit; finer
  random access would need a container with per-chunk offsets (the `XV7!`
  header already stores per-block offsets, so it is possible, not done here).
- Each pack/unpack is a subprocess call: this measures bytes and exactness, not
  in-process throughput.
- BF16 projection of synthetic float32 data, not native model weights.
