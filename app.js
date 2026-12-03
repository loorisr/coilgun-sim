{
const $ = id => document.getElementById(id);
const P = { V0: 300, C: 1000, Resr: 50, n: 3, gap: 5, sw: 'igbt', wall: 1, dp: 8, lp: 30, mur: 500, Bsat: 1.6, coils: Array.from({ length: 8 }, () => ({ Lc: 30, Dout: 30, dw: 1.0 })) };
const K = { DoutMax: 40, LcMin: 10, LcMax: 60, dwMin: 0.4, dwMax: 2, lpMin: 10, lpMax: 60, Tmax: 60 };
const KF = [['DoutMax', 'Ø extérieur max des bobines', 'mm', 12, 100, 1], ['LcMin', 'Longueur de bobine min', 'mm', 5, 80, 1], ['LcMax', 'Longueur de bobine max', 'mm', 5, 120, 1], ['dwMin', 'Ø de fil min', 'mm', 0.2, 3, 0.05], ['dwMax', 'Ø de fil max', 'mm', 0.2, 3, 0.05], ['lpMin', 'Longueur de projectile min', 'mm', 5, 100, 1], ['lpMax', 'Longueur de projectile max', 'mm', 5, 120, 1], ['Tmax', 'Échauffement max du fil par tir', '°C', 5, 300, 5]];
const X = { z0: -35, trig: [0, 40, 40, 40, 40, 40, 40, 40], cut: [-5, -5, -5, -5, -5, -5, -5, -5] };
const F = [
  ['Alimentation', [['V0', 'Tension de charge', 'V', 50, 450, 5], ['C', 'Capacité par étage', 'µF', 100, 4700, 50], ['Resr', 'Résistance série (ESR + câblage)', 'mΩ', 5, 500, 5], ['n', "Nombre d'étages", '', 1, 8, 1]]],
  ['Tube et projectile (acier doux)', [['dp', 'Diamètre du projectile', 'mm', 3, 20, 0.5], ['lp', 'Longueur du projectile', 'mm', 5, 120, 1], ['wall', 'Épaisseur du tube', 'mm', 0.5, 3, 0.1], ['gap', 'Écart entre bobines', 'mm', 0, 60, 1], ['Bsat', 'Induction de saturation', 'T', 1.0, 2.1, 0.05]]]
];
const fmt = (v, d = 1) => Number.isFinite(v) ? v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';
const awg = d => Math.round(36 - 39 * Math.log(d / 0.127) / Math.log(92));

$('form').innerHTML = F.map(([g, fs]) => `<fieldset><legend>${g}</legend>${fs.map(([k, l, u, lo, hi, st]) =>
  `<div class="f"><label for="n_${k}">${l}${u ? ' (' + u + ')' : ''}</label><input type="number" id="n_${k}" min="${lo}" max="${hi}" step="${st}"><input type="range" id="r_${k}" min="${lo}" max="${hi}" step="${st}" aria-label="${l}"></div>`).join('')}
  ${g === 'Alimentation' ? `<div class="f"><label for="sw">Commutateur</label><select id="sw"><option value="igbt">IGBT (coupure)</option><option value="scr">Thyristor</option></select><small>L'IGBT coupe le courant avant le rappel ; le thyristor laisse la bobine se vider.</small></div>` : ''}
</fieldset>`).join('');
$('cons').innerHTML = KF.map(([k, l, u, lo, hi, st]) => `<div class="f"><label for="k_${k}">${l} (${u})</label><input type="number" id="k_${k}" min="${lo}" max="${hi}" step="${st}" value="${K[k]}"></div>`).join('');
for (const [k] of KF) $('k_' + k).addEventListener('input', e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { K[k] = v; if (k === 'Tmax') schedule(); } });
for (const r of document.querySelectorAll('input[name=mode]')) r.addEventListener('change', () => { $('optChk').hidden = r.value === 'all' ? r.checked : !r.checked; });
const keys = F.flatMap(([, fs]) => fs.map(f => f[0]));
const RANGE = Object.fromEntries(F.flatMap(([, fs]) => fs.map(f => [f[0], [f[3], f[4]]])));
const syncIn = () => { for (const k of keys) { $('n_' + k).value = +(+P[k]).toFixed(2); $('r_' + k).value = P[k]; } $('sw').value = P.sw; };
for (const k of keys) for (const pre of ['n_', 'r_']) $(pre + k).addEventListener('input', e => {
  let v = parseFloat(e.target.value); if (!Number.isFinite(v)) return;
  const [lo, hi] = RANGE[k]; v = Math.min(hi, Math.max(lo, k === 'n' ? Math.round(v) : v));
  P[k] = v; if (pre === 'r_') $('n_' + k).value = v; else $('r_' + k).value = v; schedule();
});
for (const k of keys) $('n_' + k).addEventListener('change', syncIn);
$('sw').addEventListener('change', e => { P.sw = e.target.value; schedule(); });

const OPT = [['z0', 'Position de départ'], ['trig', 'Déclenchements'], ['cut', 'Coupures IGBT'], ['dw', 'Diamètre du fil'], ['Dout', 'Diamètre des bobines'], ['Lc', 'Longueur des bobines'], ['lp', 'Longueur du projectile']];
$('optChk').innerHTML = OPT.map(([k, l]) => `<label class="chk"><input type="checkbox" id="o_${k}"${k === 'lp' || k === 'Lc' ? '' : ' checked'}>${l}</label>`).join('');

let R = null, timer = null;
function schedule() { clearTimeout(timer); timer = setTimeout(update, 60); }

function update() {
  const Din = P.dp + 2 * P.wall;
  for (const c of P.coils) if (c.Dout < Din + 1) c.Dout = Din + 1;
  R = simulate(P, X, true);
  const pr = R.pr, Tmax = K.Tmax, cu = R.cps.reduce((a, c) => a + c.mcu, 0);
  $('res').innerHTML = [
    ['Vitesse de sortie', fmt(R.v, 1) + ' m/s', 1], ['Énergie cinétique', fmt(R.Ek, 2) + ' J', 1],
    ['Rendement (stockée)', fmt(R.eff * 100, 2) + ' %'], ['Énergie stockée', fmt(R.Es, 0) + ' J'],
    ['Rendement (consommée)', fmt(R.effUsed * 100, 2) + ' %']
  ].map(([l, v, h]) => `<div class="k${h ? ' hi' : ''}"><b>${v}</b><span>${l}</span></div>`).join('');
  $('geo').textContent = `Projectile ${fmt(pr.mass * 1e3, 1)} g · µ effective ${fmt(pr.mueff, 1)} · longueur des bobines ${fmt(R.Ltot, 0)} mm · cuivre ${fmt(cu * 1e3, 0)} g · Ø intérieur ${fmt(Din, 1)} mm`;
  const half = k => (P.coils[k].Lc + P.lp) / 2, ig = P.sw === 'igbt';
  const inp = (attr, k, val, l, st = 0.5) => `<input type="number" step="${st}" ${attr}="${k}" value="${(+val).toFixed(st < 0.1 ? 2 : 1)}" aria-label="${l} étage ${k + 1}">`;
  $('stages').innerHTML = `<thead><tr><th>Étage</th><th>Capteur (mm)</th>${ig ? '<th>Coupure (mm)</th>' : ''}<th>Longueur (mm)</th><th>Ø ext. (mm)</th><th>Ø fil (mm)</th><th>Bobinage</th><th>R (mΩ)</th><th>L vide → plein (µH)</th><th>v sortie (m/s)</th><th>Gain (J)</th><th>I crête (A)</th><th>Échauff. (°C)</th></tr></thead><tbody>` +
    R.st.map((s, k) => {
      const c = P.coils[k], cp = R.cps[k], t = k === 0 ? -X.z0 : X.trig[k], gain = 0.5 * pr.mass * (s.vOut ** 2 - s.vIn ** 2);
      return `<tr><td>${k + 1}${k === 0 ? ' (départ)' : ''}</td><td>${inp('data-t', k, t - half(k), 'Capteur')}</td>` + (ig ? `<td>${inp('data-c', k, X.cut[k], 'Coupure')}</td>` : '') +
        `<td>${inp('data-lc', k, c.Lc, 'Longueur', 1)}</td><td>${inp('data-do', k, c.Dout, 'Diamètre extérieur')}</td><td>${inp('data-dw', k, c.dw, 'Diamètre du fil', 0.05)}</td>` +
        `<td>${Math.round(cp.N)} sp. · ${fmt(cp.layers, 1)} c. · AWG ${awg(c.dw)}</td><td class="num">${fmt(cp.R * 1e3, 0)}</td><td class="num">${fmt(cp.L0 * 1e6, 0)} → ${fmt((cp.L0 + cp.dL) * 1e6, 0)}</td>` +
        `<td class="num">${s.m === 0 ? 'non déclenché' : fmt(s.vOut, 1)}</td><td class="num">${fmt(gain, 2)}</td><td class="num">${fmt(s.Ipk, 0)}</td><td class="num${R.dT[k] > Tmax ? ' warn' : ''}">${fmt(R.dT[k], 1)}</td></tr>`;
    }).join('') + '</tbody>';
  drawBarrel(null); drawCharts();
}
$('stages').addEventListener('change', e => {
  const ds = e.target.dataset, v = parseFloat(e.target.value); if (!Number.isFinite(v)) return;
  if (ds.t) { const k = +ds.t, half = (P.coils[k].Lc + P.lp) / 2; if (k === 0) X.z0 = -(v + half); else X.trig[k] = v + half; }
  if (ds.c) X.cut[+ds.c] = v;
  if (ds.lc) P.coils[+ds.lc].Lc = Math.max(3, v);
  if (ds.do) P.coils[+ds.do].Dout = v;
  if (ds.dw) P.coils[+ds.dw].dw = Math.max(0.1, v);
  update();
});

$('copy1').addEventListener('click', () => { for (let k = 1; k < 8; k++) { P.coils[k] = { ...P.coils[0] }; X.cut[k] = X.cut[0]; } update(); });
// ---------- drawing ----------
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function drawBarrel(zp) {
  const s = $('barrel'), W = s.clientWidth, H = s.clientHeight; if (!R || !W) return;
  const zc = R.zc, Lc = k => P.coils[k].Lc, last = zc.length - 1, lo = Math.min(X.z0 - P.lp, zc[0] - Lc(0)) - 5, hi = zc[last] + Lc(last) + P.lp;
  const Dmax = Math.max(...P.coils.slice(0, P.n).map(c => c.Dout));
  const sx = z => 16 + (z - lo) / (hi - lo) * (W - 32), sc = (W - 32) / (hi - lo);
  const cy = H / 2, rIn = Math.min(H * 0.12, (P.dp / 2 + P.wall) * sc * 1.4 + 6), rMax = Math.min(H * 0.42, rIn * Dmax / (P.dp + 2 * P.wall));
  const z = zp ?? X.z0, pw = Math.max(6, P.lp * sc), ph = rIn * 1.4 * P.dp / (P.dp + 2 * P.wall);
  let g = `<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="${css('--cu')}"/><path d="M0 6L6 0" stroke="#000" stroke-opacity=".18"/></pattern></defs>`;
  g += `<rect x="${sx(lo)}" y="${cy - rIn}" width="${sx(hi) - sx(lo)}" height="${2 * rIn}" fill="none" stroke="${css('--mut')}" stroke-width="1.5"/>`;
  zc.forEach((c, k) => {
    const x0 = sx(c - Lc(k) / 2), w = Lc(k) * sc, on = R.st[k].m !== 0, rOut = rIn + (rMax - rIn) * (P.coils[k].Dout - P.dp - 2 * P.wall) / (Dmax - P.dp - 2 * P.wall || 1);
    g += `<rect x="${x0}" y="${cy - rOut}" width="${w}" height="${rOut - rIn}" fill="url(#hatch)" rx="2" opacity="${on ? 1 : .35}"/><rect x="${x0}" y="${cy + rIn}" width="${w}" height="${rOut - rIn}" fill="url(#hatch)" rx="2" opacity="${on ? 1 : .35}"/>`;
    g += `<text x="${x0 + w / 2}" y="${Math.max(14, cy - rOut - 6)}" text-anchor="middle" font-size="13" fill="${css('--mut')}">${k + 1}</text>`;
    const tz = k === 0 ? X.z0 : c - X.trig[k];
    g += `<line x1="${sx(tz + P.lp / 2)}" x2="${sx(tz + P.lp / 2)}" y1="${cy + rMax + 4}" y2="${cy + rMax + 14}" stroke="${css('--st')}" stroke-width="2"/>`;
  });
  g += `<rect x="${sx(z) - pw / 2}" y="${cy - ph / 2}" width="${pw}" height="${ph}" rx="${ph / 4}" fill="${css('--ink')}"/>`;
  s.innerHTML = g;
}
function chart(s, xs, series, yLabel) {
  const W = s.clientWidth, H = s.clientHeight; if (!W || !xs.length) return;
  const m = { l: 46, r: 12, t: 14, b: 30 }, small = W < 520;
  const xmax = xs[xs.length - 1] || 1; let ymax = 0, ymin = 0;
  for (const se of series) for (const y of se.y) { if (y > ymax) ymax = y; if (y < ymin) ymin = y; }
  ymax = ymax * 1.08 || 1;
  const X_ = x => m.l + x / xmax * (W - m.l - m.r), Y_ = y => H - m.b - (y - ymin) / (ymax - ymin) * (H - m.t - m.b);
  const tick = (a, n) => { const st = Math.pow(10, Math.floor(Math.log10(a / n))), f = [1, 2, 5, 10].find(f => a / (st * f) <= n); return st * f; };
  let g = '';
  const ty = tick(ymax - ymin, small ? 4 : 6);
  for (let y = Math.ceil(ymin / ty) * ty; y <= ymax; y += ty) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y_(y)}" y2="${Y_(y)}" stroke="${css('--line')}"/><text x="${m.l - 6}" y="${Y_(y) + 4}" text-anchor="end" font-size="12" fill="${css('--mut')}">${+y.toFixed(1)}</text>`;
  const tx = tick(xmax, small ? 4 : 8);
  for (let x = 0; x <= xmax; x += tx) g += `<text x="${X_(x)}" y="${H - 10}" text-anchor="middle" font-size="12" fill="${css('--mut')}">${+x.toFixed(1)}</text>`;
  series.forEach(se => {
    let d = ''; const step = Math.max(1, Math.floor(xs.length / 900));
    for (let i = 0; i < xs.length; i += step) d += (i ? 'L' : 'M') + X_(xs[i]).toFixed(1) + ' ' + Y_(se.y[i]).toFixed(1);
    g += `<path d="${d}" fill="none" stroke="${se.c}" stroke-width="2"/>`;
  });
  s.innerHTML = g;
}
function drawCharts() {
  if (!R) return; const tr = R.tr;
  chart($('cv'), tr.t, [{ y: tr.v, c: css('--cu') }]);
  const cols = [css('--st'), css('--cu'), css('--ink'), css('--mut')];
  chart($('ci'), tr.t, tr.I.map((y, k) => ({ y, c: cols[k % 4] })));
}
const ro = new ResizeObserver(() => { drawBarrel(null); drawCharts(); });
ro.observe($('barrelBox')); ro.observe($('cv').parentNode);
const mq = matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener?.('change', () => update());
new MutationObserver(() => update()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

let anim = null;
$('play').addEventListener('click', () => {
  if (!R) return; cancelAnimationFrame(anim);
  const tr = R.tr, T = tr.t[tr.t.length - 1], t0 = performance.now(), dur = 2500;
  const fr = now => {
    const tt = Math.min(1, (now - t0) / dur) * T; let i = tr.t.findIndex(v => v >= tt); if (i < 0) i = tr.t.length - 1;
    drawBarrel(tr.z[i]); if (tt < T) anim = requestAnimationFrame(fr);
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) drawBarrel(tr.z[tr.z.length - 1]); else anim = requestAnimationFrame(fr);
});

// ---------- optimiser ----------
let running = false;
$('stop').addEventListener('click', () => { running = false; });
$('run').addEventListener('click', () => {
  const all = document.querySelector('input[name=mode]:checked').value === 'all';
  const sel = Object.fromEntries(OPT.map(([k]) => [k, all || $('o_' + k).checked]));
  if (!Object.values(sel).some(Boolean)) { $('optMsg').textContent = 'Cochez au moins un paramètre.'; return; }
  if (K.LcMin > K.LcMax || K.dwMin > K.dwMax || K.lpMin > K.lpMax) { $('optMsg').textContent = 'Une contrainte min dépasse son max.'; return; }
  const startEff = R ? R.eff : 0;
  let bestEff = startEff;
  const g = optimise(P, X, K, sel, (p, x, eff) => {
    bestEff = eff; Object.assign(P, p); P.coils = p.coils.map(c => ({ ...c })); X.z0 = x.z0; X.trig = x.trig.slice(); X.cut = x.cut.slice();
  }, f => { $('prog').style.width = (f * 100).toFixed(0) + '%'; });
  running = true; $('run').disabled = true; $('stop').disabled = false; $('prog').style.width = '0%';
  let shown = -1;
  const slice = () => {
    const t0 = performance.now(); let fin = false;
    while (running && performance.now() - t0 < 50) if (g.next().done) { fin = true; break; }
    if (bestEff !== shown) { shown = bestEff; syncIn(); update(); }
    $('optMsg').textContent = `Rendement ${fmt(R.eff * 100, 2)} % (départ ${fmt(startEff * 100, 2)} %)${fin || !running ? ' — terminé' : '…'}`;
    if (running && !fin) setTimeout(slice, 0); else { running = false; $('run').disabled = false; $('stop').disabled = true; syncIn(); update(); }
  };
  slice();
});
syncIn(); update();
}
