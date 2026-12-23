// Probability distributions, written from the standard definitions.
const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function lgamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = LG[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LG[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularised incomplete gamma; returns [P, Q]. */
function gammaPQ(a, x) {
  if (!(x > 0)) return [0, 1];
  if (x === Infinity) return [1, 0];
  const pre = Math.exp(a * Math.log(x) - x - lgamma(a));
  if (x < a + 1) {
    let sum = 1 / a, term = sum, n = a;
    for (let i = 0; i < 100000; i++) {
      n++; term *= x / n; sum += term;
      if (term < sum * 1e-17) break;
    }
    const p = Math.min(1, sum * pre);
    return [p, 1 - p];
  }
  const tiny = 1e-300;
  let b = x + 1 - a, c = 1 / tiny, d = 1 / b, h = d;
  for (let i = 1; i < 100000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  const q = Math.min(1, pre * h);
  return [1 - q, q];
}

/** Regularised incomplete beta I_x(a, b). */
export function betainc(x, a, b) {
  if (Number.isNaN(x)) return NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaCF(1 - x, b, a);
  return betaCF(x, a, b);
}
function betaCF(x, a, b) {
  const front = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x)) / a;
  const tiny = 1e-300;
  let c = 1, d = 1 - (a + b) * x / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m < 100000; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  return Math.min(1, front * h);
}

export const normPdf = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
export const normSf = z => z < 0 ? 1 - normSf(-z) : 0.5 * gammaPQ(0.5, z * z / 2)[1];
export const normCdf = z => normSf(-z);
export const normP2 = z => Number.isFinite(z) ? gammaPQ(0.5, z * z / 2)[1] : (Number.isNaN(z) ? NaN : 0);
export const chi2Sf = (x, df) => Number.isNaN(x) ? NaN : gammaPQ(df / 2, x / 2)[1];
export const tP2 = (t, df) => Number.isNaN(t) ? NaN : betainc(df / (df + t * t), df / 2, 0.5);
export const tCdf = (t, df) => t < 0 ? tP2(t, df) / 2 : 1 - tP2(t, df) / 2;
export const fSf = (f, d1, d2) => Number.isNaN(f) ? NaN : f <= 0 ? 1 : betainc(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

/** Solve g(x)=target for increasing g by bracketing and bisection. */
function invert(g, target, lo, hi) {
  while (g(hi) < target) { lo = hi; hi *= 2; if (hi > 1e12) return Infinity; }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (g(mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
export function normInv(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p === 0.5) return 0;
  return p < 0.5 ? -invert(z => -normSf(z), -p, 0, 8) : invert(z => -normSf(z), -(1 - p), 0, 8);
}
/** Two-sided critical t for confidence level conf. */
export const tCrit = (conf, df) => invert(t => -tP2(t, df), -(1 - conf), 0, 4);

/** Studentised range upper tail: k groups, df error degrees of freedom. */
const NZ = 160, ZLO = -8, ZH = 16 / NZ;
const zGrid = [], zw = [];
for (let i = 0; i <= NZ; i++) {
  zGrid.push(ZLO + i * ZH);
  zw.push((i === 0 || i === NZ ? 1 : i % 2 ? 4 : 2) * ZH / 3 * normPdf(ZLO + i * ZH));
}
let zCdf = null;
function rangeCdf(w, k) {
  if (w <= 0) return 0;
  zCdf ??= zGrid.map(normCdf);
  let s = 0;
  for (let i = 0; i <= NZ; i++) s += zw[i] * Math.pow(Math.max(0, zCdf[i] - normCdf(zGrid[i] - w)), k - 1);
  return Math.min(1, k * s);
}
export function tukeySf(q, k, df) {
  if (!Number.isFinite(q)) return Number.isNaN(q) ? NaN : 0;
  if (q <= 0) return 1;
  if (df > 25000) return Math.max(0, 1 - rangeCdf(q, k));
  const sd = 1 / Math.sqrt(2 * df), lo = Math.max(1e-9, 1 - 9 * sd), hi = 1 + 9 * sd, n = df < 10 ? 480 : 160, h = (hi - lo) / n;
  const c = Math.log(2) + (df / 2) * Math.log(df / 2) - lgamma(df / 2);
  let s = 0;
  for (let i = 0; i <= n; i++) {
    const u = lo + i * h;
    const f = Math.exp(c + (df - 1) * Math.log(u) - df * u * u / 2);
    if (f < 1e-18) continue;
    s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * f * (1 - rangeCdf(q * u, k));
  }
  return Math.max(0, Math.min(1, s * h / 3));
}
/** Critical studentised range for upper tail alpha (Illinois method on log p). */
export function tukeyCrit(alpha, k, df) {
  const g = q => Math.log(Math.max(tukeySf(q, k, df), 1e-300) / alpha);
  let a = 0, fa = -Math.log(alpha), b = 4, fb = g(b);
  while (fb > 0) { a = b; fa = fb; b *= 2; if (b > 1e4) return Infinity; fb = g(b); }
  for (let i = 0, side = 0; i < 60; i++) {
    const m = (a * fb - b * fa) / (fb - fa), fm = g(m);
    if (Math.abs(fm) < 1e-9 || Math.abs(b - a) < 1e-9) return m;
    if (fm > 0) { a = m; fa = fm; if (side === 1) fb /= 2; side = 1; } else { b = m; fb = fm; if (side === -1) fa /= 2; side = -1; }
  }
  return (a + b) / 2;
}
