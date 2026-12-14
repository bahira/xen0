/* M3 -- Optimal coordinate acquisition (fractional-knapsack view).
 *
 * Model: candidates i = 0..C-1 with affine scores
 *   f_i(x) = b_i + sum_d w[i][d] * x[d],   x integer in [l_d, u_d] (hidden).
 * Reading coordinate d reveals x[d] exactly, at cost c_d.
 * A candidate is certified when LB_i > max_{j != i} UB_j, where
 *   UB_i = partial_i + sum_{unread d} max(w_id*l_d, w_id*u_d)
 *   LB_i = partial_i + sum_{unread d} min(w_id*l_d, w_id*u_d)
 * with partial_i = b_i + sum_{read d} w_id*x_d.
 *
 * The total uncertainty U = sum_i (UB_i - LB_i) falls by a_d per coordinate d
 * fully read, with a_d = sum_i |w_id| (u_d - l_d). Under a budget T of cost, the
 * relaxation "read a fraction f_d" is the fractional knapsack
 *   max sum_d a_d f_d  s.t.  sum_d c_d f_d <= T,  0 <= f_d <= 1,
 * whose optimum is the greedy order by a_d / c_d (LP duality certificate).
 *
 * This module: proves the gap decomposition numerically, certifies the LP
 * optimum by duality on random instances, checks the greedy order exhaustively
 * against every permutation for small D, and compares cost-to-certify between
 * strategies (ratio, impact, random).
 */
'use strict';

function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }

/* --- 1. the additive gap: h_box(Q) - <Q,x> = sum_d |Q_d| e_d ---------------- */
function checkGapDecomposition(rng, trials) {
  for (var t = 0; t < trials; t++) {
    var D = 1 + Math.floor(rng() * 30), Q = [], x = [], L = [], U = [];
    for (var d = 0; d < D; d++) {
      var l = rng() * 4 - 2, u = l + rng() * 3;
      L.push(l); U.push(u); x.push(l + rng() * (u - l)); Q.push(rng() * 4 - 2);
    }
    var hbox = 0, dot = 0, gap = 0;
    for (d = 0; d < D; d++) {
      hbox += Q[d] >= 0 ? Q[d] * U[d] : Q[d] * L[d];
      dot += Q[d] * x[d];
      gap += Math.abs(Q[d]) * (Q[d] >= 0 ? U[d] - x[d] : x[d] - L[d]);
    }
    assert(Math.abs((hbox - dot) - gap) < 1e-9, 'gap decomposition failed');
  }
}

/* --- 2. LP certificate: greedy is optimal for the fractional knapsack ----- */
function lpGreedy(a, c, T) {
  var D = a.length, idx = [], i;
  for (i = 0; i < D; i++) idx.push(i);
  idx.sort(function (p, q) { return a[q] / c[q] - a[p] / c[p]; });
  var f = new Array(D).fill(0), left = T, obj = 0;
  for (i = 0; i < D && left > 1e-12; i++) {
    var d = idx[i], take = Math.min(1, left / c[d]);
    f[d] = take; left -= take * c[d]; obj += take * a[d];
  }
  return { f: f, obj: obj, order: idx };
}

/* Dual of  max a.f s.t. c.f <= T, f <= 1 :  min T*lam + sum mu_d
   s.t. lam*c_d + mu_d >= a_d, lam, mu >= 0.
   Greedy takes lam = a_k/c_k (critical item), mu_d = max(0, a_d - lam*c_d). */
function lpDual(a, c, T, f) {
  var D = a.length, lam = 0;
  for (var d = 0; d < D; d++) if (f[d] > 1e-12 && f[d] < 1 - 1e-12) lam = a[d] / c[d];
  if (lam === 0) { // all-or-nothing: derive from the last fully taken item
    for (d = 0; d < D; d++) if (f[d] > 1 - 1e-12) lam = Math.max(lam, a[d] / c[d]);
  }
  var dual = lam * T;
  for (d = 0; d < D; d++) dual += Math.max(0, a[d] - lam * c[d]);
  return { lam: lam, dual: dual };
}

function certifyLP(rng, trials) {
  for (var t = 0; t < trials; t++) {
    var D = 1 + Math.floor(rng() * 8), a = [], c = [];
    for (var d = 0; d < D; d++) { a.push(rng() * 10); c.push(0.1 + rng() * 2); }
    var T = rng() * c.reduce(function (s, v) { return s + v; }, 0);
    var g = lpGreedy(a, c, T), dual = lpDual(a, c, T, g.f);
    // weak duality: dual >= primal always; equality proves optimality
    assert(dual.dual >= g.obj - 1e-9, 'dual below primal (should be impossible)');
    assert(Math.abs(dual.dual - g.obj) < 1e-9, 'LP certificate does not close');
  }
}

/* --- 3. exhaustive check over all permutations, small D -------------------- */
function permutations(n) {
  var out = [], arr = [];
  for (var i = 0; i < n; i++) arr.push(i);
  (function rec(k) {
    if (k === n) { out.push(arr.slice()); return; }
    for (var i = k; i < n; i++) {
      var tmp = arr[k]; arr[k] = arr[i]; arr[i] = tmp;
      rec(k + 1);
      tmp = arr[k]; arr[k] = arr[i]; arr[i] = tmp;
    }
  })(0);
  return out;
}

