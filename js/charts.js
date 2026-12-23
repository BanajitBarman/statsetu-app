// Charts as SVG strings. Colours are CSS custom properties so they follow light and dark mode.
import { num } from './procs.js';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const W = 600, H = 360;
/** What a person may change on a graph: c.style = { title, axis, tick (text sizes), size (marker radius), colors: {0: '#rrggbb'}, marks: {0: 'square'} }. */
export const SIZES = { title: [14, 9, 26], axis: [11.5, 7, 26], tick: [11.5, 7, 20] };
export const MARKS = [['circle', 'Circle'], ['square', 'Square'], ['diamond', 'Diamond'], ['triangle', 'Triangle'], ['down', 'Triangle, pointing down'], ['star', 'Star'], ['plus', 'Plus'], ['cross', 'Cross'], ['circle-open', 'Open circle'], ['square-open', 'Open square'], ['diamond-open', 'Open diamond'], ['triangle-open', 'Open triangle'], ['down-open', 'Open triangle, pointing down'], ['star-open', 'Open star']];
const KINDS = new Set(MARKS.map(m => m[0])), HEX = /^#[0-9a-f]{6}$/i;
/** Read a style safely: project files can hold anything, and these values go into markup. */
function readStyle(st) {
  const n = (v, [d, lo, hi]) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d, o = { colors: {}, marks: {}, size: null };
  for (const k in SIZES) o[k] = n(st?.[k], SIZES[k]);
  if (Number.isFinite(st?.size)) o.size = n(st.size, [0, 1, 14]);
  for (let i = 0; i < 8; i++) { if (HEX.test(st?.colors?.[i] ?? '')) o.colors[i] = st.colors[i]; if (KINDS.has(st?.marks?.[i])) o.marks[i] = st.marks[i]; }
  return o;
}
/** The CSS properties that carry a graph's own colours and text sizes. */
export function styleVars(c) { const s = readStyle(c.style), o = { '--ft': s.title + 'px', '--fa': s.axis + 'px', '--fk': s.tick + 'px' }; for (const i in s.colors) o[`--s${+i + 1}`] = s.colors[i]; return o; }
/** The parts of a graph that have a colour of their own, and whether it has markers. */
export function styleParts(c) { return { names: c.type === 'scatter' ? c.groups ?? [''] : c.series ? c.series.map(q => q.name) : c.type === 'pie' ? c.pts.map(p => p.name) : [''], marks: ['scatter', 'line', 'means', 'box'].includes(c.type), axes: c.type !== 'pie' }; }
export const markSize = c => c.type === 'scatter' ? (c.pts.length <= 400 ? 4 : 2.5) : { line: 4.5, means: 5 }[c.type] ?? 4;
let S = readStyle(), M; // the graph being drawn
function setup(c) { S = readStyle(c.style); const a = S.axis - 11.5, k = S.tick - 11.5, foot = c.type === 'scatter' && c.pts.length > 5000 ? S.tick + 4 : 0; M = { foot, l: 64 + a + k * 3, r: 20 + Math.max(0, k), t: 44 + (S.title - 14) + k, b: 56 + a + k + foot, head: 6 + S.title, sub: 22 + S.title + k }; }
const poly = (x, y, p) => 'M' + p.map(([a, b]) => `${(x + a).toFixed(1)} ${(y + b).toFixed(1)}`).join('L') + 'Z';
const STAR = Array.from({ length: 10 }, (_, i) => { const a = Math.PI * (i / 5 - .5), q = i % 2 ? .5 : 1.3; return [q * Math.cos(a), q * Math.sin(a)]; });
const SHAPE = { square: [[-.89, -.89], [.89, -.89], [.89, .89], [-.89, .89]], diamond: [[0, -1.25], [1.25, 0], [0, 1.25], [-1.25, 0]], triangle: [[0, -1.2], [1.15, .8], [-1.15, .8]], down: [[0, 1.2], [1.15, -.8], [-1.15, -.8]], star: STAR };
/** One marker. cls is pt (scatter) or dot; i is the series. Areas are roughly equal across shapes. */
function marker(x, y, r, cls, i, t = '') {
  const kind = S.marks[i] ?? 'circle', [name, open] = kind.split('-'), f = v => v.toFixed(1), k = i + 1;
  if (name === 'plus' || name === 'cross') { const d = name === 'plus' ? r * 1.15 : r * .85; return `<path d="${name === 'plus' ? `M${f(x - d)} ${f(y)}H${f(x + d)}M${f(x)} ${f(y - d)}V${f(y + d)}` : `M${f(x - d)} ${f(y - d)}L${f(x + d)} ${f(y + d)}M${f(x + d)} ${f(y - d)}L${f(x - d)} ${f(y + d)}`}" class="arm k${k}"${t}/>`; }
  const c = open ? `${cls}o k${k}` : `${cls} f${k}`;
  return name === 'circle' ? `<circle cx="${f(x)}" cy="${f(y)}" r="${r}" class="${c}"${t}/>` : `<path d="${poly(x, y, SHAPE[name].map(p => p.map(v => v * r)))}" class="${c}"${t}/>`;
}
const short = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
export function ticks(lo, hi, n = 5) {
  if (!(hi > lo)) { lo -= 1; hi = lo + 2; }
  const raw = (hi - lo) / n, e = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].find(m => m * e >= raw * .999) * e;
  const a = Math.floor(lo / st + 1e-9), b = Math.ceil(hi / st - 1e-9); return Array.from({ length: b - a + 1 }, (_, i) => +((a + i) * st).toPrecision(12));
}
const tk = v => Math.abs(v) >= 1e6 || (v && Math.abs(v) < 1e-3) ? v.toExponential(1) : v.toLocaleString('en', { maximumFractionDigits: 4 });
const tip = s => ` data-tip="${esc(s)}"`;

