// Reads a table from a photo. Everything here works on plain grey pixel arrays { g, w, h }; the text itself is read by Tesseract (see readTable).
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

export function toGray({ data, width: w, height: h }) { const g = new Uint8Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (data[j] * 77 + data[j + 1] * 151 + data[j + 2] * 28) >> 8; return { g, w, h }; }

/** The 3×3 projective map that sends the unit square's corners (tl, tr, br, bl) to four points. */
export function quadMap([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / d, k = (dx1 * sy - sx * dy1) / d;
  return (u, v) => { const q = g * u + k * v + 1; return [((x1 - x0 + g * x1) * u + (x3 - x0 + k * x3) * v + x0) / q, ((y1 - y0 + g * y1) * u + (y3 - y0 + k * y3) * v + y0) / q]; };
}
function warpSize(q, maxSide = 2000) {
  const len = (a, b) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]), w = Math.max(len(0, 1), len(3, 2)), h = Math.max(len(0, 3), len(1, 2)); if (w < 40 || h < 20) throw new Error('The marked area is too small.');
  const s = clamp(maxSide / Math.max(w, h), .1, w < 1000 ? 2 : 1); return { w: Math.round(w * s), h: Math.round(h * s) };
}
/** Cut the four-cornered area out of a grey image and straighten it into a rectangle. */
export function warp(im, q) {
  const { w, h } = warpSize(q);
  const f = quadMap(q), g = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let [a, b] = f((x + .5) / w, (y + .5) / h); a = clamp(a - .5, 0, im.w - 1.001); b = clamp(b - .5, 0, im.h - 1.001);
    const i = a | 0, j = b | 0, u = a - i, v = b - j, p = j * im.w + i;
    g[y * w + x] = (im.g[p] * (1 - u) + im.g[p + 1] * u) * (1 - v) + (im.g[p + im.w] * (1 - u) + im.g[p + im.w + 1] * u) * v + .5;
  }
  return { g, w, h };
}
function boxMean({ g, w, h }, r) {
  const S = new Float64Array((w + 1) * (h + 1)), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let t = 0; for (let x = 0; x < w; x++) { t += g[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + t; } }
  for (let y = 0; y < h; y++) { const a = Math.max(0, y - r), b = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - r), d = Math.min(w, x + r + 1); out[y * w + x] = (S[b * (w + 1) + d] - S[a * (w + 1) + d] - S[b * (w + 1) + c] + S[a * (w + 1) + c]) / ((b - a) * (d - c)); } }
  return out;
}
/** Even out shadows: paper becomes 255. With bands, a dark band keeps its darkness instead of being taken for paper in shadow. */
export function flatten(im, bands = false) {
  const { w, h, g } = im, B = Math.max(12, Math.round(Math.max(w, h) / 60));
  const paper = src => { // the bright level of each block, smoothed
    const W = Math.ceil(w / B), H = Math.ceil(h / B), t = new Uint8Array(W * H), c = new Uint32Array(256);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { c.fill(0); let n = 0; for (let y = Math.max(0, (j - 1) * B); y < Math.min(h, (j + 2) * B); y += 2) for (let x = Math.max(0, (i - 1) * B); x < Math.min(w, (i + 2) * B); x += 2) { c[src[y * w + x]]++; n++; } let k = 255, m = 0; while (k > 0 && (m += c[k]) < n * .2) k--; t[j * W + i] = k; }
    const u = t.slice(); if (bands) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let m = 0; for (let b = Math.max(0, j - 4); b <= Math.min(H - 1, j + 4); b++) for (let a = Math.max(0, i - 4); a <= Math.min(W - 1, i + 4); a++) m = Math.max(m, u[b * W + a]); if (t[j * W + i] < m * .55) t[j * W + i] = m; } // a dark band is not paper in shadow
    const s = boxMean({ g: t, w: W, h: H }, 1); return (x, y) => { const a = clamp(x / B - .5, 0, W - 1), b = clamp(y / B - .5, 0, H - 1), i = Math.min(a | 0, Math.max(0, W - 2)), j = Math.min(b | 0, Math.max(0, H - 2)), u = W > 1 ? a - i : 0, v = H > 1 ? b - j : 0, R = W > 1 ? 1 : 0, D = H > 1 ? W : 0; return (s[j * W + i] * (1 - u) + s[j * W + i + R] * u) * (1 - v) + (s[j * W + D + i] * (1 - u) + s[j * W + D + i + R] * u) * v; };
  };
  const p = paper(g), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.min(255, g[y * w + x] / Math.max(40, p(x, y)) * 262);
  return { g: out, w, h };
}
/** Turn light text on a solid dark band, such as a coloured heading row, into dark text on white. H is the letter height. */
function invertBands(im, ink, H) {
  const { g, w, h } = im, m = boxMean({ g: ink, w, h }, Math.round(H * .9)), out = g.slice(), at = (x, y) => m[y * w + x] > .62; let any = false;
  for (let y = 0; y < h; y += Math.max(2, Math.round(H / 5))) for (let x = 0; x < w; x++) if (at(x, y) && !(out[y * w + x] !== g[y * w + x] || g[y * w + x] === 254)) {
    let x1 = x; while (x1 < w && at(x1, y)) x1++; if (x1 - x < H * 2) { x = x1; continue; }
    let x0 = x; const dark = (x, y) => ink[y * w + x], ext = []; for (let i = 0; i < 2 * H && x0 > 0 && dark(x0 - 1, y); i++) x0--; for (let i = 0; i < 2 * H && x1 < w && dark(x1, y); i++) x1++;
    for (let c = x0; c < x1; c++) { let a = y, b = y; while (a > 0 && (at(c, a) || dark(c, a - 1))) a--; while (b < h - 1 && (at(c, b) || dark(c, b + 1))) b++; ext.push([a, b]); }
    const R = Math.round(H * 1.5), e = ext.map((_, i) => { const n = ext.slice(Math.max(0, i - R), i + R + 1).filter((_, k) => k % 3 === 0); return [median(n.map(v => v[0])), median(n.map(v => v[1]))]; });
    if (median(e.map(v => v[1] - v[0])) > h * .5) { x = x1; continue; }
    const mid = []; for (let c = x0; c < x1; c += 2) for (let j = e[c - x0][0]; j <= e[c - x0][1]; j += 3) mid.push(g[j * w + c]); const d = median(mid); if (d > 170) { x = x1; continue; }
    for (let c = x0; c < x1; c++) for (let j = Math.max(0, e[c - x0][0] - 2); j <= Math.min(h - 1, e[c - x0][1] + 2); j++) { const i = j * w + c, v = g[i]; out[i] = j < e[c - x0][0] + 1 || j > e[c - x0][1] - 1 ? 0 : j < e[c - x0][0] + 5 || j > e[c - x0][1] - 5 ? 254 : Math.min(254, 255 - clamp((v - d) / (255 - d), 0, 1) * 255); }
    for (const [a, b, i] of [[Math.max(0, x0 - 4), x0 + 3, 0], [x1 - 3, Math.min(w, x1 + 4), e.length - 1]]) for (let c = a; c < b; c++) for (let j = Math.max(0, e[i][0] - 3); j <= Math.min(h - 1, e[i][1] + 3); j++) out[j * w + c] = 254;
    any = true; x = x1;
  }
  return any ? { g: out, w, h } : im;
}
function threshold({ g }) { // Otsu, kept within a sensible range because the paper is already 255
  const c = new Float64Array(256); for (const v of g) c[v]++; let sum = 0, n = g.length, wb = 0, sb = 0, best = -1, at = 150; for (let i = 0; i < 256; i++) sum += i * c[i];
  for (let i = 0; i < 256; i++) { wb += c[i]; if (!wb) continue; const wf = n - wb; if (!wf) break; sb += i * c[i]; const d = sb / wb - (sum - sb) / wf, v = wb * wf * d * d; if (v > best) { best = v; at = i; } }
  return clamp(at + 8, 120, 205);
}
/** Connected dark shapes as boxes { x0, y0, x1, y1, n } (inclusive). */
export function shapes(ink, w, h) {
  const up = [], box = [], find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; let prev = [];
  for (let y = 0; y < h; y++) {
    const cur = []; let k = 0;
    for (let x = 0; x < w; x++) if (ink[y * w + x]) {
      const a = x; while (x < w && ink[y * w + x]) x++; const b = x - 1; let id = -1;
      while (k < prev.length && prev[k][1] < a - 1) k++;
      for (let j = k; j < prev.length && prev[j][0] <= b + 1; j++) { const r = find(prev[j][2]); if (id < 0) id = r; else if (r !== id) { up[r] = id; const p = box[id], q = box[r]; p.x0 = Math.min(p.x0, q.x0); p.x1 = Math.max(p.x1, q.x1); p.y0 = Math.min(p.y0, q.y0); p.y1 = Math.max(p.y1, q.y1); p.n += q.n; } }
      if (id < 0) { id = up.length; up.push(id); box.push({ x0: a, x1: b, y0: y, y1: y, n: 0 }); }
      const p = box[id]; p.x0 = Math.min(p.x0, a); p.x1 = Math.max(p.x1, b); p.y1 = y; p.n += b - a + 1; cur.push([a, b, id]);
    }
    prev = cur;
  }
  return box.filter((_, i) => up[i] === i);
}
const inkOf = im => { const t = threshold(im), a = new Uint8Array(im.g.length); for (let i = 0; i < a.length; i++) a[i] = im.g[i] < t ? 1 : 0; return a; };
const letterHeight = (cc, w, h) => { const a = cc.filter(c => { const H = c.y1 - c.y0 + 1, W = c.x1 - c.x0 + 1; return H >= 7 && H < h / 3 && W < H * 3 && W >= 2 && c.n > H * 1.2 && H < w / 6; }).map(c => c.y1 - c.y0 + 1); return a.length < 4 ? 0 : median(a.filter(x => x >= median(a) * .6)); };