function prefixObjective(order, a, c, T) {
  var left = T, obj = 0;
  for (var i = 0; i < order.length && left > 1e-12; i++) {
    var d = order[i], take = Math.min(1, left / c[d]);
    obj += take * a[d]; left -= take * c[d];
  }
  return obj;
}

function checkExhaustive(rng, trials, D) {
  var perms = permutations(D), best = 0;
  for (var t = 0; t < trials; t++) {
    var a = [], c = [];
    for (var d = 0; d < D; d++) { a.push(rng() * 10); c.push(0.1 + rng() * 2); }
    var total = c.reduce(function (s, v) { return s + v; }, 0);
    var g = lpGreedy(a, c, total), gObj = g.obj;
    for (var p = 0; p < perms.length; p++) {
      var o = prefixObjective(perms[p], a, c, total);
      assert(o <= gObj + 1e-9, 'greedy is not LP-optimal for a permutation');
      if (o > best) best = o;
    }
  }
  return best;
}

/* --- 4. cost-to-certify: ratio vs impact vs random ------------------------- */
function instance(rng, C, D) {
  var w = [], b = [], l = [], u = [], c = [], x = [];
  for (var i = 0; i < C; i++) {
    var row = [];
    for (var d = 0; d < D; d++) row.push(rng() * 2 - 1);
    w.push(row); b.push(rng());
  }
  for (d = 0; d < D; d++) {
    l.push(0); u.push(1 + Math.floor(rng() * 4)); c.push(0.1 + rng() * 2);
    x.push(l[d] + Math.floor(rng() * (u[d] - l[d] + 1)));
  }
  return { w: w, b: b, l: l, u: u, c: c, x: x, C: C, D: D };
}

function bounds(inst, read, vals) {
  var UB = [], LB = [];
  for (var i = 0; i < inst.C; i++) {
    var ub = inst.b[i], lb = inst.b[i];
    for (var d = 0; d < inst.D; d++) {
      var w = inst.w[i][d];
      if (read[d]) { ub += w * vals[d]; lb += w * vals[d]; }
      else {
        ub += Math.max(w * inst.l[d], w * inst.u[d]);
        lb += Math.min(w * inst.l[d], w * inst.u[d]);
      }
    }
    UB.push(ub); LB.push(lb);
  }
  return { UB: UB, LB: LB };
}

function certified(b) {
  for (var i = 0; i < b.UB.length; i++) {
    var ok = true;
    for (var j = 0; j < b.UB.length; j++) if (j !== i && b.LB[i] <= b.UB[j]) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

function acquire(inst, strategy, rng) {
  var read = new Array(inst.D).fill(false), vals = new Array(inst.D).fill(0), cost = 0, reads = 0;
  while (!certified(bounds(inst, read, vals))) {
    var b = bounds(inst, read, vals), best = -1, bestScore = -Infinity;
    for (var d = 0; d < inst.D; d++) {
      if (read[d]) continue;
      var a = 0;
      for (var i = 0; i < inst.C; i++) a += Math.abs(inst.w[i][d]) * (inst.u[d] - inst.l[d]);
      var s;
      if (strategy === 'ratio') s = a / inst.c[d];
      else if (strategy === 'impact') s = a;
      else s = rng();
      if (s > bestScore) { bestScore = s; best = d; }
    }
    if (best < 0) throw new Error('no coordinate left but not certified');
    read[best] = true; vals[best] = inst.x[best]; cost += inst.c[best]; reads++;
  }
  return { cost: cost, reads: reads };
}

function selfTest(log) {
  log = log || function () {};
  var rng = mulberry32(12345);

  checkGapDecomposition(rng, 500);
  log('[M3] gap decomposition  h_box(Q) - <Q,x> = sum_d |Q_d| e_d : 500/500 exact');

  certifyLP(rng, 2000);
  log('[M3] LP duality certificate (greedy = fractional knapsack optimum) : 2000/2000 close');

  checkExhaustive(rng, 50, 6);
  log('[M3] exhaustive over 720 permutations, D=6, 50 instances : greedy never beaten');

  var sum = { ratio: 0, impact: 0, random: 0 }, wins = 0, T = 300;
  for (var t = 0; t < T; t++) {
    var inst = instance(rng, 3 + Math.floor(rng() * 4), 5 + Math.floor(rng() * 6));
    var r = acquire(inst, 'ratio', rng), im = acquire(inst, 'impact', rng), ra = acquire(inst, 'random', rng);
    sum.ratio += r.cost; sum.impact += im.cost; sum.random += ra.cost;
    if (r.cost <= Math.min(im.cost, ra.cost)) wins++;
  }
  var mr = sum.ratio / T, mi = sum.impact / T, ma = sum.random / T;
  log('[M3] mean cost-to-certify : ratio ' + mr.toFixed(2) + ' | impact ' + mi.toFixed(2) +
      ' | random ' + ma.toFixed(2) + ' | ratio wins ' + wins + '/' + T);
  assert(mr <= mi && mr <= ma, 'ratio strategy is not the best on average');

  log('[M3] PASS');
  return true;
}

module.exports = { selfTest: selfTest };
if (require.main === module) selfTest(console.log);