/** Colour key above the plot. Returns its SVG and the height it needs. */
function legend(names, marks) {
  const u = S.tick / 11.5, step = 18 * Math.max(1, u), base = M.sub + 5; let x = M.l, row = 0, s = ''; names.forEach((n, i) => { const t = short(n, 24), w = 18 + t.length * 6.8 * u + 14; if (x > M.l && x + w > W - M.r) { x = M.l; row++; } const y = base + row * step; s += `${marks ? marker(x + 6, y - 4, 5.5, 'dot', i) : `<rect x="${x}" y="${y - 10}" width="11" height="11" rx="2" class="f${i + 1}"/>`}<text x="${x + 16}" y="${y}" class="tk">${esc(t)}</text>`; x += w; });
  return { s, h: step - 4 + row * step };
}
function frame(c, yt, xt, bandNames, names, marks) {
  const drop = 18 + (S.tick - 11.5) * .8, key = names ? legend(names, marks) : { s: '', h: 0 }, mt = M.t + key.h;
  const iw = W - M.l - M.r, ih = H - mt - M.b, y0 = yt[0], y1 = yt.at(-1), y = v => mt + ih - (v - y0) / (y1 - y0) * ih;
  const x = xt ? v => M.l + (v - xt[0]) / (xt.at(-1) - xt[0]) * iw : null, bw = bandNames ? iw / bandNames.length : 0;
  let s = `<text x="${M.l}" y="${M.head}" class="ct">${esc(short(c.title, Math.floor(72 * 14 / S.title)))}</text>${key.s}`;
  for (const t of yt) s += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${M.l - 8}" y="${y(t) + S.tick * .35}" text-anchor="end" class="tk">${tk(t)}</text>`;
  if (xt) for (const t of xt) s += `<text x="${x(t)}" y="${H - M.b + drop}" text-anchor="middle" class="tk">${tk(t)}</text>`;
  if (bandNames) { const ch = Math.max(2, Math.floor(bw / (6.6 * S.tick / 11.5))), step = bw < 20 ? Math.ceil(20 / bw) : 1; bandNames.forEach((n, i) => { if (i % step === 0) s += `<text x="${M.l + bw * (i + .5)}" y="${H - M.b + drop}" text-anchor="middle" class="tk">${esc(short(n, ch * step))}</text>`; }); }
  s += `<text x="${M.l + iw / 2}" y="${H - 14 - M.foot}" text-anchor="middle" class="ax">${esc(short(c.x, Math.floor((iw + 2 * M.r) / (S.axis * .52))))}</text><text transform="translate(${4.5 + S.axis} ${mt + ih / 2}) rotate(-90)" text-anchor="middle" class="ax">${esc(short(c.y, Math.floor(46 * 11.5 / S.axis)))}</text>`;
  return { s, x, y, bw, iw, ih };
}
const column = (x, w, y, base, t, k = 1) => { // rounded at the data end, square at the baseline
  const h = Math.abs(base - y), r = Math.min(4, w / 2, h), d = y <= base ? 1 : -1;
  return h < .01 ? '' : `<path class="mark f${k}" d="M${x} ${base}V${y + d * r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + d * r}V${base}Z"${tip(t)}/>`;
};
const DRAW = {
  hist(c) {
    const N = c.normal, pdf = v => N.n / (N.sd * Math.sqrt(2 * Math.PI)) * Math.exp(-(((v - N.mean) / N.sd) ** 2) / 2);
    const top = Math.max(...c.bins.map(b => b.n), N ? pdf(N.mean) : 0), x0 = c.bins[0].x0, x1 = c.bins.at(-1).x1, f = frame({ ...c, y: c.y ?? 'Frequency' }, ticks(0, top), ticks(x0, x1, 7));
    let s = f.s; for (const b of c.bins) if (b.n) { const a = f.x(b.x0) + 1, w = Math.max(1, f.x(b.x1) - f.x(b.x0) - 2); s += column(a, w, f.y(b.n), f.y(0), `${tk(b.x0)} to ${tk(b.x1)}: ${b.n}`); }
    if (N) { const p = Array.from({ length: 101 }, (_, i) => { const v = x0 + (x1 - x0) * i / 100; return `${f.x(v).toFixed(1)} ${f.y(pdf(v)).toFixed(1)}`; }); s += `<path d="M${p.join('L')}" class="ref"/><text x="${W - M.r}" y="${M.sub}" text-anchor="end" class="tk">Dashed line: normal curve</text>`; }
    return s;
  },
  bar(c) {
    const v = c.pts.map(p => p.v), t = ticks(Math.min(0, ...v), Math.max(0, ...v)), f = frame(c, t, null, c.pts.map(p => p.name)), w = Math.min(24, f.bw * .7); let s = f.s;
    c.pts.forEach((p, i) => { const m = M.l + f.bw * (i + .5), l = Number.isInteger(p.v) ? p.v : num(p.v, 2); s += column(m - w / 2, w, f.y(p.v), f.y(0), `${p.name}: ${l}`); if (f.bw >= 34) s += `<text x="${m}" y="${f.y(p.v) + (p.v < 0 ? 14 : -6)}" text-anchor="middle" class="vl">${l}</text>`; });
    return s;
  },
  means(c) {
    const lo = c.pts.map(p => Number.isFinite(p.lo) ? p.lo : p.v), hi = c.pts.map(p => Number.isFinite(p.hi) ? p.hi : p.v), f = frame(c, ticks(Math.min(...lo), Math.max(...hi)), null, c.pts.map(p => p.name)); let s = f.s;
    c.pts.forEach((p, i) => { const x = M.l + f.bw * (i + .5), a = f.y(lo[i]), b = f.y(hi[i]);
      s += `<g${tip(`${p.name}: mean ${num(p.v, 2)} (${num(p.lo, 2)} to ${num(p.hi, 2)}), N = ${p.n}`)}><rect x="${x - 14}" y="${b - 6}" width="28" height="${a - b + 12}" fill="transparent"/><path d="M${x} ${a}V${b}M${x - 6} ${a}H${x + 6}M${x - 6} ${b}H${x + 6}" class="ln"/>${marker(x, f.y(p.v), S.size ?? 5, 'dot', 0)}</g>`;
      if (f.bw >= 60) s += `<text x="${x + 12}" y="${f.y(p.v) + 4}" class="vl">${num(p.v, 2)}</text>`; });
    return s;
  },
  box(c) {
    const all = c.groups.flatMap(g => [g.lo, g.hi, ...g.out]), f = frame(c, ticks(Math.min(...all), Math.max(...all)), null, c.groups.map(g => g.name)), w = Math.min(48, f.bw * .6); let s = f.s;
    c.groups.forEach((g, i) => { const x = M.l + f.bw * (i + .5), y = f.y;
      s += `<g${tip(`${g.name}: median ${num(g.median, 2)}, middle half ${num(g.q1, 2)} to ${num(g.q3, 2)}, N = ${g.n}`)}><path d="M${x} ${y(g.lo)}V${y(g.q1)}M${x} ${y(g.q3)}V${y(g.hi)}M${x - 8} ${y(g.lo)}H${x + 8}M${x - 8} ${y(g.hi)}H${x + 8}" class="ln"/><rect x="${x - w / 2}" y="${y(g.q3)}" width="${w}" height="${Math.max(1, y(g.q1) - y(g.q3))}" rx="2" class="box"/><path d="M${x - w / 2} ${y(g.median)}H${x + w / 2}" class="ln med"/></g>`;
      for (const o of g.out) s += marker(x, y(o), S.size ?? 4, 'dot', 0, tip(`${g.name}: outlier ${num(o, 2)}`)); });
    return s;
  },
  scatter(c) {
    let xl = Infinity, xh = -Infinity, yl = Infinity, yh = -Infinity; for (const [a, b] of c.pts) { xl = Math.min(xl, a); xh = Math.max(xh, a); yl = Math.min(yl, b); yh = Math.max(yh, b); }
    if (c.line) for (const v of [xl, xh]) { const q = c.line.a + c.line.b * v; yl = Math.min(yl, q); yh = Math.max(yh, q); }
    const G = c.groups, f = frame(c, ticks(yl, yh), ticks(xl, xh, 7), null, G, true); let s = f.s; const st = Math.ceil(c.pts.length / 5000), r = S.size ?? markSize(c);
    c.pts.forEach(([a, b, g], i) => { if (i % st === 0) s += marker(f.x(a), f.y(b), r, 'pt', G ? g : 0, tip(`${G ? G[g] + ': ' : ''}${num(a, 2)}, ${num(b, 2)}`)); });
    if (c.line) s += `<path d="M${f.x(xl)} ${f.y(c.line.a + c.line.b * xl)}L${f.x(xh)} ${f.y(c.line.a + c.line.b * xh)}" class="ref"/><text x="${W - M.r}" y="${M.sub}" text-anchor="end" class="tk">Dashed line: ${esc(c.line.name.toLowerCase().replace('r²', 'R²'))}</text>`;
    for (const l of c.lines ?? []) s += `<path d="M${f.x(l.x0)} ${f.y(l.a + l.b * l.x0)}L${f.x(l.x1)} ${f.y(l.a + l.b * l.x1)}" class="ln k${l.g + 1}"${tip(`${G[l.g]}: fitted line, r = ${num(Math.sign(l.b) * Math.sqrt(l.r2))}, R² = ${num(l.r2)}`)}/>`;
    if (st > 1) s += `<text x="${M.l}" y="${H - 6}" class="tk">Showing 1 in ${st} points</text>`;
    return s;
  },
  /** Clustered or stacked bars: cats, series [{ name, vals }], mode cluster | stack | pct. */
  bars(c) {
    const n = c.cats.length, k = c.series.length, tot = c.cats.map((_, i) => c.series.reduce((a, q) => a + (q.vals[i] ?? 0), 0)), val = (q, i) => c.mode === 'pct' ? (tot[i] ? 100 * q.vals[i] / tot[i] : 0) : q.vals[i], show = (q, i) => c.mode === 'pct' ? `${q.vals[i]} (${num(val(q, i), 1)}%)` : Number.isInteger(q.vals[i]) ? q.vals[i] : num(q.vals[i], 2);
    const all = c.series.flatMap(q => q.vals.filter(x => x != null)), t = c.mode === 'pct' ? ticks(0, 100) : c.mode === 'stack' ? ticks(0, Math.max(...tot)) : ticks(Math.min(0, ...all), Math.max(0, ...all)), f = frame(c, t, null, c.cats, c.series.map(q => q.name)); let s = f.s;
    for (let i = 0; i < n; i++) {
      const mid = M.l + f.bw * (i + .5);
      if (c.mode === 'cluster') { const w = Math.min(24, f.bw * .84 / k); c.series.forEach((q, j) => { if (q.vals[i] != null) s += column(mid + (j - k / 2) * w + 1, Math.max(1, w - 2), f.y(q.vals[i]), f.y(0), `${c.cats[i]}, ${q.name}: ${show(q, i)}`, j + 1); }); }
      else { const w = Math.min(36, f.bw * .7), last = c.series.findLastIndex(q => q.vals[i]); let at = 0; c.series.forEach((q, j) => { const v = val(q, i); if (!v) return; const y0 = f.y(at) - (at ? 2 : 0), y1 = f.y(at += v), l = `${c.cats[i]}, ${q.name}: ${show(q, i)}`; if (y0 - y1 < .5) return; s += j === last ? column(mid - w / 2, w, y1, y0, l, j + 1) : `<rect x="${mid - w / 2}" y="${y1}" width="${w}" height="${y0 - y1}" class="mark f${j + 1}"${tip(l)}/>`; }); }
    }
    return s;
  },
  /** Lines over categories or numbers: xs, numeric, series [{ name, vals }]. A gap marks a missing value. */
  line(c) {
    const all = c.series.flatMap(q => q.vals.filter(x => x != null)), one = c.series.length === 1, f = frame(c, ticks(c.zero ? 0 : Math.min(...all), Math.max(...all)), c.numeric ? ticks(Math.min(...c.xs), Math.max(...c.xs), 7) : null, c.numeric ? null : c.xs, one ? null : c.series.map(q => q.name), true), X = i => c.numeric ? f.x(c.xs[i]) : M.l + f.bw * (i + .5), dots = c.xs.length <= 40; let s = f.s;
    c.series.forEach((q, j) => { let d = '', pen = false; q.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${f.y(v).toFixed(1)}`; pen = true; }); s += `<path d="${d}" class="ln k${j + 1}"/>`; });
    c.series.forEach((q, j) => q.vals.forEach((v, i) => { if (v == null) return; const lone = q.vals[i - 1] == null && q.vals[i + 1] == null, t = tip(`${one ? '' : q.name + ', '}${c.xs[i]}: ${Number.isInteger(v) ? v : num(v, 2)}`); s += dots || lone ? marker(X(i), f.y(v), S.size ?? 4.5, 'dot', j, t) : `<circle cx="${X(i)}" cy="${f.y(v)}" r="6" fill="transparent"${t}/>`; }));
    return s;
  },
  pie(c) {
    const tot = c.pts.reduce((a, p) => a + p.v, 0), cx = 190, cy = 196, r = 136; let s = `<text x="${M.l}" y="${M.head}" class="ct">${esc(short(c.title, Math.floor(72 * 14 / S.title)))}</text>`, a = -Math.PI / 2; const pt = q => `${(cx + r * Math.cos(q)).toFixed(2)} ${(cy + r * Math.sin(q)).toFixed(2)}`, y0 = cy - (c.pts.length - 1) * 13;
    c.pts.forEach((p, i) => {
      const b = a + 2 * Math.PI * p.v / tot, pc = num(100 * p.v / tot, 1) + '%', t = tip(`${p.name}: ${p.v} (${pc})`);
      s += p.v === tot ? `<circle cx="${cx}" cy="${cy}" r="${r}" class="slice f${i + 1}"${t}/>` : `<path d="M${cx} ${cy}L${pt(a)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${pt(b)}Z" class="slice f${i + 1}"${t}/>`; a = b;
      s += `<rect x="366" y="${y0 + i * 26 - 10}" width="12" height="12" rx="2" class="f${i + 1}"/><text x="386" y="${y0 + i * 26}" class="vl">${esc(short(p.name, 20))}</text><text x="${W - M.r}" y="${y0 + i * 26}" text-anchor="end" class="vl">${pc}</text>`;
    });
    return s;
  },
};
const CSS = `text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;fill:var(--ink2)}.ct{font-size:var(--ft,14px);font-weight:600;fill:var(--ink)}.tk{font-size:var(--fk,11.5px)}.ax{font-size:var(--fa,11.5px)}.vl{font-size:12px;fill:var(--ink)}.grid{stroke:var(--rule)}.mark{fill:var(--s1)}.dot{fill:var(--s1);stroke:var(--paper);stroke-width:2}.pt{fill:var(--s1);fill-opacity:.55}.ln{stroke:var(--s1);stroke-width:2;fill:none}.box{fill:var(--s1);fill-opacity:.18;stroke:var(--s1);stroke-width:1.5}.med{stroke-width:3}.ref{stroke:var(--ink2);stroke-width:1.5;stroke-dasharray:6 4;fill:none}.slice{stroke:var(--paper);stroke-width:2}${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `.f${i}{fill:var(--s${i})}.k${i}{stroke:var(--s${i})}`).join('')}.pto{stroke-width:1.5;fill:none;pointer-events:all}.doto{stroke-width:1.5;fill:var(--paper);pointer-events:all}.arm{stroke-width:1.8;fill:none;pointer-events:all}`;
const LIGHT = { '--ink2': '#5b6470', '--ink': '#191919', '--rule': '#e3e6ea', '--s1': '#257de0', '--s2': '#f47230', '--s3': '#00b894', '--s4': '#f2a600', '--s5': '#ee7fac', '--s6': '#008a17', '--s7': '#6a4ce2', '--s8': '#ec4647', '--paper': '#ffffff' };
let serial = 0;
const scope = (root, css) => css.replace(/(^|\})([^{}]+)\{/g, (_, a, b) => `${a}${b.split(',').map(q => `${root} ${q}`).join(',')}{`);
/** standalone=true fixes the light colours so the file can be used outside the app. */
export function chartSVG(c, standalone = false) {
  setup(c); const own = { ...LIGHT, ...styleVars(c) }, id = 'g' + ++serial; // the id keeps one graph's colours out of the others in an exported page
  const css = standalone ? scope('.' + id, CSS).replace(/var\((--\w+)(?:,[^)]*)?\)/g, (_, k) => own[k]) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(c.title)}" class="chart ${id}"><style>${css}</style>${standalone ? `<rect width="${W}" height="${H}" fill="#fff"/>` : ''}${DRAW[c.type](c)}</svg>`;
}
export const CHART_CSS = scope('.chart', CSS);
/** The numbers behind a chart, for the table view. */
export function chartTable(c) {
  const T = (head, rows) => ({ title: c.title, head, rows, stub: 1, notes: [] });
  if (c.type === 'hist') return T(['From', 'To', 'Frequency'], c.bins.map(b => [tk(b.x0), tk(b.x1), b.n]));
  if (c.type === 'bar') return T([c.x, c.y], c.pts.map(p => [p.name, Number.isInteger(p.v) ? p.v : num(p.v)]));
  if (c.type === 'means') return T([c.x, 'N', 'Mean', 'Lower', 'Upper'], c.pts.map(p => [p.name, p.n, num(p.v), num(p.lo), num(p.hi)]));
  if (c.type === 'box') return T([c.x || 'Group', 'N', 'Lower whisker', 'Lower hinge', 'Median', 'Upper hinge', 'Upper whisker', 'Outliers'], c.groups.map(g => [g.name, g.n, num(g.lo), num(g.q1), num(g.median), num(g.q3), num(g.hi), g.out.length]));
  if (c.type === 'pie') { const n = c.pts.reduce((a, p) => a + p.v, 0); return T([c.x, 'Frequency', 'Percent'], c.pts.map(p => [p.name, p.v, num(100 * p.v / n, 1)])); }
  if (c.series) return T([c.x, ...c.series.map(q => q.name)], (c.cats ?? c.xs).map((x, i) => [x, ...c.series.map(q => Number.isInteger(q.vals[i]) ? q.vals[i] : num(q.vals[i]))]));
  if (c.groups) return T([c.x, c.y, 'Group'], c.pts.slice(0, 500).map(p => [num(p[0]), num(p[1]), c.groups[p[2]]]));
  return T([c.x, c.y], c.pts.slice(0, 500).map(p => p.map(v => num(v))));
}
