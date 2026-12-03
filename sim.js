// Coilgun physics core (SI internally, mm / µF / mΩ at the interface).
const MU0 = 4e-7 * Math.PI, RHO_CU = 1.72e-8, DEN_CU = 8960, DEN_FE = 7870, CP_CU = 385;

function projProps(p) {
  const dp = p.dp / 1e3, lp = p.lp / 1e3;
  return { dp, lp, mass: DEN_FE * Math.PI * dp * dp / 4 * lp, mueff: Math.min(p.mur, 1 + 1.8 * lp / dp) };
}
function coilProps(p, c, pr) {
  const Lc = c.Lc / 1e3, Din = (p.dp + 2 * p.wall) / 1e3, Dout = c.Dout / 1e3, dw = c.dw / 1e3;
  const de = dw + 0.06e-3;
  const cd = Math.max((Dout - Din) / 2, de);
  const layers = cd / de, perLayer = Lc / de;
  const N = Math.max(1, layers * perLayer * 0.95);
  const rm = Din / 2 + cd / 2, Dm = 2 * rm;
  const len = N * 2 * Math.PI * rm, A = Math.PI * dw * dw / 4;
  const R = RHO_CU * len / A;
  const a = rm / 0.0254, b = Lc / 0.0254, t = cd / 0.0254;
  const L0 = 0.8 * a * a * N * N / (6 * a + 9 * b + 10 * t) * 1e-6;   // Wheeler multilayer
  const fill = Math.min(1, (pr.dp / Dm) ** 2), ovl = Math.min(pr.lp, Lc) / Lc;
  const dL = L0 * (pr.mueff - 1) * fill * ovl;
  return { Lc, Din, N, R, L0, dL, Hsat: p.Bsat / (MU0 * pr.mueff), Heff: N / Math.sqrt(Lc * Lc + Dm * Dm),
    sigma: 0.5 * (Lc + pr.lp) / 2, len, mcu: DEN_CU * len * A, layers };
}

// p.coils[k] = {Lc, Dout, dw}; x = {z0, trig[], cut[]} (mm)
function simulate(p, x, rec) {
  const pr = projProps(p), n = p.n;
  const cps = p.coils.slice(0, n).map(c => coilProps(p, c, pr));
  const C = p.C * 1e-6, V0 = p.V0, Rx = p.Resr / 1e3 + 0.01;
  const zc = [];
  for (let k = 0; k < n; k++) zc.push(k === 0 ? 0 : zc[k - 1] + cps[k - 1].Lc / 2 + p.gap / 1e3 + cps[k].Lc / 2);
  const st = cps.map((c, k) => ({ m: k === 0 ? 1 : 0, V: V0, I: 0, Ipk: 0, Eheat: 0, vIn: 0, vOut: null }));
  let z = x.z0 / 1e3, v = 0, t = 0;
  const m = pr.mass, dt = 1e-6, Vd = 0.8, Vcl = Math.max(2 * V0, 200);
  const tr = rec ? { t: [], v: [], z: [], I: zc.map(() => []) } : null;
  const push = () => { tr.t.push(t * 1e3); tr.v.push(v); tr.z.push(z * 1e3); for (let k = 0; k < n; k++) tr.I[k].push(st[k].I); };
  let step = 0;
  while (t < 0.25) {
    for (let k = 0; k < n; k++) {
      const s = st[k];
      if (s.m === 0 && z >= zc[k] - x.trig[k] / 1e3) { s.m = 1; s.vIn = v; }
      if (p.sw === 'igbt' && (s.m === 1 || s.m === 2) && z >= zc[k] + x.cut[k] / 1e3) s.m = 3;
    }
    let F = 0, active = false;
    for (let k = 0; k < n; k++) {
      const s = st[k], cp = cps[k];
      if (s.m === 0 || s.m === 4) continue;
      active = true;
      const u = z - zc[k], s2 = cp.sigma * cp.sigma;
      const f = Math.exp(-u * u / (2 * s2));
      const H = cp.Heff * s.I, sat = H > cp.Hsat ? cp.Hsat / H : 1;
      const L = cp.L0 + cp.dL * sat * f, dLdz = cp.dL * sat * f * (-u / s2);
      const Rt = cp.R + Rx, emf = s.I * v * dLdz;
      let dI;
      if (s.m === 1) { dI = (s.V - Rt * s.I - emf) / L; s.V -= s.I / C * dt; if (s.V <= 0) { s.V = 0; s.m = 2; } }
      else if (s.m === 2) dI = (-Vd - Rt * s.I - emf) / L;
      else dI = (-Vcl - Rt * s.I - emf) / L;
      s.I += dI * dt;
      if (s.I <= 0) { s.I = 0; if (s.m !== 1) { s.m = 4; s.vOut = v; } }
      if (s.I > s.Ipk) s.Ipk = s.I;
      s.Eheat += s.I * s.I * cp.R * dt;
      F += 0.5 * s.I * s.I * dLdz;
    }
    v += F / m * dt; z += v * dt; t += dt;
    if (tr && step % 20 === 0) push();
    step++;
    const pending = st.some(s => s.m === 0);
    if (!active && (!pending || v <= 0)) break;
    if (!active && pending) {      // coast to the next trigger
      let next = Infinity;
      for (let k = 0; k < n; k++) if (st[k].m === 0) next = Math.min(next, zc[k] - x.trig[k] / 1e3);
      if (next > z) { t += (next - z) / v; z = next; if (tr) push(); }
    }
  }
  if (tr && tr.t[tr.t.length - 1] !== t * 1e3) push();
  for (const s of st) if (s.vOut === null) s.vOut = v;
  const Es = n * 0.5 * C * V0 * V0;
  const Eused = st.reduce((a, s) => a + (s.m === 0 ? 0 : 0.5 * C * (V0 * V0 - s.V * s.V)), 0);
  const Ek = v > 0 ? 0.5 * m * v * v : 0;
  const dT = st.map((s, k) => s.Eheat / (cps[k].mcu * CP_CU));
  const Ltot = (zc[n - 1] + cps[n - 1].Lc / 2 + cps[0].Lc / 2) * 1e3;
  return { v, Ek, Es, Eused, eff: Ek / Es, effUsed: Eused > 0 ? Ek / Eused : 0, pr, cps, st, tr, dT, zc: zc.map(a => a * 1e3), Ltot };
}

