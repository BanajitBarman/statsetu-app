// Statistical procedures on plain arrays. Every function returns raw numbers; no formatting here.
import * as D from './dist.js';

export const sum = a => { let s = 0, c = 0; for (const x of a) { const y = x - c, t = s + y; c = (t - s) - y; s = t; } return s; };
export const mean = a => a.length ? sum(a) / a.length : NaN;
export function ss(a) { const m = mean(a); let s = 0; for (const x of a) s += (x - m) ** 2; return s; }
export const variance = a => a.length > 1 ? ss(a) / (a.length - 1) : NaN;
export const sd = a => Math.sqrt(variance(a));
export const sorted = a => Float64Array.from(a).sort();
export function minmax(a) { let lo = Infinity, hi = -Infinity; for (const x of a) { if (x < lo) lo = x; if (x > hi) hi = x; } return [lo, hi]; }

/** Percentile by the (n+1)p weighted average definition. s must be sorted. */
export function quantile(s, p) {
  const n = s.length; if (!n) return NaN;
  const h = (n + 1) * p, k = Math.floor(h);
  if (k < 1) return s[0];
  if (k >= n) return s[n - 1];
  return s[k - 1] + (h - k) * (s[k] - s[k - 1]);
}
const midMedian = s => { const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
export const median = a => a.length ? midMedian(sorted(a)) : NaN;

export function describe(a, conf = 0.95) {
  const n = a.length, m = mean(a), v = variance(a), s = Math.sqrt(v);
  let m3 = 0, m4 = 0;
  for (const x of a) { const d = x - m; m3 += d ** 3; m4 += d ** 4; }
  const skew = n > 2 && s > 0 ? n * m3 / ((n - 1) * (n - 2) * s ** 3) : NaN;
  const kurt = n > 3 && s > 0 ? n * (n + 1) * m4 / ((n - 1) * (n - 2) * (n - 3) * v * v) - 3 * (n - 1) ** 2 / ((n - 2) * (n - 3)) : NaN;
  const seSkew = n > 2 ? Math.sqrt(6 * n * (n - 1) / ((n - 2) * (n + 1) * (n + 3))) : NaN;
  const seKurt = n > 3 ? 2 * seSkew * Math.sqrt((n * n - 1) / ((n - 3) * (n + 5))) : NaN;
  const so = sorted(a), se = s / Math.sqrt(n), tc = n > 1 ? D.tCrit(conf, n - 1) : NaN;
  return { n, mean: m, sum: sum(a), variance: v, sd: s, se, lo: m - tc * se, hi: m + tc * se, skew, seSkew, kurt, seKurt,
    min: n ? so[0] : NaN, max: n ? so[n - 1] : NaN, range: n ? so[n - 1] - so[0] : NaN, median: n ? midMedian(so) : NaN,
    q1: quantile(so, 0.25), q3: quantile(so, 0.75), sorted: so };
}

/** Box plot numbers: Tukey hinges, whiskers to the last point within 1.5 box lengths. */
export function boxStats(a) {
  const s = sorted(a), n = s.length, half = Math.floor((n + 1) / 2);
  const q1 = midMedian(s.slice(0, half)), q3 = midMedian(s.slice(n - half)), iqr = q3 - q1;
  const inside = s.filter(x => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
  return { n, q1, q3, median: midMedian(s), lo: inside[0], hi: inside[inside.length - 1],
    out: Array.from(s.filter(x => x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr)) };
}

/** Average ranks plus the sizes of tied groups. */
export function rank(a) {
  const idx = Array.from(a.keys()).sort((i, j) => a[i] - a[j]), r = new Array(a.length), ties = [];
  for (let i = 0; i < idx.length;) {
    let j = i; while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
    for (let k = i; k <= j; k++) r[idx[k]] = (i + j) / 2 + 1;
    if (j > i) ties.push(j - i + 1);
    i = j + 1;
  }
  return { ranks: r, ties };
}

const poly = (c, x) => c.reduceRight((s, k) => s * x + k, 0);
/** Shapiro-Wilk W, Royston (1995) approximation, 3 <= n <= 5000. */
export function shapiro(a) {
  const x = sorted(a), n = x.length;
  if (n < 3 || n > 5000 || x[0] === x[n - 1]) return { W: NaN, p: NaN, n };
  const w = new Array(n).fill(0);
  if (n === 3) { w[0] = -Math.SQRT1_2; w[2] = Math.SQRT1_2; } else {
    const m = Array.from({ length: n }, (_, i) => D.normInv((i + 1 - 0.375) / (n + 0.25)));
    const ssm = m.reduce((s, v) => s + v * v, 0), u = 1 / Math.sqrt(n);
    const an = m[n - 1] / Math.sqrt(ssm) + poly([0, 0.221157, -0.147981, -2.07119, 4.434685, -2.706056], u);
    let k = 1, phi;
    if (n > 5) {
      const an1 = m[n - 2] / Math.sqrt(ssm) + poly([0, 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u);
      phi = (ssm - 2 * m[n - 1] ** 2 - 2 * m[n - 2] ** 2) / (1 - 2 * an * an - 2 * an1 * an1);
      w[n - 2] = an1; w[1] = -an1; k = 2;
    } else phi = (ssm - 2 * m[n - 1] ** 2) / (1 - 2 * an * an);
    w[n - 1] = an; w[0] = -an;
    for (let i = k; i < n - k; i++) w[i] = m[i] / Math.sqrt(phi);
  }
  let b = 0; for (let i = 0; i < n; i++) b += w[i] * x[i];
  const W = Math.min(1, b * b / ss(x));
  if (n === 3) return { W, n, p: Math.max(0, 6 / Math.PI * (Math.asin(Math.sqrt(W)) - Math.asin(Math.sqrt(0.75)))) };
  let y = Math.log(1 - W), mu, sg;
  if (n <= 11) {
    const g = poly([-2.273, 0.459], n);
    if (y >= g) return { W, n, p: 0 };
    y = -Math.log(g - y);
    mu = poly([0.544, -0.39978, 0.025054, -6.714e-4], n); sg = Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n));
  } else {
    const l = Math.log(n);
    mu = poly([-1.5861, -0.31082, -0.083751, 0.0038915], l); sg = Math.exp(poly([-0.4803, -0.082676, 0.0030302], l));
  }
  return { W, n, p: D.normSf((y - mu) / sg) };
}

/* ---------- t tests ---------- */
export function tOne(a, mu = 0, conf = 0.95) {
  const n = a.length, m = mean(a), s = sd(a), se = s / Math.sqrt(n), df = n - 1, diff = m - mu, t = diff / se, c = D.tCrit(conf, df) * se;
  return { n, mean: m, sd: s, se, df, diff, t, p: D.tP2(t, df), lo: diff - c, hi: diff + c, d: diff / s };
}
export const tPaired = (a, b, conf = 0.95) => tOne(a.map((x, i) => x - b[i]), 0, conf);
/** Levene test centred on group means. */
export function levene(groups) {
  return anova1(groups.map(g => { const m = mean(g); return g.map(x => Math.abs(x - m)); }));
}
export function tInd(a, b, conf = 0.95) {
  const n1 = a.length, n2 = b.length, v1 = variance(a), v2 = variance(b), diff = mean(a) - mean(b);
  const mk = (se, df) => { const t = diff / se, c = D.tCrit(conf, df) * se; return { t, df, se, p: D.tP2(t, df), diff, lo: diff - c, hi: diff + c }; };
  const sp = Math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2)), e1 = v1 / n1, e2 = v2 / n2;
  return { levene: levene([a, b]), equal: mk(sp * Math.sqrt(1 / n1 + 1 / n2), n1 + n2 - 2),
    welch: mk(Math.sqrt(e1 + e2), (e1 + e2) ** 2 / (e1 * e1 / (n1 - 1) + e2 * e2 / (n2 - 1))), d: diff / sp };
}

