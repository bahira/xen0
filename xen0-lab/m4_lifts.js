'use strict';
/*
 * m4_lifts.js -- minimal exact-linear-lifting dimension, certified numerically.
 *
 * Theorem (rank lower bound).  Let a score s(q,x) admit an exact linear lifting
 * s(q,x) = <Phi(q), Psi(x)> with Phi in R^a and Psi in R^b.  Written in bases of
 * the q- and x-dependent function spaces this is s(q,x) = q^T M x (+ linear
 * terms), so rank(M) <= min(a, b).  Hence rank(M) is a LOWER bound on the
 * lifting dimension: no lifting of dimension < rank(M) exists.  The SVD gives
 * M = A^T B, the optimal factorization, and the minimal dimension equals the
 * number of non-zero singular values.
 *
 * Certificate used here: sample S_ij = s(q_i, x_j).  If s = <Phi, Psi> then
 * S = Phi_s Psi_s^T is a product of the sample matrices, so rank(S) <= min(a,b);
 * generically rank(S) = rank(M).  We detect rank from the singular values of S
 * (one-sided Jacobi SVD) with a relative tolerance.
 *
 * Run: node xen0-lab/m4_lifts.js
 */

const RANK_TOL = 1e-9; // singular value > RANK_TOL * max counts as non-zero
const RECON_TOL = 1e-9; // max |<Phi(q),Psi(x)> - s(q,x)| allowed

// --- deterministic RNG -------------------------------------------------------
function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function randVec(d, rng) {
  const v = new Array(d);
  for (let i = 0; i < d; i++) v[i] = randn(rng);
  return v;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// --- one-sided Jacobi SVD (singular values only) -----------------------------
function singularValues(A) {
  const m = A.length;
  const n = A[0].length;
  const a = A.map((row) => row.slice());
  for (let sweep = 0; sweep < 40; sweep++) {
    let rotations = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        let alpha = 0;
        let beta = 0;
        let gamma = 0;
        for (let i = 0; i < m; i++) {
          const ap = a[i][p];
          const aq = a[i][q];
          alpha += ap * ap;
          beta += aq * aq;
          gamma += ap * aq;
        }
        if (gamma === 0 || Math.abs(gamma) <= 1e-14 * Math.sqrt(alpha * beta)) continue;
        rotations++;
        const zeta = (beta - alpha) / (2 * gamma);
        const t = zeta === 0 ? 1 : Math.sign(zeta) / (Math.abs(zeta) + Math.sqrt(1 + zeta * zeta));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = c * t;
        for (let i = 0; i < m; i++) {
          const ap = a[i][p];
          const aq = a[i][q];
          a[i][p] = c * ap - s * aq;
          a[i][q] = s * ap + c * aq;
        }
      }
    }
    if (rotations === 0) break;
  }
  const sv = new Array(n).fill(0);
  for (let j = 0; j < n; j++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += a[i][j] * a[i][j];
    sv[j] = Math.sqrt(s);
  }
  return sv.sort((x, y) => y - x);
}

function numericRank(A) {
  const sv = singularValues(A);
  const top = sv.length ? sv[0] : 0;
  if (top === 0) return 0;
  let r = 0;
  for (const v of sv) if (v > RANK_TOL * top) r++;
  return r;
}

// --- shared checks ----------------------------------------------------------
function sampleScoreMatrix(qs, xs, score) {
  return qs.map((q) => xs.map((x) => score(q, x)));
}

function reconError(phi, psi, score, d, rng, trials) {
  let e = 0;
  for (let t = 0; t < trials; t++) {
    const q = randVec(d, rng);
    const x = randVec(d, rng);
    const a = phi(q);
    const b = psi(x);
    let val = 0;
    for (let i = 0; i < a.length; i++) val += a[i] * b[i];
    e = Math.max(e, Math.abs(val - score(q, x)));
  }
  return e;
}

// --- case 1: Gaussian KDE exponent ------------------------------------------
// s(q,x) = <q,x> - 0.5||x||^2,  Phi=[q,1], Psi=[x,-0.5||x||^2], dimension D+1.
function gaussianKde(d) {
  const rng = mulberry32(0x9e3779b9);
  const score = (q, x) => dot(q, x) - 0.5 * dot(x, x);
  const phi = (q) => q.concat([1]);
  const psi = (x) => x.concat([-0.5 * dot(x, x)]);
  const qs = Array.from({ length: 32 }, () => randVec(d, rng));
  const xs = Array.from({ length: 32 }, () => randVec(d, rng));
  return {
    name: `Gaussian KDE (D=${d})`,
    claimed: d + 1,
    rank: numericRank(sampleScoreMatrix(qs, xs, score)),
    err: reconError(phi, psi, score, d, rng, 200),
    mustExceed: d,
  };
}