// ---------- optimiser ----------
// sel: {z0, trig, cut, Lc, Dout, dw, lp}; K: constraints
function stageDims(p, K, sel, k) {
  const Din = p.dp + 2 * p.wall, LcHi = sel.Lc ? K.LcMax : p.coils[k].Lc, reach = (LcHi + p.lp) / 2;
  const d = [];
  if (k === 0 && sel.z0) d.push({ key: 'z0', k, lo: -(reach + 40), hi: 0 });
  if (k > 0 && sel.trig) d.push({ key: 'trig', k, lo: 0, hi: reach + 40 });
  if (p.sw === 'igbt' && sel.cut) d.push({ key: 'cut', k, lo: -reach, hi: LcHi / 2 });
  if (sel.Lc) d.push({ key: 'Lc', k, lo: K.LcMin, hi: K.LcMax });
  if (sel.Dout) d.push({ key: 'Dout', k, lo: Din + 2, hi: Math.max(Din + 3, K.DoutMax) });
  if (sel.dw) d.push({ key: 'dw', k, lo: K.dwMin, hi: K.dwMax });
  return d;
}
const clone = (p, x) => [{ ...p, coils: p.coils.map(c => ({ ...c })) }, { z0: x.z0, trig: x.trig.slice(), cut: x.cut.slice() }];
const clamp01 = u => Math.min(1, Math.max(0, u));
function getv(p, x, d) { return d.key === 'z0' ? x.z0 : d.key === 'trig' ? x.trig[d.k] : d.key === 'cut' ? x.cut[d.k] : p.coils[d.k][d.key]; }
function setv(p, x, d, v) { if (d.key === 'z0') x.z0 = v; else if (d.key === 'trig') x.trig[d.k] = v; else if (d.key === 'cut') x.cut[d.k] = v; else p.coils[d.k][d.key] = v; }
function applyU(p, x, dims, u) { const [q, y] = clone(p, x); dims.forEach((d, i) => setv(q, y, d, d.lo + clamp01(u[i]) * (d.hi - d.lo))); return [q, y]; }
function toU(p, x, dims) { return dims.map(d => clamp01((getv(p, x, d) - d.lo) / (d.hi - d.lo))); }
function score(p, x, nStages, Tmax) {
  const q = nStages ? { ...p, n: nStages } : p, r = simulate(q, x, false);
  let pen = 0; for (const dT of r.dT) if (dT > Tmax) pen += (dT - Tmax) * 0.002;
  return -r.Ek / r.Es + pen;      // = -(efficiency of the first nStages stages)
}
function* nelderMead(fn, x0, iters, scale) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const y = x0.slice(); y[i] += y[i] > 0.5 ? -scale : scale; S.push(y); }
  let F = S.map(fn), best = { x: S[0], f: F[0] };
  for (let it = 0; it < iters; it++) {
    const idx = F.map((f, i) => i).sort((a, b) => F[a] - F[b]);
    S = idx.map(i => S[i]); F = idx.map(i => F[i]);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const w = S[n], refl = c.map((cj, j) => clamp01(cj + (cj - w[j]))), fr = fn(refl);
    if (fr < F[0]) { const ex = c.map((cj, j) => clamp01(cj + 2 * (cj - w[j]))), fe = fn(ex); if (fe < fr) { S[n] = ex; F[n] = fe; } else { S[n] = refl; F[n] = fr; } }
    else if (fr < F[n - 1]) { S[n] = refl; F[n] = fr; }
    else {
      const co = c.map((cj, j) => cj + 0.5 * (w[j] - cj)), fc = fn(co);
      if (fc < F[n]) { S[n] = co; F[n] = fc; }
      else for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = fn(S[i]); }
    }
    const b = F.indexOf(Math.min(...F)); if (F[b] < best.f) best = { x: S[b].slice(), f: F[b] };
    yield best;
  }
  return best;
}
// Optimise stages one after another (each stage maximises the speed after it), then polish jointly.
function* greedy(p0, x0, K, sel, iterScale, tick) {
  let [p, x] = clone(p0, x0);
  for (let k = 0; k < p.n; k++) {
    if (k > 0) {   // start from the previous stage's design
      if (sel.Lc || sel.Dout || sel.dw) for (const key of ['Lc', 'Dout', 'dw']) if (sel[key]) p.coils[k][key] = p.coils[k - 1][key];
      if (sel.cut) x.cut[k] = x.cut[k - 1];
      if (sel.trig) x.trig[k] = (p.coils[k].Lc + p.lp) / 2 + 3;
    }
    const dims = stageDims(p, K, sel, k);
    if (dims.length) {
      const fn = u => { const [q, y] = applyU(p, x, dims, u); return score(q, y, k + 1, K.Tmax); };
      let u = toU(p, x, dims), f = fn(u);
      for (const [its, sc] of [[Math.round((40 + 20 * dims.length) * iterScale), 0.25], [Math.round((20 + 10 * dims.length) * iterScale), 0.07]]) {
        const g = nelderMead(fn, u, its, sc); let r;
        while (!(r = g.next()).done) yield;
        if (r.value.f < f) { f = r.value.f; u = r.value.x; }
      }
      [p, x] = applyU(p, x, dims, u);
    }
    tick();
  }
  return [p, x, score(p, x, 0, K.Tmax)];
}
function* polish(p0, x0, K, sel, iters) {
  let dims = [];
  for (let k = 0; k < p0.n; k++) dims = dims.concat(stageDims(p0, K, sel, k));
  if (!dims.length) return [p0, x0];
  const fn = u => { const [q, y] = applyU(p0, x0, dims, u); return score(q, y, 0, K.Tmax); };
  const u0 = toU(p0, x0, dims), f0 = fn(u0);
  const g = nelderMead(fn, u0, iters, 0.04); let r;
  while (!(r = g.next()).done) yield;
  return r.value.f < f0 ? applyU(p0, x0, dims, r.value.x) : [p0, x0];
}
// Full driver. onBest(p, x) is called when a better design is found; prog(fraction).
function* optimise(p0, x0, K, sel, onBest, prog) {
  const n = p0.n, G = sel.lp ? 7 : 0, polishIt = 60 + 15 * n;
  const total = (G + 1) * n + 4; let done = 0;
  const tick = () => { done++; prog(done / total); };
  let best = { f: score(p0, x0, 0, K.Tmax), p: p0, x: x0 };
  const consider = (p, x, f) => { if (f < best.f) { best = { f, p, x }; onBest(p, x, -f); } };
  let lp = p0.lp;
  if (sel.lp) {      // golden-section search on projectile length, each point fully re-designed
    const phi = (Math.sqrt(5) - 1) / 2, cache = new Map();
    const evalLp = function* (L) {
      if (cache.has(L)) return cache.get(L);
      const [p, x] = clone(p0, x0); p.lp = L;
      const r = yield* greedy(p, x, K, sel, 0.6, tick); consider(r[0], r[1], r[2]);
      cache.set(L, r[2]); return r[2];
    };
    let a = K.lpMin, b = K.lpMax, c = b - phi * (b - a), d = a + phi * (b - a);
    let fc = yield* evalLp(c), fd = yield* evalLp(d);
    for (let i = 2; i < G; i++) {
      if (fc < fd) { b = d; d = c; fd = fc; c = b - phi * (b - a); fc = yield* evalLp(c); }
      else { a = c; c = d; fc = fd; d = a + phi * (b - a); fd = yield* evalLp(d); }
    }
    lp = best.p.lp;
  }
  const [p1, x1] = clone(best.p === p0 ? p0 : best.p, best.p === p0 ? x0 : best.x); p1.lp = lp;
  const r = yield* greedy(p1, x1, K, sel, 1, tick); consider(r[0], r[1], r[2]);
  const [pp, xx] = yield* polish(best.p, best.x, K, sel, polishIt);
  consider(pp, xx, score(pp, xx, 0, K.Tmax));
  prog(1);
  return best;
}
if (typeof module !== 'undefined') module.exports = { simulate, optimise, CP_CU };