/* ---------- ANOVA ---------- */
export function anova1(groups) {
  const all = groups.flat(), k = groups.length, n = all.length, gm = mean(all);
  const ssb = sum(groups.map(g => g.length * (mean(g) - gm) ** 2)), ssw = sum(groups.map(ss));
  const df1 = k - 1, df2 = n - k, msb = ssb / df1, msw = ssw / df2, F = msb / msw;
  return { ssb, ssw, sst: ssb + ssw, df1, df2, msb, msw, F, p: D.fSf(F, df1, df2), eta2: ssb / (ssb + ssw) };
}
export function anovaWelch(groups) {
  const k = groups.length, w = groups.map(g => g.length / variance(g)), W = sum(w), m = sum(groups.map((g, i) => w[i] * mean(g))) / W;
  const lam = sum(groups.map((g, i) => (1 - w[i] / W) ** 2 / (g.length - 1)));
  const F = sum(groups.map((g, i) => w[i] * (mean(g) - m) ** 2)) / (k - 1) / (1 + 2 * (k - 2) / (k * k - 1) * lam);
  const df2 = (k * k - 1) / (3 * lam);
  return { F, df1: k - 1, df2, p: D.fSf(F, k - 1, df2) };
}
/** Pairwise comparisons; method: tukey | bonferroni | gameshowell. */
export function postHoc(groups, method, conf = 0.95) {
  const k = groups.length, a = anova1(groups), nc = k * (k - 1) / 2, out = [];
  const crit = method === 'tukey' ? D.tukeyCrit(1 - conf, k, a.df2) / Math.SQRT2
    : method === 'bonferroni' ? D.tCrit(1 - (1 - conf) / nc, a.df2) : null;
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
    const g = groups[i], h = groups[j], diff = mean(g) - mean(h);
    let se = Math.sqrt(a.msw * (1 / g.length + 1 / h.length)), p, c = crit, df = a.df2;
    if (method === 'gameshowell') {
      const e = variance(g) / g.length, f = variance(h) / h.length;
      se = Math.sqrt(e + f); df = (e + f) ** 2 / (e * e / (g.length - 1) + f * f / (h.length - 1));
      p = D.tukeySf(Math.abs(diff / se) * Math.SQRT2, k, df); c = D.tukeyCrit(1 - conf, k, df) / Math.SQRT2;
    } else if (method === 'tukey') p = D.tukeySf(Math.abs(diff / se) * Math.SQRT2, k, df);
    else p = Math.min(1, D.tP2(diff / se, df) * nc);
    out.push({ i, j, diff, se, df, p, lo: diff - c * se, hi: diff + c * se });
  }
  return out;
}