/** The four corners of the ruled table in a photo, or of the sheet of paper when the table has no frame, or null. */
export function findTable(im) {
  const a = findFrame(im); if (!a) return null; if (a.grid) return a.q;
  const b = findFrame(warp(im, a.q)); if (!b?.grid) return a.q; const f = quadMap(a.q), v = warpSize(a.q); return b.q.map(([x, y]) => f(x / v.w, y / v.h)); // look again on the straightened sheet
}
function findFrame(im) {
  const ink = inkOf(flatten(im)), { w, h } = im, cc = shapes(ink, w, h), H = letterHeight(cc, w, h), near = (x, y) => { for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (x + i >= 0 && y + j >= 0 && x + i < w && y + j < h && ink[(y + j) * w + x + i]) return true; return false; };
  const letters = cc.filter(c => { const a = c.y1 - c.y0 + 1; return H && a > H * .6 && a < H * 1.8 && c.x1 - c.x0 < H * 2; }).map(c => [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]);
  const inside = (q, [x, y]) => q.every(([a, b], i) => { const [c, d] = q[(i + 1) % 4]; return (c - a) * (y - b) - (d - b) * (x - a) >= 0; }), grow = (q, k) => { const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4; return q.map(([x, y]) => [clamp(cx + (x - cx) * k, 0, w), clamp(cy + (y - cy) * k, 0, h)]); };
  const found = [];
  for (const big of cc.filter(c => c.x1 - c.x0 > w * .25 && c.y1 - c.y0 > h * .08)) {
    // its extreme points along the two diagonals; several weights cope with a tilted table
    const id = new Uint8Array(w * h), st = [], q = [null, null, null, null], best = [1e9, -1e9, -1e9, 1e9]; let y = big.y0, x = big.x0; seek: for (; y <= big.y1; y++) for (x = big.x0; x <= big.x1; x++) if (ink[y * w + x]) { st.push(y * w + x); id[y * w + x] = 1; let n = 0, x0 = 1e9, x1 = -1; const seen = st.slice(); while (st.length) { const p = st.pop(), a = p % w, b = (p / w) | 0; n++; x0 = Math.min(x0, a); x1 = Math.max(x1, a); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = a + i, Y = b + j, k = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && ink[k] && !id[k]) { id[k] = 1; st.push(k); seen.push(k); } } } if (n > big.n * .9 && x1 - x0 >= (big.x1 - big.x0) * .95) { for (const k of seen) { const a = k % w, b = (k / w) | 0, s = a + b, d = a - b; if (s < best[0]) { best[0] = s; q[0] = [a, b]; } if (d > best[1]) { best[1] = d; q[1] = [a, b]; } if (s > best[2]) { best[2] = s; q[2] = [a, b]; } if (d < best[3]) { best[3] = d; q[3] = [a, b]; } } break seek; } }
    if (q.some(p => !p)) continue;
    let area = 0, edge = 0; for (let i = 0; i < 4; i++) { const [a, b] = q[i], [c, d] = q[(i + 1) % 4]; area += (a * d - c * b) / 2; for (let k = 1; k < 100; k++) if (near(Math.round(a + (c - a) * k / 100), Math.round(b + (d - b) * k / 100))) edge++; }
    if (area < w * h * .04 || edge < 260) continue; // the sides must really be drawn
    const side = q.map(([a, b], i) => Math.hypot(a - q[(i + 1) % 4][0], b - q[(i + 1) % 4][1])), even = (a, b) => Math.max(a, b) < Math.min(a, b) * 2; if (!even(side[0], side[2]) || !even(side[1], side[3])) continue; // a sliver, not a sheet
    const core = grow(q, .9); let deep = 0; for (let j = big.y0; j <= big.y1; j += 3) for (let i = big.x0; i <= big.x1; i += 3) if (id[j * w + i] && inside(core, [i, j])) deep++;
    found.push({ q, area, grid: deep * 9 > big.n * .15, n: letters.filter(p => inside(q, p)).length });
  }
  const most = Math.max(0, ...found.map(f => f.n)); if (most < 6 || most < letters.length * .4) { // no frame and no sheet: the area that holds the text
    if (letters.length < 12) return null; const pick = (k, p) => { const v = letters.map(l => l[k]).sort((a, b) => a - b); return v[Math.round((v.length - 1) * p)]; }, m = H * 2.5, x0 = Math.max(0, pick(0, .005) - m), x1 = Math.min(w, pick(0, .995) + m), y0 = Math.max(0, pick(1, .005) - m), y1 = Math.min(h, pick(1, .995) + m);
    return { q: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], grid: false };
  }
  const f = found.filter(f => f.n >= most * .6).sort((a, b) => b.grid - a.grid || a.area - b.area)[0]; return { q: grow(f.q, f.grid ? 1.012 : .975), grid: f.grid };
}
/** Slope of the text lines (dy/dx), from how sharply the letters' bottoms line up. */
function slope(cc, H) {
  const p = cc.filter(c => c.y1 - c.y0 > H * .6 && c.y1 - c.y0 < H * 1.7 && c.x1 - c.x0 < H * 3); if (p.length < 12) return 0; let best = -1, at = 0;
  const score = t => { const m = new Map(); for (const c of p) { const k = Math.round((c.y1 - t * (c.x0 + c.x1) / 2) / Math.max(2, H / 8)); m.set(k, (m.get(k) ?? 0) + 1); } let s = 0; for (const v of m.values()) s += v * v; return s; };
  for (let i = -80; i <= 80; i++) { const t = i * .0015, s = score(t) * (1 - Math.abs(i) * 1e-4); if (s > best) { best = s; at = t; } } return at;
}
const bands = (cover, min, gap) => { const o = []; let a = -1, last = -1; for (let i = 0; i <= cover.length; i++) { if (i < cover.length && cover[i] > min) { if (a < 0) a = i; last = i; } else if (a >= 0 && (i === cover.length || i - last > gap)) { o.push([a, last]); a = -1; } } return o; };