// --- case 2: closest point / projection (CVP) --------------------------------
// s(q,v) = 2<q,v> - ||v||^2,  Phi=[2q,-1], Psi=[v,||v||^2], dimension D+1.
function cvp(d) {
  const rng = mulberry32(0x85ebca6b);
  const score = (q, v) => 2 * dot(q, v) - dot(v, v);
  const phi = (q) => q.map((t) => 2 * t).concat([-1]);
  const psi = (v) => v.concat([dot(v, v)]);
  const qs = Array.from({ length: 32 }, () => randVec(d, rng));
  const vs = Array.from({ length: 32 }, () => randVec(d, rng));
  return {
    name: `CVP (D=${d})`,
    claimed: d + 1,
    rank: numericRank(sampleScoreMatrix(qs, vs, score)),
    err: reconError(phi, psi, score, d, rng, 200),
    mustExceed: d,
  };
}

// --- case 3: random full-rank symmetric operator -----------------------------
// s(q,x) = q^T M x with M symmetric positive definite: minimal rank is D.
function fullRankSymmetric(d) {
  const rng = mulberry32(0xc2b2ae35);
  const R = Array.from({ length: d }, () => randVec(d, rng));
  const M = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => {
      let s = i === j ? d : 0; // + d*I keeps M well conditioned
      for (let k = 0; k < d; k++) s += R[i][k] * R[j][k];
      return s;
    })
  );
  const score = (q, x) => {
    let s = 0;
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) s += q[i] * M[i][j] * x[j];
    return s;
  };
  const phi = (q) => q;
  const psi = (x) => {
    const y = new Array(d).fill(0);
    for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) y[i] += M[i][j] * x[j];
    return y;
  };
  const qs = Array.from({ length: 32 }, () => randVec(d, rng));
  const xs = Array.from({ length: 32 }, () => randVec(d, rng));
  return {
    name: `random full-rank symmetric M (D=${d})`,
    claimed: d,
    rank: numericRank(sampleScoreMatrix(qs, xs, score)),
    err: reconError(phi, psi, score, d, rng, 200),
  };
}

// --- case 4: Veronese-Pluecker ray tracing -----------------------------------
// Feature for a ray (direction x,y,z; point p): 10 monomials, embedded in 128 dims.
const AMBIENT = 128;
function veroneseMonomials(r) {
  const [x, y, z, p1, p2, p3] = r;
  return [x, y, z, x * x, y * y, z * z, x * y, x * z, y * z, p1 * p1 + p2 * p2 + p3 * p3];
}
function embed(m) {
  const F = new Array(AMBIENT).fill(0);
  for (let i = 0; i < 10; i++) F[i] = m[i];
  return F;
}
function veronese() {
  const rng = mulberry32(0x27d4eb2f);
  const R = Array.from({ length: 10 }, () => randVec(10, rng));
  const W = Array.from({ length: 10 }, (_, i) =>
    Array.from({ length: 10 }, (_, j) => {
      let s = i === j ? 10 : 0; // symmetric invertible weight on the 10 coordinates
      for (let k = 0; k < 10; k++) s += R[i][k] * R[j][k];
      return s;
    })
  );
  const score = (r1, r2) => {
    const a = veroneseMonomials(r1);
    const b = veroneseMonomials(r2);
    let s = 0;
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) s += a[i] * W[i][j] * b[j];
    return s;
  };
  const phi = (r) => embed(veroneseMonomials(r));
  const psi = (r) => {
    const m = veroneseMonomials(r);
    const y = new Array(AMBIENT).fill(0);
    for (let i = 0; i < 10; i++) {
      let s = 0;
      for (let j = 0; j < 10; j++) s += W[i][j] * m[j];
      y[i] = s;
    }
    return y;
  };
  const rays = Array.from({ length: 64 }, () => randVec(6, rng));
  const S = sampleScoreMatrix(rays, rays, score);
  const featureRank = numericRank(rays.map((r) => embed(veroneseMonomials(r))));
  return {
    name: 'Veronese-Pluecker ray trace',
    claimed: 10,
    rank: numericRank(S),
    featureRank,
    ambient: AMBIENT,
    err: reconError(phi, psi, score, 6, rng, 100),
  };
}

function selfTest() {
  const d = 8;
  const cases = [gaussianKde(d), cvp(d), fullRankSymmetric(d), veronese()];
  let failed = false;
  for (const c of cases) {
    const ok =
      c.rank === c.claimed &&
      c.err <= RECON_TOL &&
      (c.mustExceed == null || c.rank > c.mustExceed) &&
      (c.featureRank == null || c.featureRank === c.claimed);
    const extra = c.featureRank == null ? '' : `, feature rank (${c.ambient}-d ambient) = ${c.featureRank}`;
    const bound = c.mustExceed == null ? '' : `, rank > D=${c.mustExceed}: ${c.rank > c.mustExceed ? 'yes' : 'NO'}`;
    console.log(
      `[${c.name}] claimed dim = ${c.claimed}, numeric rank = ${c.rank}${extra}, ` +
        `recon err = ${c.err.toExponential(2)}${bound}, ${ok ? 'PASS' : 'FAIL'}`
    );
    if (!ok) failed = true;
  }
  if (failed) throw new Error('m4_lifts selfTest: one or more cases FAILED');
  console.log('all lifting certificates PASS');
}

module.exports = { selfTest };

if (require.main === module) {
  selfTest();
}