/* ---------- least squares ---------- */
/** Householder QR least squares. X is an array of columns. Returns null if rank deficient. */
export function lstsq(cols, y) {
  const n = y.length, p = cols.length, A = cols.map(c => Float64Array.from(c)), b = Float64Array.from(y);
  const scale = A.map(c => { let s = 0; for (const v of c) s += v * v; return Math.sqrt(s); });
  if (scale.some(s => !(s > 0)) || n < p) return null;
  A.forEach((c, j) => { for (let i = 0; i < n; i++) c[i] /= scale[j]; });
  for (let k = 0; k < p; k++) {
    let nr = 0; for (let i = k; i < n; i++) nr += A[k][i] ** 2;
    nr = Math.sqrt(nr);
    if (nr < 1e-10) return null;
    const alpha = A[k][k] > 0 ? -nr : nr, v = A[k].slice(k); v[0] -= alpha;
    let vv = 0; for (const t of v) vv += t * t;
    const reflect = c => { let s = 0; for (let i = k; i < n; i++) s += v[i - k] * c[i]; s = vv ? 2 * s / vv : 0; for (let i = k; i < n; i++) c[i] -= s * v[i - k]; };
    for (let j = k; j < p; j++) reflect(A[j]);
    reflect(b);
  }
  const beta = new Array(p);
  for (let i = p - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < p; j++) s -= A[j][i] * beta[j]; beta[i] = s / A[i][i]; }
  let sse = 0; for (let i = p; i < n; i++) sse += b[i] * b[i];
  // (X'X)^-1 = R^-1 R^-T
  const Ri = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let c = 0; c < p; c++) for (let i = c; i >= 0; i--) {
    let s = i === c ? 1 : 0; for (let j = i + 1; j <= c; j++) s -= A[j][i] * Ri[j][c]; Ri[i][c] = s / A[i][i];
  }
  const inv = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => {
    let s = 0; for (let k = Math.max(i, j); k < p; k++) s += Ri[i][k] * Ri[j][k]; return s / (scale[i] * scale[j]);
  }));
  return { beta: beta.map((v, i) => v / scale[i]), sse, inv };
}