/** Find the rows and columns in a straightened grey photo. Returns { im, rows: [[y0, y1]], cols: [[x0, x1]], H, left }. */
export function layout(src) {
  let raw = src, im = flatten(raw, true), ink = inkOf(im), cc = shapes(ink, im.w, im.h), H = letterHeight(cc, im.w, im.h);
  if (!H) throw new Error('No text was found in the marked area. Try a closer, sharper photo in good light.');
  const t = slope(cc, H);
  if (Math.abs(t) > .002) { const { w, h } = raw, g = new Uint8Array(w * h).fill(255); for (let x = 0; x < w; x++) { const d = t * (x - w / 2); for (let y = 0; y < h; y++) { const b = clamp(y + d, 0, h - 1.001), j = b | 0, v = b - j; g[y * w + x] = raw.g[j * w + x] * (1 - v) + raw.g[(j + 1) * w + x] * v; } } raw = { g, w, h }; im = flatten(raw, true); ink = inkOf(im); }
  { const b = invertBands(im, ink, H); if (b !== im) { im = b; ink = inkOf(im); } }
  const { w, h } = im, L = new Uint8Array(w * h), minX = Math.max(40, H * 4), minY = Math.max(30, H * 2.2), hl = new Uint16Array(h), vl = new Uint16Array(w); // ruled lines are long straight runs
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) { const a = x; while (x < w && ink[y * w + x]) x++; if (x - a >= minX) { L.fill(1, y * w + a, y * w + x); hl[y] += x - a; } }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (ink[y * w + x]) { const a = y; while (y < h && ink[y * w + x]) y++; if (y - a >= minY) { for (let k = a; k < y; k++) L[k * w + x] = 1; vl[x] += y - a; } }
  const clean = im.g.slice(), pad = Math.max(1, Math.round(H / 14)); // rub the lines out, with a thin margin for their soft edges, but leave letters that touch them
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (L[y * w + x]) for (let j = -pad; j <= pad; j++) for (let i = -pad; i <= pad; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < w && Y < h && (L[Y * w + X] || !ink[Y * w + X])) clean[Y * w + X] = 255; }
  const im2 = { g: clean, w, h }; ink = new Uint8Array(w * h); const th = threshold(im); for (let i = 0; i < ink.length; i++) ink[i] = clean[i] < th ? 1 : 0;
  cc = shapes(ink, w, h).filter(c => { const a = c.x1 - c.x0 + 1, b = c.y1 - c.y0 + 1; return c.n >= Math.max(4, H * H / 150) && a < w * .5 && b < H * 4 && !(a > H * 2.5 && b < H * .3) && !(b > H * 1.4 && a < H * .16); });
  H = letterHeight(cc, w, h) || H;
  const lines = (sum, need, tol) => bands(sum, 0, tol).filter(([a, b]) => { let s = 0; for (let i = a; i <= b; i++) s = Math.max(s, sum[i]); let tot = 0; for (let i = a; i <= b; i++) tot += sum[i]; return Math.max(s, Math.min(tot, need * 1.01) * ((b - a) < tol * 4.5 ? 1 : 0)) >= need; });
  const body = cc.filter(c => c.y1 - c.y0 > H * .45), Y0 = Math.min(...body.map(c => c.y0)), Y1 = Math.max(...body.map(c => c.y1)), X0 = Math.min(...body.map(c => c.x0)), X1 = Math.max(...body.map(c => c.x1));
  const HL = lines(hl, (X1 - X0) * .5, H * .3), VL = lines(vl, (Y1 - Y0) * .35, H * .3);
  { // broken pieces of the ruled lines are not text
    const on = (L, a, b) => L.some(([p, q]) => a >= p - H * .22 && b <= q + H * .22), keep = c => !(c.x1 - c.x0 + 1 < H * .1 && c.y1 - c.y0 > H * .5) && !(c.x1 - c.x0 < H * .25 + 2 && on(VL, c.x0, c.x1)) && !(c.y1 - c.y0 < H * .25 + 2 && on(HL, c.y0, c.y1)); cc = cc.filter(keep); for (let i = body.length; i--;) if (!keep(body[i])) body.splice(i, 1);
    if (!body.length) throw new Error('No text was found in the marked area. Try a closer, sharper photo in good light.');
  }
  // rows of text
  const cov = new Uint16Array(h); for (const c of body) if (c.y1 - c.y0 < H * 2) for (let y = c.y0 + Math.round((c.y1 - c.y0) * .12); y <= c.y1 - (c.y1 - c.y0) * .12; y++) cov[y]++;
  let rows = bands(cov, 0, 1).filter(([a, b]) => b - a > H * .4);
  const cut = (L, lo, hi) => { const e = [lo, ...L.map(([a, b]) => (a + b) / 2), hi], o = []; for (let i = 1; i < e.length; i++) if (e[i] - e[i - 1] > H * .9) o.push([Math.round(e[i - 1]), Math.round(e[i])]); return o; };
  const holds = (b, c, k0, k1) => c[k0] + c[k1] >= 2 * b[0] && c[k0] + c[k1] <= 2 * b[1];
  if (HL.length >= 3) { const r = cut(HL, 0, h).filter(b => body.some(c => holds(b, c, 'y0', 'y1'))); if (r.length >= rows.length * .55 && r.length > 1) {
    const mid = median(r.map(b => b[1] - b[0])), text = rows; rows = r.flatMap(b => { const t = text.filter(t => t[0] + t[1] >= 2 * b[0] && t[0] + t[1] < 2 * b[1]); return t.length > 1 && (b[1] - b[0]) / t.length > mid * .6 && b[1] - b[0] > mid * 1.7 ? t.map((v, i) => [i ? (t[i - 1][1] + v[0]) / 2 : Math.max(b[0], v[0] - H * .5), i < t.length - 1 ? (v[1] + t[i + 1][0]) / 2 : Math.min(b[1], v[1] + H * .5)].map(Math.round)) : [b]; });
  } }
  if (!rows.length) throw new Error('No rows of text were found. Try a closer, sharper photo in good light.');
  rows = rows.map(([a, b], i) => [Math.max(a - H * .5, i ? (rows[i - 1][1] + a) / 2 : 0, 0), Math.min(b + H * .5, i < rows.length - 1 ? (rows[i + 1][0] + b) / 2 : h, h)].map(Math.round));
  // pieces of text in each row, split where the space is wider than between words
  const segs = rows.map(b => { const a = cc.filter(c => holds(b, c, 'y0', 'y1')).sort((p, q) => p.x0 - q.x0), o = []; for (const c of a) { const l = o.at(-1); if (l && c.x0 - l[1] < H * 1.05) l[1] = Math.max(l[1], c.x1); else o.push([c.x0, c.x1]); } return o; });
  let cols = [], left = 0;
  if (VL.length >= 2) cols = cut(VL, 0, w).filter(b => body.some(c => holds(b, c, 'x0', 'x1')));
  if (cols.length > 1) cols = cols.flatMap(([a, z]) => { // a line that was too faint: the same clear gap in nearly every row
    const v = segs.map(s => s.filter(([p, q]) => p + q >= 2 * a && p + q < 2 * z)).filter(s => s.length), two = v.filter(s => s.length > 1); if (two.length < 3 || two.length < v.length * .75) return [[a, z]];
    const c = new Uint16Array(w); for (const s of v) for (const [p, q] of s) for (let x = p; x <= q; x++) c[x]++; const b = bands(c, 0, H * .45); if (b.some(([p, q]) => v.filter(s => s.some(g => g[0] >= p && g[1] <= q)).length < v.length * .6)) return [[a, z]]; return b.map(([p, q], i) => [i ? Math.round((b[i - 1][1] + p) / 2) : a, i < b.length - 1 ? Math.round((b[i + 1][0] + q) / 2) : z]);
  });
  if (cols.length < 2) {
    const most = median(segs.map(s => s.length).filter(n => n > 1)) || 1, vote = segs.filter(s => s.length > 1 || most === 1), c = new Uint16Array(w); for (const s of vote) for (const [a, b] of s) for (let x = a; x <= b; x++) c[x]++;
    const b = bands(c, Math.floor(vote.length * .06), H * .45); cols = b.map(([a, z], i) => [i ? (b[i - 1][1] + a) / 2 : 0, i < b.length - 1 ? (b[i + 1][0] + z) / 2 : w].map(Math.round));
  }
  if (cols.length > 1) { // a caption or source note runs across several columns: leave it out
    const wide = i => segs[i].length === 1 && cols.filter(([a, b]) => Math.min(b, segs[i][0][1]) - Math.max(a, segs[i][0][0]) > H * .8).length > 1, n = rows.length;
    let a = 0, z = n; while (a < z && (wide(a) || !segs[a].length)) a++; while (z > a && (wide(z - 1) || !segs[z - 1].length)) z--; if (z - a) { left = segs.filter((s, i) => (i < a || i >= z) && s.length).length; rows = rows.slice(a, z); }
  }
  const L2 = { im: im2, view: raw, rows, cols, H, cc, left }, used = (r, c) => { const b = cellInk(L2, r, c); return b && b.tall > 0; }, C = cols.map((_, c) => rows.some((_, r) => used(r, c))), Rw = rows.map((_, r) => cols.some((_, c) => used(r, c)));
  L2.cols = cols.filter((_, i) => C[i]); L2.rows = rows.filter((_, i) => Rw[i]);
  const filled = L2.rows.map((_, r) => L2.cols.filter((_, c) => used2(L2, r, c)).length); if (median(filled) >= 3) for (const end of [0, -1]) while (filled.length > 2 && filled.at(end) < 2) { filled.splice(end, 1); L2.rows.splice(end, 1); L2.left++; } // a smudge or a loose word beyond the table if (!L2.rows.length || !L2.cols.length) throw new Error('No table was found in the marked area.');
  return L2;
}
/** The dark pixels of one cell as { x0, y0, x1, y1, lines }, or null when the cell is empty. */
export function cellInk(L, r, c) {
  const [y0, y1] = L.rows[r], [x0, x1] = L.cols[c], a = L.cc.filter(k => k.x0 + k.x1 >= 2 * x0 && k.x0 + k.x1 < 2 * x1 && k.y0 + k.y1 >= 2 * y0 && k.y0 + k.y1 < 2 * y1);
  const real = a.filter(k => k.y1 - k.y0 > L.H * .4 || k.x1 - k.x0 > L.H * .3); if (!real.length) return null;
  const o = { x0: Math.min(...a.map(k => k.x0)), y0: Math.min(...real.map(k => k.y0)), x1: Math.max(...a.map(k => k.x1)), y1: Math.max(...real.map(k => k.y1)) }; for (const k of a) if (k.y0 < o.y1 + L.H * .4) o.y1 = Math.max(o.y1, k.y1);
  o.lines = o.y1 - o.y0 > L.H * 2.1 ? 2 : 1;
  o.tall = a.filter(k => k.y1 - k.y0 > L.H * .55 && k.y1 - k.y0 < L.H * 2 && k.n > L.H * .8).length; // letters or digits that stand apart
  const foot = median(real.map(k => k.y1)), dots = a.filter(k => k.y1 - k.y0 < L.H * .42 && k.x1 - k.x0 < L.H * .35 && k.n > L.H * L.H * .004 && Math.abs((k.y0 + k.y1) / 2 - foot) < L.H * .3); // points and commas on the line
  o.dots = dots.length; o.before = dots.length ? a.filter(k => k.y1 - k.y0 > L.H * .55 && k.y1 - k.y0 < L.H * 2 && k.n > L.H * .8 && k.x0 + k.x1 < dots[0].x0 + dots[0].x1).length : 0;
  return o;
}
const NUM = /^[-+−–(]?\s*(?:\d{1,3}(?:,\d{2,3})+|\d+)?(?:[.]\d+)?\s*\)?%?$/;
export const isNum = s => /\d/.test(s) && NUM.test(s);
const LOOKS = { O: '0', o: '0', D: '0', Q: '0', l: '1', I: '1', i: '1', '|': '1', '!': '1', Z: '2', z: '2', S: '5', s: '5', B: '8', g: '9', q: '9', '—': '-', '–': '-', '−': '-', '~': '-', '_': '' };
/** Look at each column as a whole: in a column of numbers, a value that is not a number is doubtful. Returns the columns that hold numbers. */
export function numericColumns(cells) {
  const nc = Math.max(...cells.map(r => r.length)), out = []; for (let c = 0; c < nc; c++) { const v = cells.slice(1).map(r => r[c].text).filter(Boolean); out.push(v.length > 0 && v.filter(isNum).length >= v.length * .6); } return out;
}
export const fixNumber = s => { const t = [...s.replace(/\s+/g, '')].map(ch => LOOKS[ch] ?? ch).join('').replace(/^['"‘’“”.,:;]+(?=\d)|['"‘’“”.,:;]+$/g, ''); return isNum(t) ? t : null; };

/** Does the number of digits and points seen in the picture fit the number that was read? */
export const fits = (t, b) => b.tall <= (t.match(/[\d%()]/g) ?? []).length && b.dots === (t.match(/[.,]/g) ?? []).length;
/** Put back a decimal point that is clearly in the picture but was not read. */
function addPoint(t, L, b) {
  if (b.dots !== 1 || /[.,]/.test(t) || (t.match(/\d/g) ?? []).length !== b.tall) return null; const a = t.search(/\d/), k = b.before; return k > 0 && k < b.tall ? t.slice(0, a + k) + '.' + t.slice(a + k) : null;
}

/** Read every cell. read(box, mode) returns { text, conf }; mode is 'line', 'block', 'number', 'bold' or 'digit'. */
const used2 = (L, r, c) => (cellInk(L, r, c)?.tall ?? 0) > 0;
export async function readTable(L, read, onStep = () => {}) {
  const n = L.rows.length * L.cols.length, cells = []; let k = 0;
  for (let r = 0; r < L.rows.length; r++) { cells.push([]); for (let c = 0; c < L.cols.length; c++) {
    const box = cellInk(L, r, c); let x = { text: '', conf: 100 }; if (box) { x = await read(box, box.lines > 1 ? 'block' : 'line'); x.text = x.text.replace(/\s+/g, ' ').replace(/^[|[\]]\s*|\s*[|[\]]$/g, '').trim(); }
    cells[r].push({ text: x.text, conf: x.conf, box, doubt: !!box && (x.conf < 80 || !x.text || /[oO]\d|\d[oO]/.test(x.text)) }); onStep(++k / n * .85);
  } }
  for (let r = cells.length; r--;) if (cells.length > 1 && !cells[r].some(x => x.text)) { cells.splice(r, 1); L.rows.splice(r, 1); }
  const num = numericColumns(cells), body = cells.flatMap((row, r) => row.map((x, c) => ({ x, r, c }))).filter(({ x, r, c }) => num[c] && x.box && (r > 0 || isNum(x.text) || !x.text)); k = 0;
  const again = [], pct = num.map((_, c) => { const v = cells.slice(1).map(r => r[c].text).filter(Boolean); return v.filter(t => t.includes('%')).length >= v.length * .5; }), bad = (t, c) => !pct[c] && t?.includes('%'); // a lone % in a column is a misread digit
  for (const { x, r, c } of body) { x.pct = pct[c]; // read numbers a second time with only digits allowed
    const y = await read(x.box, 'number'), first = isNum(x.text) && !bad(x.text, c) ? x.text : null; onStep(.85 + ++k / body.length * .1);
    x.tries = [[first ?? fixNumber(x.text), first ? x.conf : 0], [fixNumber(y.text), y.conf]].filter(t => t[0] && !bad(t[0], c)); const [a, b] = x.tries;
    if (first && b && a[0] === b[0] && fits(first, x.box)) { x.doubt = Math.max(a[1], b[1]) < 70; if (x.box.tall > 1) continue; x.three = true; }
    if (r > 0 || first) again.push(x); else x.doubt = true;
  }
  k = 0; for (const x of again) { // a third, bolder look at the doubtful ones; at least two readings must agree with each other and with the picture
    const y = await read(x.box, x.box.tall === 1 && !x.box.dots ? 'digit' : 'bold'), t = fixNumber(y.text); onStep(.95 + ++k / again.length * .05); if (t && (x.pct || !t.includes('%'))) x.tries.push([t, y.conf]);
    const v = new Map(); for (const [t, c] of x.tries) { const e = v.get(t) ?? { t, n: 0, c: 0 }; e.n++; e.c = Math.max(e.c, c); v.set(t, e); }
    const best = [...v.values()].sort((a, b) => fits(b.t, x.box) - fits(a.t, x.box) || b.n - a.n || b.c - a.c)[0]; x.doubt = true; if (!best) continue;
    x.text = best.t; if (fits(best.t, x.box)) x.doubt = best.n < (x.three ? 3 : 2); else x.text = addPoint(best.t, L, x.box) ?? best.t;
  }
  // a value that breaks the pattern of its column, or a heading that breaks the pattern of the headings, needs a look
  const odd = (list, like) => { const t = list.filter(x => x.text), y = t.filter(x => like.test(x.text)); if (t.length > 3 && y.length >= t.length * .5 && y.length < t.length) for (const x of t) if (!like.test(x.text)) x.doubt = true; };
  num.forEach((n, c) => { if (!n) return; const v = cells.slice(1).map(r => r[c]).filter(x => x.text), k = v.filter(x => /^-?\d{1,3}(,\d{2,3})+$/.test(x.text)).length;
    if (k > 1 && k >= v.length * .4) { for (const x of v) if (/^-?\d{1,3}\.\d{3}$/.test(x.text)) { x.text = x.text.replace('.', ','); x.doubt = true; } } // 229.405 among thousands is 229,405
    else { const d = v.map(x => /\.(\d+)%?$/.exec(x.text)?.[1].length ?? 0), m = median(d); if (d.filter(y => y === m).length >= v.length * .7) v.forEach((x, i) => { if (d[i] !== m) x.doubt = true; }); }
  });
  num.forEach((n, c) => { const v = cells.slice(1).map(r => r[c]); odd(v, n ? /\.\d/ : /^[A-Za-z]+[-_ ]?\d+$/); }); odd(cells[0].slice(1), /^[A-Za-z]+[-_ ]?\d+$/);
  return { cells, num };
}