/** Multiple regression with intercept. xs is an array of predictor columns. */
export function linreg(xs, y, conf = 0.95) {
  const n = y.length, k = xs.length, df = n - k - 1;
  if (df < 1) return { error: 'There are too few complete cases for this many predictors.' };
  const mx = xs.map(mean), my = mean(y), cx = xs.map((x, j) => x.map(v => v - mx[j])), cy = y.map(v => v - my);
  const fit = lstsq(cx, cy);
  if (!fit) return { error: 'A predictor is constant or is an exact combination of the others. Remove it and run again.' };
  const sst = ss(y), sse = fit.sse, ssr = sst - sse, mse = sse / df, tc = D.tCrit(conf, df), sy = sd(y);
  const b0 = my - sum(fit.beta.map((b, j) => b * mx[j]));
  let v0 = 1 / n; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) v0 += mx[i] * mx[j] * fit.inv[i][j];
  const mk = (b, se, beta, vif) => { const t = b / se; return { b, se, beta, t, p: D.tP2(t, df), lo: b - tc * se, hi: b + tc * se, vif }; };
  const coef = [mk(b0, Math.sqrt(mse * v0), NaN, NaN), ...fit.beta.map((b, j) =>
    mk(b, Math.sqrt(mse * fit.inv[j][j]), b * sd(xs[j]) / sy, fit.inv[j][j] * ss(xs[j])))];
  const pred = y.map((_, i) => b0 + sum(fit.beta.map((b, j) => b * xs[j][i]))), resid = y.map((v, i) => v - pred[i]);
  let dw = 0; for (let i = 1; i < n; i++) dw += (resid[i] - resid[i - 1]) ** 2;
  const F = ssr / k / mse, r2 = ssr / sst;
  return { n, k, df, coef, ssr, sse, sst, mse, F, p: D.fSf(F, k, df), r2, adjR2: 1 - (1 - r2) * (n - 1) / df, see: Math.sqrt(mse), dw: dw / sse, pred, resid };
}

/** Full factorial univariate GLM with Type III sums of squares.
 *  factors: arrays of level indices; levels: counts; covs: numeric columns. */
export function glm(y, factors, levels, covs = []) {
  const n = y.length, f = factors.length, terms = [];
  const code = (j, l) => factors[j].map(v => v === l ? 1 : v === levels[j] - 1 ? -1 : 0);
  for (let mask = 1; mask < 1 << f; mask++) {
    let cols = [new Array(n).fill(1)], which = [];
    for (let j = 0; j < f; j++) if (mask >> j & 1) {
      which.push(j);
      const next = [];
      for (const c of cols) for (let l = 0; l < levels[j] - 1; l++) { const d = code(j, l); next.push(c.map((v, i) => v * d[i])); }
      cols = next;
    }
    terms.push({ which, cols });
  }
  terms.sort((a, b) => a.which.length - b.which.length);
  const all = [{ intercept: true, cols: [new Array(n).fill(1)] }, ...covs.map((c, i) => ({ cov: i, cols: [c] })), ...terms];
  const full = lstsq(all.flatMap(t => t.cols), y);
  if (!full) return { error: 'The model cannot be estimated. Some combinations of factor levels have no cases, or a covariate is redundant.' };
  const p = all.reduce((s, t) => s + t.cols.length, 0), dfe = n - p;
  if (dfe < 1) return { error: 'There are too few cases for the full factorial model.' };
  const mse = full.sse / dfe, sst = ss(y);
  const mk = (s, df) => { const F = s / df / mse; return { ss: s, df, ms: s / df, F, p: D.fSf(F, df, dfe), eta: s / (s + full.sse) }; };
  const effects = all.map(t => {
    const rest = all.filter(o => o !== t).flatMap(o => o.cols), r = rest.length ? lstsq(rest, y).sse : sum(y.map(v => v * v));
    return { ...t, cols: undefined, ...mk(r - full.sse, t.cols.length) };
  });
  return { n, effects, model: mk(sst - full.sse, p - 1), sse: full.sse, dfe, mse, sst, total: sum(y.map(v => v * v)), r2: 1 - full.sse / sst, adjR2: 1 - mse / (sst / (n - 1)) };
}

/** Binary logistic regression by Newton-Raphson; y holds 0/1. */
export function logistic(xs, y, conf = 0.95) {
  const n = y.length, k = xs.length;
  if (n <= k + 1) return { error: 'There are too few complete cases for this many predictors.' };
  const mx = xs.map(mean), sx = xs.map(sd);
  if (sx.some(s => !(s > 0))) return { error: 'A predictor has the same value for every case. Remove it and run again.' };
  const X = [new Array(n).fill(1), ...xs.map((x, j) => x.map(v => (v - mx[j]) / sx[j]))];
  let b = new Array(k + 1).fill(0), ll = -Infinity, fit, iter = 0, converged = false, mu;
  const loglik = b => { let s = 0; mu = y.map((yi, i) => { let e = 0; for (let j = 0; j <= k; j++) e += X[j][i] * b[j]; s -= Math.log1p(Math.exp(yi ? -e : e)); return 1 / (1 + Math.exp(-e)); }); return s; };
  ll = loglik(b);
  for (iter = 1; iter <= 50; iter++) {
    const w = mu.map(m => Math.sqrt(Math.max(m * (1 - m), 1e-300)));
    fit = lstsq(X.map(c => c.map((v, i) => v * w[i])), y.map((v, i) => (v - mu[i]) / w[i]));
    if (!fit) return { error: ll > -1e-4 * n ? SEP : 'A predictor is an exact combination of the others. Remove it and run again.' };
    let step = 1, nb, nl;
    do { nb = b.map((v, j) => v + step * fit.beta[j]); nl = loglik(nb); step /= 2; } while (nl < ll - 1e-9 && step > 1e-6);
    const done = Math.abs(nl - ll) < 1e-10 * (Math.abs(nl) + 1e-3) && fit.beta.every(d => Math.abs(d) < 1e-7);
    b = nb; ll = nl;
    if (b.some((v, j) => j && Math.abs(v) > 30) || ll > -1e-6 * n) return { error: SEP };
    if (done) { converged = true; break; }
  }
  if (!converged) return { error: SEP };
  const V = fit.inv, zc = D.normInv(1 - (1 - conf) / 2), a = [1, ...sx];
  const b0 = b[0] - sum(xs.map((_, j) => b[j + 1] * mx[j] / sx[j]));
  const g = [1, ...mx.map((m, j) => -m / sx[j])];
  let v0 = 0; for (let i = 0; i <= k; i++) for (let j = 0; j <= k; j++) v0 += g[i] * g[j] * V[i][j];
  const mk = (b, se) => { const wald = (b / se) ** 2; return { b, se, wald, p: D.normP2(b / se), exp: Math.exp(b), lo: Math.exp(b - zc * se), hi: Math.exp(b + zc * se) }; };
  const coef = [mk(b0, Math.sqrt(v0)), ...xs.map((_, j) => mk(b[j + 1] / a[j + 1], Math.sqrt(V[j + 1][j + 1]) / a[j + 1]))];
  const n1 = sum(y), ll0 = n1 * Math.log(n1 / n) + (n - n1) * Math.log(1 - n1 / n), chi2 = 2 * (ll - ll0), cs = 1 - Math.exp(-chi2 / n);
  const table = [[0, 0], [0, 0]]; y.forEach((v, i) => table[v][mu[i] >= 0.5 ? 1 : 0]++);
  return { n, iter, coef, ll, m2ll: -2 * ll, chi2, df: k, p: D.chi2Sf(chi2, k), coxSnell: cs, nagelkerke: cs / (1 - Math.exp(2 * ll0 / n)), table, prob: mu };
}
const SEP = 'The outcome is predicted perfectly, or almost perfectly, so the coefficients have no finite estimate. Remove or combine predictors.';

/* ---------- correlation ---------- */
export function pearson(x, y) {
  const n = x.length, mx = mean(x), my = mean(y); let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sx += a * a; sy += b * b; }
  const r = n > 1 && sx > 0 && sy > 0 ? Math.max(-1, Math.min(1, sxy / Math.sqrt(sx * sy))) : NaN;
  return { r, n, p: n > 2 ? D.tP2(r * Math.sqrt((n - 2) / (1 - r * r)), n - 2) : NaN };
}
export const spearman = (x, y) => pearson(rank(x).ranks, rank(y).ranks);
export function kendall(x, y) {
  const n = x.length; let s = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) s += Math.sign(x[i] - x[j]) * Math.sign(y[i] - y[j]);
  const T = t => [sum(t.map(v => v * (v - 1) / 2)), sum(t.map(v => v * (v - 1) * (v - 2))), sum(t.map(v => v * (v - 1) * (2 * v + 5)))];
  const [xt, x0, x1] = T(rank(x).ties), [yt, y0, y1] = T(rank(y).ties), m = n * (n - 1), tot = m / 2;
  const r = s / Math.sqrt((tot - xt) * (tot - yt));
  const v = (m * (2 * n + 5) - x1 - y1) / 18 + 2 * xt * yt / m + (n > 2 ? x0 * y0 / (9 * m * (n - 2)) : 0);
  return { r, n, p: Number.isFinite(r) ? D.normP2(s / Math.sqrt(v)) : NaN };
}

/* ---------- contingency tables ---------- */
export function crosstab(O) {
  const R = O.map(sum), C = O[0].map((_, j) => sum(O.map(r => r[j]))), N = sum(R), E = R.map(r => C.map(c => r * c / N));
  const df = (R.length - 1) * (C.length - 1); let x2 = 0, g2 = 0, low = 0, yates = 0, minE = Infinity;
  O.forEach((row, i) => row.forEach((o, j) => {
    const e = E[i][j]; x2 += (o - e) ** 2 / e; if (o) g2 += 2 * o * Math.log(o / e); if (e < 5) low++; minE = Math.min(minE, e);
    yates += Math.max(0, Math.abs(o - e) - 0.5) ** 2 / e;
  }));
  const out = { R, C, N, E, df, x2, p: df ? D.chi2Sf(x2, df) : NaN, g2, pg: df ? D.chi2Sf(g2, df) : NaN, low, cells: R.length * C.length, minE,
    v: Math.sqrt(x2 / (N * Math.min(R.length - 1, C.length - 1))) };
  if (R.length === 2 && C.length === 2) {
    out.yates = yates; out.pYates = D.chi2Sf(yates, 1);
    out.phi = (O[0][0] * O[1][1] - O[0][1] * O[1][0]) / Math.sqrt(R[0] * R[1] * C[0] * C[1]);
    out.or = O[0][0] * O[1][1] / (O[0][1] * O[1][0]);
    out.fisher = fisher(O, R, C, N);
  }
  return out;
}
function fisher(O, R, C, N) {
  const lf = n => D.lgamma(n + 1), k = lf(R[0]) + lf(R[1]) + lf(C[0]) + lf(C[1]) - lf(N);
  const pr = a => Math.exp(k - lf(a) - lf(R[0] - a) - lf(C[0] - a) - lf(N - R[0] - C[0] + a));
  const p0 = pr(O[0][0]); let p = 0;
  for (let a = Math.max(0, R[0] + C[0] - N); a <= Math.min(R[0], C[0]); a++) { const q = pr(a); if (q <= p0 * (1 + 1e-7)) p += q; }
  return Math.min(1, p);
}

/* ---------- nonparametric ---------- */
export function mannWhitney(a, b) {
  const n1 = a.length, n2 = b.length, N = n1 + n2, { ranks, ties } = rank([...a, ...b]);
  const R1 = sum(ranks.slice(0, n1)), R2 = N * (N + 1) / 2 - R1, U1 = R1 - n1 * (n1 + 1) / 2, U = Math.min(U1, n1 * n2 - U1);
  const v = n1 * n2 / 12 * (N + 1 - sum(ties.map(t => t ** 3 - t)) / (N * (N - 1))), z = (U - n1 * n2 / 2) / Math.sqrt(v);
  let exact = null;
  if (!ties.length && n1 * n2 <= 2500) {
    // ways[i][u]: number of subsets of size i of the ranks seen so far with statistic u
    const M = n1 * n2, ways = Array.from({ length: n1 + 1 }, () => new Float64Array(M + 1)); ways[0][0] = 1;
    for (let r = 1; r <= N; r++) for (let i = Math.min(n1, r); i >= 1; i--) {
      const add = r - i; if (add > n2) continue;
      for (let u = M; u >= add; u--) ways[i][u] += ways[i - 1][u - add];
    }
    let t = 0, c = 0; ways[n1].forEach((w, u) => { t += w; if (u <= U) c += w; }); exact = Math.min(1, 2 * c / t);
  }
  return { n1, n2, R1, R2, U, z, p: D.normP2(z), exact, r: Math.abs(z) / Math.sqrt(N) };
}
export function wilcoxon(a, b) {
  const d = b.map((v, i) => v - a[i]), nz = d.filter(x => x !== 0), n = nz.length, { ranks, ties } = rank(nz.map(Math.abs));
  const pos = sum(ranks.filter((_, i) => nz[i] > 0)), neg = sum(ranks.filter((_, i) => nz[i] < 0));
  const z = (Math.min(pos, neg) - n * (n + 1) / 4) / Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - sum(ties.map(t => t ** 3 - t)) / 48);
  return { n, nPos: nz.filter(x => x > 0).length, nNeg: nz.filter(x => x < 0).length, nTie: d.length - n, pos, neg, z, p: D.normP2(z), r: Math.abs(z) / Math.sqrt(n) };
}
export function kruskal(groups) {
  const N = sum(groups.map(g => g.length)), { ranks, ties } = rank(groups.flat()); let at = 0;
  const R = groups.map(g => sum(ranks.slice(at, at += g.length)));
  const H = (12 / (N * (N + 1)) * sum(R.map((r, i) => r * r / groups[i].length)) - 3 * (N + 1)) / (1 - sum(ties.map(t => t ** 3 - t)) / (N ** 3 - N));
  return { H, df: groups.length - 1, p: D.chi2Sf(H, groups.length - 1), meanRanks: R.map((r, i) => r / groups[i].length), N, eps2: H / (N - 1) };
}
export function friedman(cols) {
  const k = cols.length, n = cols[0].length, R = new Array(k).fill(0); let T = 0;
  for (let i = 0; i < n; i++) { const { ranks, ties } = rank(cols.map(c => c[i])); ranks.forEach((r, j) => R[j] += r); T += sum(ties.map(t => t ** 3 - t)); }
  const x2 = (12 / (n * k * (k + 1)) * sum(R.map(r => r * r)) - 3 * n * (k + 1)) / (1 - T / (n * k * (k * k - 1)));
  return { x2, df: k - 1, p: D.chi2Sf(x2, k - 1), meanRanks: R.map(r => r / n), n, W: x2 / (n * (k - 1)) };
}

/* ---------- scale reliability ---------- */
export function cronbach(items) {
  const k = items.length, tot = items[0].map((_, i) => sum(items.map(c => c[i]))), v = items.map(variance);
  const alpha = (v, t, k) => k > 1 ? k / (k - 1) * (1 - sum(v) / variance(t)) : NaN;
  return { k, n: tot.length, alpha: alpha(v, tot, k), mean: mean(tot), sd: sd(tot), items: items.map((c, j) => {
    const rest = tot.map((t, i) => t - c[i]);
    return { mean: mean(c), sd: sd(c), rest: pearson(c, rest).r, alphaIf: alpha(v.filter((_, i) => i !== j), rest, k - 1) };
  }) };
}
