// Analysis menu: dialog definitions plus the code that turns raw statistics into output tables.
import * as S from './stats.js';
import { normInv } from './dist.js';
import { activeRows, valueLabel } from './data.js';

export function num(x, d = 3) {
  if (x == null || Number.isNaN(x)) return '';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  const a = Math.abs(x), s = a !== 0 && (a >= 1e9 || a < 0.5 * 10 ** -d) ? x.toExponential(2) : x.toFixed(d);
  return s.replaceAll('-', '−').replace(/^−(0\.?0*)$/, '$1');
}
export const pv = p => p == null || Number.isNaN(p) ? '' : p < 0.001 ? '<.001' : p.toFixed(3).replace(/^0/, '');
const pEq = p => p < 0.001 ? 'p < .001' : 'p = ' + pv(p);
const verdict = (p, yes, no, al = 0.05) => p < al ? yes : no;
const tab = (title, head, rows, o = {}) => ({ title, head, rows, stub: 1, notes: [], ...o });
const title = v => v.label || v.name;
class Need extends Error {}
const need = (c, m) => { if (!c) throw new Need(m); };

/** Access to data for the current filter; missing values become null. */
class Ctx {
  constructor(ds, sel, opt) { this.ds = ds; this.opt = opt; this.rows = activeRows(ds); this.sel = sel; this.conf = Math.min(99.9, Math.max(50, Number(opt.conf) || 95)) / 100; }
  list(slot) { return (this.sel[slot] ?? []).map(id => this.ds.vars.find(v => v.id === id)).filter(Boolean); }
  one(slot) { return this.list(slot)[0]; }
  col(v) { const m = new Set(v.missing); return this.rows.map(i => { const x = v.data[i]; return x == null || m.has(x) ? null : x; }); }
  /** Columns with every case that lacks a value in any of them removed. */
  complete(vars) { const c = vars.map(v => this.col(v)), keep = this.rows.map((_, i) => c.every(a => a[i] !== null)); return c.map(a => a.filter((_, i) => keep[i])); }
  valid(v) { return this.col(v).filter(x => x !== null); }
  groups(y, g) {
    const [a, b] = this.complete([y, g]), lv = levels(b);
    return { levels: lv, names: lv.map(l => valueLabel(g, l)), data: lv.map(l => a.filter((_, i) => b[i] === l)) };
  }
}
const levels = a => [...new Set(a)].sort((x, y) => typeof x === 'number' ? x - y : String(x).localeCompare(String(y)));
const ciHead = c => { const k = +(c * 100).toFixed(1); return [`${k}% CI lower`, `${k}% CI upper`]; };
const CONF = { id: 'conf', label: 'Confidence level (%)', type: 'number', value: 95, min: 50, max: 99.9, step: 0.1 };
const chk = (id, label, value = false) => ({ id, label, type: 'check', value });
const NUMS = { type: 'numeric' };
const desTable = (names, data, first, t = 'Group statistics', conf = .95) => tab(t, [first, 'N', 'Mean', 'Std. deviation', 'Std. error', ...ciHead(conf)],
  names.map((n, i) => { const d = S.describe(data[i], conf); return [n, d.n, num(d.mean), num(d.sd), num(d.se), num(d.lo), num(d.hi)]; }));
const meansChart = (names, data, y, x, conf = .95) => ({ type: 'means', title: `Mean ${title(y)} by ${title(x)}`, x: title(x), y: title(y), note: `Bars show ${+(conf * 100).toFixed(1)}% confidence intervals.`,
  pts: names.map((n, i) => { const d = S.describe(data[i], conf); return { name: n, v: d.mean, lo: d.lo, hi: d.hi, n: d.n }; }) });
export function histogram(a, t, x, normal) {
  const [lo, hi] = S.minmax(a), n = a.length, d = S.describe(a);
  const raw = lo === hi ? 1 : Math.max(2 * (d.q3 - d.q1) / Math.cbrt(n), (hi - lo) / 40) || (hi - lo) / 10, e = 10 ** Math.floor(Math.log10(raw));
  const w = [1, 2, 2.5, 5, 10].find(m => m * e >= raw * 0.999) * e, s = Math.floor(lo / w), k = Math.floor(hi / w) - s + 1;
  const bins = Array.from({ length: k }, (_, i) => ({ x0: +((s + i) * w).toPrecision(12), x1: +((s + i + 1) * w).toPrecision(12), n: 0 }));
  for (const v of a) bins[Math.min(k - 1, Math.max(0, Math.floor(v / w + 1e-9) - s))].n++;
  return { type: 'hist', title: t, x, bins, normal: normal && d.sd > 0 ? { mean: d.mean, sd: d.sd, n: n * w } : null };
}
const boxChart = (names, data, t, y, x) => ({ type: 'box', title: t, x, y, groups: names.map((n, i) => ({ name: n, ...S.boxStats(data[i]) })) });
/** Counts, or means of v, for each level of g, split into one series per level of s. */
function seriesOf(c, g, s, v, max) {
  const d = c.complete([g, ...(s ? [s] : []), ...(v ? [v] : [])]), a = d[0], b = s ? d[1] : null, y = v ? d.at(-1) : null, lv = levels(a), ls = s ? levels(b) : [null]; need(a.length, 'There are no cases with every value present.');
  need(lv.length <= max, `${g.name} has ${lv.length} different values. This graph takes up to ${max}.`); need(ls.length <= 8, `${s?.name} has ${ls.length} groups. A graph can show up to 8 colours, so recode it or select fewer cases.`);
  const ia = new Map(lv.map((l, i) => [l, i])), ib = new Map(ls.map((l, i) => [l, i])), n = ls.map(() => lv.map(() => 0)), t = ls.map(() => lv.map(() => 0)); a.forEach((x, i) => { const j = s ? ib.get(b[i]) : 0, k = ia.get(x); n[j][k]++; if (y) t[j][k] += y[i]; });
  return { levels: lv, names: lv.map(l => valueLabel(g, l)), series: ls.map((l, j) => ({ name: s ? valueLabel(s, l) : v ? `Mean ${title(v)}` : 'Frequency', vals: lv.map((_, k) => v ? (n[j][k] ? t[j][k] / n[j][k] : null) : n[j][k]) })) };
}
const twoGroups = (c, y, g) => { const G = c.groups(y, g); need(G.levels.length === 2, `${g.name} must have exactly two groups, but it has ${G.levels.length} for ${y.name}. Use Data > Select cases to keep two of them.`); return G; };

export const PROCS = [
{ id: 'freq', menu: 'Descriptive statistics', name: 'Frequencies', slots: [{ id: 'v', label: 'Variables', multi: true }],
  options: [chk('stats', 'Summary statistics for numeric variables'), chk('chart', 'Bar chart', true)],
  run(c) { const tables = [], charts = [];
    for (const v of c.list('v')) { const col = c.col(v), ok = col.filter(x => x !== null), lv = levels(ok), m = new Map(); ok.forEach(x => m.set(x, (m.get(x) ?? 0) + 1)); let cum = 0;
      const rows = lv.map(l => { const n = m.get(l); cum += n; return [valueLabel(v, l), n, num(100 * n / col.length, 1), num(100 * n / ok.length, 1), num(100 * cum / ok.length, 1)]; });
      rows.push({ total: true, cells: ['Valid total', ok.length, num(100 * ok.length / col.length, 1), ok.length ? '100.0' : '', ''] });
      if (ok.length < col.length) rows.push(['Missing', col.length - ok.length, num(100 * (col.length - ok.length) / col.length, 1), '', '']);
      tables.push(tab(title(v), ['Value', 'Frequency', 'Percent', 'Valid percent', 'Cumulative percent'], rows));
      if (c.opt.stats && v.type === 'numeric' && ok.length) { const d = S.describe(ok); tables.push(tab(`${title(v)}: statistics`, ['Statistic', 'Value'], [['Mean', num(d.mean)], ['Median', num(d.median)], ['Mode', valueLabel(v, lv.reduce((a, b) => m.get(b) > m.get(a) ? b : a))], ['Std. deviation', num(d.sd)], ['Minimum', num(d.min)], ['Maximum', num(d.max)]])); }
      if (c.opt.chart && lv.length && lv.length <= 40) charts.push({ type: 'bar', title: title(v), x: title(v), y: 'Frequency', pts: lv.map(l => ({ name: valueLabel(v, l), v: m.get(l) })) });
    } return { tables, charts }; } },
{ id: 'desc', menu: 'Descriptive statistics', name: 'Descriptives', slots: [{ id: 'v', label: 'Variables', multi: true, ...NUMS }], options: [chk('shape', 'Skewness and kurtosis', true)],
  run(c) { const sh = c.opt.shape;
    return { tables: [tab('Descriptive statistics', ['Variable', 'N', 'Minimum', 'Maximum', 'Mean', 'Std. deviation', 'Variance', ...(sh ? ['Skewness', 'SE', 'Kurtosis', 'SE'] : [])],
      c.list('v').map(v => { const d = S.describe(c.valid(v)); return [title(v), d.n, num(d.min, 2), num(d.max, 2), num(d.mean), num(d.sd), num(d.variance), ...(sh ? [num(d.skew), num(d.seSkew), num(d.kurt), num(d.seKurt)] : [])]; }))] }; } },
{ id: 'explore', menu: 'Descriptive statistics', name: 'Explore and test normality', slots: [{ id: 'v', label: 'Dependent variables', multi: true, ...NUMS }, { id: 'g', label: 'Split by (optional)', optional: true }],
  options: [chk('hist', 'Histograms', true), chk('qq', 'Normal Q–Q plots', true), chk('box', 'Box plots', true), CONF],
  run(c) { const g = c.one('g'), tables = [], charts = [], norm = [];
    for (const v of c.list('v')) { const G = g ? c.groups(v, g) : { names: ['All cases'], data: [c.valid(v)] }; need(G.data.length && G.data.every(d => d.length), `${v.name} has no valid values.`); need(G.data.length <= 30, `${g?.name} has too many groups to explore.`);
      const ds = G.data.map(d => S.describe(d, c.conf)), R = (n, f) => [n, ...ds.map(f)], [lo, hi] = ciHead(c.conf);
      tables.push(tab(title(v), ['Statistic', ...G.names], [R('N', d => d.n), R('Mean', d => num(d.mean)), R('Std. error', d => num(d.se)), R(lo, d => num(d.lo)), R(hi, d => num(d.hi)), R('Median', d => num(d.median)), R('Variance', d => num(d.variance)), R('Std. deviation', d => num(d.sd)),
        R('Minimum', d => num(d.min)), R('25th percentile', d => num(d.q1)), R('75th percentile', d => num(d.q3)), R('Maximum', d => num(d.max)), R('Interquartile range', d => num(d.q3 - d.q1)), R('Skewness', d => num(d.skew)), R('Kurtosis', d => num(d.kurt))]));
      G.data.forEach((d, i) => { const w = S.shapiro(d), nm = title(v) + (g ? `: ${G.names[i]}` : ''); norm.push([nm, num(w.W), w.n, pv(w.p)]);
        if (c.opt.hist) charts.push(histogram(d, nm, title(v), true));
        if (c.opt.qq && ds[i].sd > 0) charts.push({ type: 'scatter', title: `Normal Q–Q plot: ${nm}`, x: 'Observed value', y: 'Expected normal value', pts: Array.from(ds[i].sorted, (x, k) => [x, ds[i].mean + ds[i].sd * normInv((k + 1 - .375) / (d.length + .25))]), line: { a: 0, b: 1, name: 'Normal' } }); });
      if (c.opt.box) charts.push(boxChart(G.names, G.data, `${title(v)}${g ? ' by ' + title(g) : ''}`, title(v), g ? title(g) : ''));
    }
    tables.splice(c.list('v').length, 0, tab('Shapiro–Wilk test of normality', ['Variable', 'W', 'N', 'p'], norm, { notes: ['A small p value suggests that the data are not normally distributed. The test needs 3 to 5,000 cases.'] }));
    return { tables, charts }; } },
{ id: 'crosstab', menu: 'Descriptive statistics', name: 'Crosstabs and chi-square', slots: [{ id: 'r', label: 'Row variable' }, { id: 'c', label: 'Column variable' }],
  options: [chk('exp', 'Expected counts'), chk('rowp', 'Row percentages', true), chk('colp', 'Column percentages')],
  run(c) { const r = c.one('r'), k = c.one('c'), [a, b] = c.complete([r, k]), la = levels(a), lb = levels(b); need(a.length, 'There are no cases with both values present.'); need(la.length <= 100 && lb.length <= 50, 'These variables have too many different values for a table.');
    const O = la.map(() => lb.map(() => 0)), ia = new Map(la.map((l, i) => [l, i])), ib = new Map(lb.map((l, i) => [l, i])); a.forEach((x, i) => O[ia.get(x)][ib.get(b[i])]++);
    const X = S.crosstab(O), rows = [];
    la.forEach((l, i) => { rows.push([valueLabel(r, l), 'Count', ...O[i], X.R[i]]);
      if (c.opt.exp) rows.push(['', 'Expected', ...X.E[i].map(e => num(e, 1)), num(X.R[i], 1)]);
      if (c.opt.rowp) rows.push(['', 'Row %', ...O[i].map(o => num(100 * o / X.R[i], 1)), '100.0']);
      if (c.opt.colp) rows.push(['', 'Column %', ...O[i].map((o, j) => num(100 * o / X.C[j], 1)), num(100 * X.R[i] / X.N, 1)]); });
    rows.push({ total: true, cells: ['Total', 'Count', ...X.C, X.N] });
    const tables = [tab(`${title(r)} by ${title(k)}`, [title(r), '', ...lb.map(l => valueLabel(k, l)), 'Total'], rows, { stub: 2 })]; if (!X.df) return { tables, summary: 'A test needs at least two categories in each variable.' };
    const T = [['Pearson chi-square', num(X.x2), X.df, pv(X.p)], ['Likelihood ratio', num(X.g2), X.df, pv(X.pg)]], M = [["Cramér's V", num(X.v)]];
    if (X.fisher != null) { T.push(['Continuity correction', num(X.yates), 1, pv(X.pYates)], ["Fisher's exact test", '', '', pv(X.fisher)]); M.push(['Phi', num(X.phi)], ['Odds ratio', num(X.or)]); }
    tables.push(tab('Tests of association', ['Test', 'Value', 'df', 'p (two-sided)'], T, { notes: [`${X.low} of ${X.cells} cells (${num(100 * X.low / X.cells, 1)}%) have an expected count below 5. The smallest is ${num(X.minE, 2)}.`] }), tab('Effect size', ['Measure', 'Value'], M));
    return { tables, summary: `${verdict(X.p, 'There is a statistically significant association', 'There is no statistically significant association')} between ${title(r)} and ${title(k)}, χ²(${X.df}, N = ${X.N}) = ${num(X.x2, 2)}, ${pEq(X.p)}, Cramér's V = ${num(X.v, 2)}.` + (X.low / X.cells > .2 ? ' Many expected counts are small, so treat the chi-square result with caution.' : '') }; } },
{ id: 't1', menu: 'Compare means', name: 'One-sample t test', slots: [{ id: 'v', label: 'Test variables', multi: true, ...NUMS }], options: [{ id: 'mu', label: 'Test value', type: 'number', value: 0, step: 'any' }, CONF],
  run(c) { const mu = Number(c.opt.mu) || 0, L = c.list('v').map(v => { const d = c.valid(v); need(d.length > 1, `${v.name} needs at least two valid values.`); return [v, S.tOne(d, mu, c.conf)]; });
    return { tables: [tab('One-sample statistics', ['Variable', 'N', 'Mean', 'Std. deviation', 'Std. error'], L.map(([v, r]) => [title(v), r.n, num(r.mean), num(r.sd), num(r.se)])),
      tab(`One-sample test (test value = ${mu})`, ['Variable', 't', 'df', 'p (two-sided)', 'Mean difference', ...ciHead(c.conf), "Cohen's d"], L.map(([v, r]) => [title(v), num(r.t), r.df, pv(r.p), num(r.diff), num(r.lo), num(r.hi), num(r.d)]))],
      summary: L.map(([v, r]) => `The mean of ${title(v)} (${num(r.mean, 2)}) ${verdict(r.p, 'differs significantly', 'does not differ significantly')} from ${mu}, t(${r.df}) = ${num(r.t, 2)}, ${pEq(r.p)}, d = ${num(r.d, 2)}.`).join(' ') }; } },
{ id: 't2', menu: 'Compare means', name: 'Independent-samples t test', slots: [{ id: 'v', label: 'Test variables', multi: true, ...NUMS }, { id: 'g', label: 'Grouping variable (two groups)' }], options: [CONF, chk('chart', 'Chart of means', true)],
  run(c) { const g = c.one('g'), tables = [], charts = [], sm = [];
    for (const v of c.list('v')) { const G = twoGroups(c, v, g); need(G.data.every(d => d.length > 1), `Each group needs at least two values of ${v.name}.`); const r = S.tInd(...G.data, c.conf), row = (n, t) => [n, num(t.t), num(t.df, Number.isInteger(t.df) ? 0 : 2), pv(t.p), num(t.diff), num(t.se), num(t.lo), num(t.hi)];
      tables.push(desTable(G.names, G.data, title(g), `${title(v)}: group statistics`, c.conf), tab(`${title(v)}: Levene's test for equal variances`, ['', 'F', 'df1', 'df2', 'p'], [['Based on mean', num(r.levene.F), r.levene.df1, r.levene.df2, pv(r.levene.p)]]),
        tab(`${title(v)}: independent-samples test`, ['Assumption', 't', 'df', 'p (two-sided)', 'Mean difference', 'Std. error', ...ciHead(c.conf)], [row('Equal variances', r.equal), row('Unequal variances (Welch)', r.welch)], { notes: [`Cohen's d = ${num(r.d)}, using the pooled standard deviation.`] }));
      if (c.opt.chart) charts.push(meansChart(G.names, G.data, v, g, c.conf));
      const w = r.welch; sm.push(`Mean ${title(v)} ${verdict(w.p, 'differs significantly', 'does not differ significantly')} between ${G.names[0]} (${num(S.mean(G.data[0]), 2)}) and ${G.names[1]} (${num(S.mean(G.data[1]), 2)}), Welch's t(${num(w.df, 1)}) = ${num(w.t, 2)}, ${pEq(w.p)}, d = ${num(r.d, 2)}.`); }
    return { tables, charts, summary: sm.join(' ') }; } },
{ id: 'tp', menu: 'Compare means', name: 'Paired-samples t test', slots: [{ id: 'a', label: 'First measurement', ...NUMS }, { id: 'b', label: 'Second measurement', ...NUMS }], options: [CONF],
  run(c) { const A = c.one('a'), B = c.one('b'), [a, b] = c.complete([A, B]); need(a.length > 1, 'At least two complete pairs are needed.'); const r = S.tPaired(a, b, c.conf), q = S.pearson(a, b);
    return { tables: [desTable([title(A), title(B)], [a, b], 'Variable', 'Paired statistics', c.conf), tab('Paired-samples test', ['Pair', 'Mean difference', 'Std. deviation', 'Std. error', ...ciHead(c.conf), 't', 'df', 'p (two-sided)'], [[`${title(A)} − ${title(B)}`, num(r.diff), num(r.sd), num(r.se), num(r.lo), num(r.hi), num(r.t), r.df, pv(r.p)]], { notes: [`Correlation between the measurements: r = ${num(q.r)}, ${pEq(q.p)}. Cohen's d = ${num(r.d)}.`] })],
      summary: `${title(A)} and ${title(B)} ${verdict(r.p, 'differ significantly', 'do not differ significantly')} on average (difference ${num(r.diff, 2)}), t(${r.df}) = ${num(r.t, 2)}, ${pEq(r.p)}, d = ${num(r.d, 2)}.` }; } },
{ id: 'anova', menu: 'Compare means', name: 'One-way ANOVA', slots: [{ id: 'v', label: 'Dependent variables', multi: true, ...NUMS }, { id: 'g', label: 'Factor' }],
  options: [{ id: 'post', label: 'Post hoc comparisons', type: 'select', value: 'tukey', choices: [['none', 'None'], ['tukey', 'Tukey HSD'], ['bonferroni', 'Bonferroni'], ['gameshowell', 'Games–Howell (unequal variances)']] }, chk('chart', 'Chart of means', true), CONF],
  run(c) { const g = c.one('g'), tables = [], charts = [], sm = [];
    for (const v of c.list('v')) { const G = c.groups(v, g); need(G.data.length > 1, `${g.name} needs at least two groups.`); need(G.data.length <= 50, `${g.name} has ${G.data.length} groups. Choose a grouping variable.`); need(G.data.every(d => d.length > 1), `Each group needs at least two values of ${v.name}.`);
      const r = S.anova1(G.data), w = S.anovaWelch(G.data), l = S.levene(G.data); need(r.msw > 0, `${v.name} does not vary within the groups.`);
      tables.push(desTable(G.names, G.data, title(g), `${title(v)}: descriptives`, c.conf), tab(`${title(v)}: ANOVA`, ['Source', 'Sum of squares', 'df', 'Mean square', 'F', 'p'], [['Between groups', num(r.ssb), r.df1, num(r.msb), num(r.F), pv(r.p)], ['Within groups', num(r.ssw), r.df2, num(r.msw), '', ''], { total: true, cells: ['Total', num(r.sst), r.df1 + r.df2, '', '', ''] }], { notes: [`Eta squared = ${num(r.eta2)}.`] }),
        tab(`${title(v)}: checks for unequal variances`, ['Test', 'F', 'df1', 'df2', 'p'], [["Levene's test", num(l.F), l.df1, l.df2, pv(l.p)], ["Welch's ANOVA", num(w.F), w.df1, num(w.df2, 2), pv(w.p)]]));
      if (c.opt.post !== 'none') { const nm = { tukey: 'Tukey HSD', bonferroni: 'Bonferroni', gameshowell: 'Games–Howell' }[c.opt.post]; tables.push(tab(`${title(v)}: ${nm} comparisons`, ['Comparison', 'Mean difference', 'Std. error', 'Adjusted p', ...ciHead(c.conf)], S.postHoc(G.data, c.opt.post, c.conf).map(q => [`${G.names[q.i]} − ${G.names[q.j]}`, num(q.diff), num(q.se), pv(q.p), num(q.lo), num(q.hi)]))); }
      if (c.opt.chart) charts.push(meansChart(G.names, G.data, v, g, c.conf));
      sm.push(`Mean ${title(v)} ${verdict(r.p, 'differs significantly', 'does not differ significantly')} between groups of ${title(g)}, F(${r.df1}, ${r.df2}) = ${num(r.F, 2)}, ${pEq(r.p)}, η² = ${num(r.eta2, 2)}.` + (l.p < .05 ? ' The variances look unequal, so prefer the Welch result and Games–Howell comparisons.' : '')); }
    return { tables, charts, summary: sm.join(' ') }; } },
{ id: 'glm', menu: 'Compare means', name: 'Factorial ANOVA and ANCOVA', slots: [{ id: 'v', label: 'Dependent variable', ...NUMS }, { id: 'f', label: 'Fixed factors', multi: true, max: 4 }, { id: 'x', label: 'Covariates (optional)', multi: true, optional: true, ...NUMS }], options: [],
  run(c) { const v = c.one('v'), F = c.list('f'), X = c.list('x'), d = c.complete([v, ...F, ...X]); need(d[0].length > 2, 'There are too few complete cases.');
    const lv = F.map((_, i) => levels(d[i + 1])); lv.forEach((l, i) => { need(l.length > 1, `${F[i].name} needs at least two groups.`); need(l.length <= 30, `${F[i].name} has too many groups to be a factor.`); }); need(lv.reduce((a, l) => a * l.length, 1) <= 200, 'These factors have too many combinations.');
    const r = S.glm(d[0], F.map((_, i) => { const m = new Map(lv[i].map((l, k) => [l, k])); return d[i + 1].map(x => m.get(x)); }), lv.map(l => l.length), d.slice(1 + F.length)); need(!r.error, r.error);
    const nm = e => e.intercept ? 'Intercept' : e.cov != null ? title(X[e.cov]) : e.which.map(j => title(F[j])).join(' × '), row = (n, e) => [n, num(e.ss), e.df, num(e.ms), num(e.F), pv(e.p), num(e.eta)];
    const cells = new Map(); d[0].forEach((y, i) => { const k = JSON.stringify(F.map((_, j) => lv[j].indexOf(d[j + 1][i]))); (cells.get(k) ?? cells.set(k, []).get(k)).push(y); });
    const ks = [...cells.keys()].map(k => JSON.parse(k)).sort((a, b) => { const i = a.findIndex((x, j) => x !== b[j]); return i < 0 ? 0 : a[i] - b[i]; });
    return { tables: [tab(`Descriptive statistics: ${title(v)}`, [...F.map(title), 'N', 'Mean', 'Std. deviation'], ks.map(k => { const q = S.describe(cells.get(JSON.stringify(k))); return [...k.map((x, j) => valueLabel(F[j], lv[j][x])), q.n, num(q.mean), num(q.sd)]; }), { stub: F.length }),
      tab('Tests of between-subjects effects', ['Source', 'Type III SS', 'df', 'Mean square', 'F', 'p', 'Partial η²'], [row('Corrected model', r.model), ...r.effects.map(e => row(nm(e), e)), ['Error', num(r.sse), r.dfe, num(r.mse), '', '', ''], ['Total', num(r.total), r.n, '', '', '', ''], { total: true, cells: ['Corrected total', num(r.sst), r.n - 1, '', '', '', ''] }], { notes: [`R² = ${num(r.r2)}, adjusted R² = ${num(r.adjR2)}.`] })],
      summary: r.effects.filter(e => !e.intercept).map(e => `${nm(e)}: ${verdict(e.p, 'significant', 'not significant')}, F(${e.df}, ${r.dfe}) = ${num(e.F, 2)}, ${pEq(e.p)}, partial η² = ${num(e.eta, 2)}.`).join(' ') }; } },
{ id: 'corr', menu: 'Correlation and regression', name: 'Bivariate correlation', slots: [{ id: 'v', label: 'Variables', multi: true, min: 2, ...NUMS }], options: [{ id: 'm', label: 'Coefficient', type: 'select', value: 'pearson', choices: [['pearson', 'Pearson'], ['spearman', "Spearman's rho"], ['kendall', "Kendall's tau-b"]] }],
  run(c) { const V = c.list('v'), f = S[c.opt.m] ?? S.pearson, rows = [], D = V.map(v => c.col(v)); need(c.opt.m !== 'kendall' || c.rows.length <= 10000, "Kendall's tau-b is limited to 10,000 cases.");
    const M = V.map(() => []); V.forEach((_, i) => V.forEach((_, j) => { if (j < i) { M[i][j] = M[j][i]; return; } const k = D[i].map((x, q) => x !== null && D[j][q] !== null), a = D[i].filter((_, q) => k[q]), b = D[j].filter((_, q) => k[q]); M[i][j] = i === j ? { r: 1, n: a.length } : f(a, b); }));
    V.forEach((v, i) => rows.push([title(v), 'r', ...M[i].map((m, j) => i === j ? '1' : num(m.r) + (m.p < .01 ? '**' : m.p < .05 ? '*' : ''))], ['', 'p', ...M[i].map(m => pv(m.p))], ['', 'N', ...M[i].map(m => m.n)]));
    const m = M[0][1], nm = { pearson: 'r', spearman: 'ρ', kendall: 'τ' }[c.opt.m];
    return { tables: [tab({ pearson: 'Pearson correlations', spearman: 'Spearman rank correlations', kendall: "Kendall's tau-b correlations" }[c.opt.m], ['', '', ...V.map(title)], rows, { stub: 2, notes: ['* p < .05, ** p < .01, two-sided. Each pair uses every case that has both values.'] })],
      summary: V.length === 2 && m.p >= 0 ? `${title(V[0])} and ${title(V[1])} ${verdict(m.p, 'are significantly correlated', 'are not significantly correlated')}, ${nm} = ${num(m.r, 2)}, ${pEq(m.p)}, N = ${m.n}.` : '' }; } },
{ id: 'reg', menu: 'Correlation and regression', name: 'Linear regression', slots: [{ id: 'y', label: 'Dependent variable', ...NUMS }, { id: 'x', label: 'Predictors', multi: true, ...NUMS }], options: [chk('plots', 'Residual plots', true), CONF],
  run(c) { const Y = c.one('y'), X = c.list('x'), [y, ...xs] = c.complete([Y, ...X]), r = S.linreg(xs, y, c.conf); need(!r.error, r.error); need(r.sst > 0, `${Y.name} has the same value for every case.`);
    const charts = []; if (X.length === 1) charts.push({ type: 'scatter', title: `${title(Y)} by ${title(X[0])}`, x: title(X[0]), y: title(Y), pts: xs[0].map((v, i) => [v, y[i]]), line: { a: r.coef[0].b, b: r.coef[1].b, name: 'Fitted line' } });
    if (c.opt.plots) charts.push({ type: 'scatter', title: 'Residuals by predicted value', x: 'Predicted value', y: 'Residual', pts: r.pred.map((v, i) => [v, r.resid[i]]), line: { a: 0, b: 0, name: 'Zero' } }, histogram(r.resid, 'Distribution of residuals', 'Residual', true));
    return { tables: [tab('Model summary', ['R', 'R²', 'Adjusted R²', 'Std. error of estimate', 'Durbin–Watson', 'N'], [[num(Math.sqrt(r.r2)), num(r.r2), num(r.adjR2), num(r.see), num(r.dw), r.n]], { stub: 0 }),
      tab('ANOVA', ['Source', 'Sum of squares', 'df', 'Mean square', 'F', 'p'], [['Regression', num(r.ssr), r.k, num(r.ssr / r.k), num(r.F), pv(r.p)], ['Residual', num(r.sse), r.df, num(r.mse), '', ''], { total: true, cells: ['Total', num(r.sst), r.n - 1, '', '', ''] }]),
      tab(`Coefficients for ${title(Y)}`, ['Term', 'B', 'Std. error', 'Beta', 't', 'p', ...ciHead(c.conf), 'VIF'], r.coef.map((k, i) => [i ? title(X[i - 1]) : '(Constant)', num(k.b), num(k.se), num(k.beta), num(k.t), pv(k.p), num(k.lo), num(k.hi), num(k.vif)]))], charts,
      summary: `The model ${verdict(r.p, 'is statistically significant', 'is not statistically significant')} and explains ${num(100 * r.r2, 1)}% of the variance in ${title(Y)}, F(${r.k}, ${r.df}) = ${num(r.F, 2)}, ${pEq(r.p)}.` + (r.coef.some(k => k.vif > 10) ? ' Some predictors have a VIF above 10, so their individual coefficients are unstable.' : '') }; } },
{ id: 'logit', menu: 'Correlation and regression', name: 'Binary logistic regression', slots: [{ id: 'y', label: 'Outcome (two values)' }, { id: 'x', label: 'Predictors', multi: true, ...NUMS }], options: [CONF],
  run(c) { const Y = c.one('y'), X = c.list('x'), [y, ...xs] = c.complete([Y, ...X]), lv = levels(y); need(lv.length === 2, `${Y.name} must have exactly two values, but it has ${lv.length}.`);
    const r = S.logistic(xs, y.map(v => v === lv[1] ? 1 : 0), c.conf); need(!r.error, r.error); const T = r.table, nm = lv.map(l => valueLabel(Y, l)), pc = (a, b) => num(100 * a / b, 1), ok = 100 * (T[0][0] + T[1][1]) / r.n;
    return { tables: [tab('Model fit', ['−2 log likelihood', 'Chi-square', 'df', 'p', 'Cox & Snell R²', 'Nagelkerke R²', 'N'], [[num(r.m2ll), num(r.chi2), r.df, pv(r.p), num(r.coxSnell), num(r.nagelkerke), r.n]], { stub: 0, notes: [`The model predicts the probability of ${title(Y)} = ${nm[1]}.`] }),
      tab('Coefficients', ['Term', 'B', 'Std. error', 'Wald', 'df', 'p', 'Exp(B)', ...ciHead(c.conf)], r.coef.map((k, i) => [i ? title(X[i - 1]) : '(Constant)', num(k.b), num(k.se), num(k.wald), 1, pv(k.p), num(k.exp), i ? num(k.lo) : '', i ? num(k.hi) : '']), { notes: ['Exp(B) is the odds ratio; its confidence interval is shown.'] }),
      tab('Classification (cut-off 0.5)', ['Observed', `Predicted ${nm[0]}`, `Predicted ${nm[1]}`, 'Correct %'], [[nm[0], ...T[0], pc(T[0][0], T[0][0] + T[0][1])], [nm[1], ...T[1], pc(T[1][1], T[1][0] + T[1][1])], { total: true, cells: ['Overall', '', '', num(ok, 1)] }])],
      summary: `The model ${verdict(r.p, 'predicts', 'does not significantly predict')} ${title(Y)}${r.p < .05 ? ' better than chance' : ''}, χ²(${r.df}) = ${num(r.chi2, 2)}, ${pEq(r.p)}, Nagelkerke R² = ${num(r.nagelkerke, 2)}. It classifies ${num(ok, 1)}% of cases correctly.` }; } },
{ id: 'mw', menu: 'Nonparametric tests', name: 'Mann–Whitney U', slots: [{ id: 'v', label: 'Test variables', multi: true, ...NUMS }, { id: 'g', label: 'Grouping variable (two groups)' }], options: [],
  run(c) { const g = c.one('g'), L = c.list('v').map(v => { const G = twoGroups(c, v, g); return { v, G, r: S.mannWhitney(...G.data) }; });
    return { tables: [tab('Ranks', ['Variable', title(g), 'N', 'Median', 'Mean rank', 'Sum of ranks'], L.flatMap(({ v, G, r }) => [0, 1].map(i => [i ? '' : title(v), G.names[i], G.data[i].length, num(S.median(G.data[i])), num([r.R1 / r.n1, r.R2 / r.n2][i], 2), num([r.R1, r.R2][i], 1)])), { stub: 2 }),
      tab('Test statistics', ['Variable', 'U', 'Z', 'p (asymptotic)', 'p (exact)', 'Effect size r'], L.map(({ v, r }) => [title(v), num(r.U, 1), num(r.z), pv(r.p), r.exact == null ? '' : pv(r.exact), num(r.r)]), { notes: ['The exact p value is shown for smaller samples without ties.'] })],
      summary: L.map(({ v, r }) => { const p = r.exact ?? r.p; return `${title(v)} ${verdict(p, 'differs significantly', 'does not differ significantly')} between the two groups, U = ${num(r.U, 1)}, ${pEq(p)}, r = ${num(r.r, 2)}.`; }).join(' ') }; } },
{ id: 'wx', menu: 'Nonparametric tests', name: 'Wilcoxon signed-rank', slots: [{ id: 'a', label: 'First measurement', ...NUMS }, { id: 'b', label: 'Second measurement', ...NUMS }], options: [],
  run(c) { const A = c.one('a'), B = c.one('b'), [a, b] = c.complete([A, B]), r = S.wilcoxon(a, b); need(r.n > 0, 'Every pair is identical or incomplete, so there is nothing to test.');
    return { tables: [tab(`Ranks: ${title(B)} − ${title(A)}`, ['', 'N', 'Mean rank', 'Sum of ranks'], [['Negative ranks', r.nNeg, num(r.neg / r.nNeg, 2), num(r.neg, 1)], ['Positive ranks', r.nPos, num(r.pos / r.nPos, 2), num(r.pos, 1)], ['Ties', r.nTie, '', '']]), tab('Test statistics', ['Z', 'p (asymptotic)', 'Effect size r'], [[num(r.z), pv(r.p), num(r.r)]], { stub: 0 })],
      summary: `${title(A)} and ${title(B)} ${verdict(r.p, 'differ significantly', 'do not differ significantly')}, Z = ${num(r.z, 2)}, ${pEq(r.p)}, r = ${num(r.r, 2)}.` }; } },
{ id: 'kw', menu: 'Nonparametric tests', name: 'Kruskal–Wallis H', slots: [{ id: 'v', label: 'Test variables', multi: true, ...NUMS }, { id: 'g', label: 'Grouping variable' }], options: [],
  run(c) { const g = c.one('g'), L = c.list('v').map(v => { const G = c.groups(v, g); need(G.data.length > 1, `${g.name} needs at least two groups.`); return { v, G, r: S.kruskal(G.data) }; });
    return { tables: [tab('Ranks', ['Variable', title(g), 'N', 'Median', 'Mean rank'], L.flatMap(({ v, G, r }) => G.names.map((n, i) => [i ? '' : title(v), n, G.data[i].length, num(S.median(G.data[i])), num(r.meanRanks[i], 2)])), { stub: 2 }), tab('Test statistics', ['Variable', 'H', 'df', 'p (asymptotic)', 'Epsilon squared'], L.map(({ v, r }) => [title(v), num(r.H), r.df, pv(r.p), num(r.eps2)]))],
      summary: L.map(({ v, r }) => `${title(v)} ${verdict(r.p, 'differs significantly', 'does not differ significantly')} between groups of ${title(g)}, H(${r.df}) = ${num(r.H, 2)}, ${pEq(r.p)}.`).join(' ') }; } },
{ id: 'fr', menu: 'Nonparametric tests', name: 'Friedman test', slots: [{ id: 'v', label: 'Repeated measurements', multi: true, min: 2, ...NUMS }], options: [],
  run(c) { const V = c.list('v'), d = c.complete(V); need(d[0].length > 1, 'At least two complete cases are needed.'); const r = S.friedman(d);
    return { tables: [tab('Ranks', ['Variable', 'Median', 'Mean rank'], V.map((v, i) => [title(v), num(S.median(d[i])), num(r.meanRanks[i], 2)])), tab('Test statistics', ['N', 'Chi-square', 'df', 'p (asymptotic)', "Kendall's W"], [[r.n, num(r.x2), r.df, pv(r.p), num(r.W)]], { stub: 0 })],
      summary: `The measurements ${verdict(r.p, 'differ significantly', 'do not differ significantly')}, χ²(${r.df}, N = ${r.n}) = ${num(r.x2, 2)}, ${pEq(r.p)}.` }; } },
{ id: 'alpha', menu: 'Scale', name: "Reliability (Cronbach's alpha)", slots: [{ id: 'v', label: 'Scale items', multi: true, min: 2, ...NUMS }], options: [],
  run(c) { const V = c.list('v'), d = c.complete(V); need(d[0].length > 1, 'At least two complete cases are needed.'); const r = S.cronbach(d);
    return { tables: [tab('Reliability statistics', ["Cronbach's alpha", 'Items', 'Cases', 'Scale mean', 'Scale std. deviation'], [[num(r.alpha), r.k, r.n, num(r.mean), num(r.sd)]], { stub: 0 }), tab('Item statistics', ['Item', 'Mean', 'Std. deviation', 'Corrected item–total correlation', 'Alpha if item deleted'], r.items.map((q, i) => [title(V[i]), num(q.mean), num(q.sd), num(q.rest), num(q.alphaIf)]), { notes: ['A negative item–total correlation usually means the item must be reverse-coded first.'] })],
      summary: `Cronbach's alpha for the ${r.k} items is ${num(r.alpha, 2)}, based on ${r.n} complete cases.` }; } },
{ id: 'ghist', bar: 'Graphs', name: 'Histogram', slots: [{ id: 'v', label: 'Variables', multi: true, ...NUMS }], options: [chk('normal', 'Show normal curve', true)],
  run(c) { return { tables: [], charts: c.list('v').map(v => { const d = c.valid(v); need(d.length, `${v.name} has no valid values.`); return histogram(d, title(v), title(v), c.opt.normal); }) }; } },
{ id: 'gbar', bar: 'Graphs', name: 'Bar chart', slots: [{ id: 'g', label: 'Category' }, { id: 's', label: 'Colour by (optional)', optional: true }, { id: 'v', label: 'Show mean of (optional)', optional: true, ...NUMS }],
  options: [{ id: 'mode', label: 'With colours', type: 'select', value: 'cluster', choices: [['cluster', 'Side by side'], ['stack', 'Stacked counts'], ['pct', 'Stacked to 100%']] }],
  run(c) { const g = c.one('g'), v = c.one('v'), s = c.one('s'), t = seriesOf(c, g, s, v, 40), y = v ? `Mean ${title(v)}` : 'Frequency', ti = (v ? `Mean ${title(v)} by ${title(g)}` : title(g)) + (s ? `${v ? ' and' : ' by'} ${title(s)}` : '');
    if (!s) return { charts: [{ type: 'bar', title: ti, x: title(g), y, pts: t.names.map((n, i) => ({ name: n, v: t.series[0].vals[i] })) }] };
    need(!v || c.opt.mode === 'cluster', 'Means cannot be stacked. Choose "Side by side", or remove the mean variable.');
    return { charts: [{ type: 'bars', title: ti, x: title(g), y: c.opt.mode === 'pct' ? 'Percent' : y, mode: c.opt.mode, cats: t.names, series: t.series }] }; } },
{ id: 'gline', bar: 'Graphs', name: 'Line graph', slots: [{ id: 'g', label: 'Horizontal axis' }, { id: 'v', label: 'Show mean of (optional)', optional: true, ...NUMS }, { id: 's', label: 'Separate lines for (optional)', optional: true }], options: [],
  run(c) { const g = c.one('g'), v = c.one('v'), s = c.one('s'), numeric = g.type === 'numeric' && !g.values.length, t = seriesOf(c, g, s, v, numeric ? 5000 : 40); need(t.names.length > 1, `${g.name} needs at least two different values to draw a line.`);
    return { charts: [{ type: 'line', title: `${v ? 'Mean ' + title(v) : 'Frequency'} by ${title(g)}${s ? ` and ${title(s)}` : ''}`, x: title(g), y: v ? `Mean ${title(v)}` : 'Frequency', zero: !v, numeric, xs: numeric ? t.levels : t.names, series: t.series }] }; } },
{ id: 'gpie', bar: 'Graphs', name: 'Pie chart', slots: [{ id: 'g', label: 'Category' }], options: [],
  run(c) { const g = c.one('g'), t = seriesOf(c, g, null, null, 1000); let pts = t.names.map((n, i) => ({ name: n, v: t.series[0].vals[i] })), note = '';
    if (pts.length > 8) { const keep = new Set([...pts].sort((a, b) => b.v - a.v).slice(0, 7)), rest = pts.filter(p => !keep.has(p)); note = `"Other" combines the ${rest.length} smallest categories.`; pts = [...pts.filter(p => keep.has(p)), { name: 'Other', v: rest.reduce((a, p) => a + p.v, 0) }]; }
    return { charts: [{ type: 'pie', title: title(g), x: title(g), note, pts }] }; } },
{ id: 'gerr', bar: 'Graphs', name: 'Error-bar graph', slots: [{ id: 'v', label: 'Variable', ...NUMS }, { id: 'g', label: 'Category' }], options: [{ id: 'bars', label: 'Bars show', type: 'select', value: 'ci', choices: [['ci', 'Confidence interval'], ['se', 'One standard error'], ['sd', 'One standard deviation']] }, CONF],
  run(c) { const v = c.one('v'), g = c.one('g'), G = c.groups(v, g); need(G.names.length && G.names.length <= 40, `${g.name} needs 1 to 40 categories.`); const m = meansChart(G.names, G.data, v, g, c.conf), k = c.opt.bars;
    if (k !== 'ci') { m.note = `Bars show one standard ${k === 'se' ? 'error' : 'deviation'} above and below the mean.`; m.pts.forEach((p, i) => { const d = S.describe(G.data[i])[k]; p.lo = p.v - d; p.hi = p.v + d; }); } return { charts: [m] }; } },
{ id: 'gbox', bar: 'Graphs', name: 'Box plot', slots: [{ id: 'v', label: 'Variable', ...NUMS }, { id: 'g', label: 'Category (optional)', optional: true }], options: [],
  run(c) { const v = c.one('v'), g = c.one('g'), G = g ? c.groups(v, g) : { names: ['All cases'], data: [c.valid(v)] }; need(G.data.length && G.data[0].length, `${v.name} has no valid values.`); need(G.names.length <= 30, `${g?.name} has too many categories.`); return { tables: [], charts: [boxChart(G.names, G.data, title(v) + (g ? ` by ${title(g)}` : ''), title(v), g ? title(g) : '')] }; } },
{ id: 'gscat', bar: 'Graphs', name: 'Scatter plot', slots: [{ id: 'x', label: 'Horizontal axis', ...NUMS }, { id: 'y', label: 'Vertical axis', ...NUMS }, { id: 's', label: 'Colour by (optional, up to 3 groups)', optional: true }], options: [chk('fit', 'Fitted line', true)],
  run(c) { const X = c.one('x'), Y = c.one('y'), s = c.one('s'), [x, y, q] = c.complete([X, Y, ...(s ? [s] : [])]); need(x.length, 'There are no cases with every value present.'); const base = { type: 'scatter', title: `${title(Y)} by ${title(X)}`, x: title(X), y: title(Y) }, fit = (x, y) => c.opt.fit && x.length > 2 ? S.linreg([x], y) : { error: 1 };
    if (s) { const lv = levels(q); need(lv.length <= 3, `${s.name} has ${lv.length} groups. More than three colours are hard to tell apart in a scatter plot, so recode it or select fewer cases.`); const at = new Map(lv.map((l, i) => [l, i])), lines = [];
      lv.forEach((l, g) => { const a = x.filter((_, i) => q[i] === l), b = y.filter((_, i) => q[i] === l), r = fit(a, b); if (!r.error) { const [x0, x1] = S.minmax(a); lines.push({ g, x0, x1, a: r.coef[0].b, b: r.coef[1].b, r2: r.r2 }); } });
      return { charts: [{ ...base, title: `${base.title}, by ${title(s)}`, groups: lv.map(l => valueLabel(s, l)), pts: x.map((v, i) => [v, y[i], at.get(q[i])]), lines }] }; }
    const r = fit(x, y); return { charts: [{ ...base, pts: x.map((v, i) => [v, y[i]]), line: r.error ? null : { a: r.coef[0].b, b: r.coef[1].b, name: `Fitted line, r = ${num(Math.sign(r.coef[1].b) * Math.sqrt(r.r2))}, R² = ${num(r.r2)}` } }] }; } },
];
// Every graph can be given its own wording.
const LABELS = [['title', 'Title'], ['xl', 'Horizontal axis label'], ['yl', 'Vertical axis label']].map(([id, label]) => ({ id, label, type: 'text', value: '' }));
for (const p of PROCS) if (p.bar) p.options.push(...(p.id === 'gpie' ? LABELS.slice(0, 1) : LABELS));

/** Run an analysis. Returns an output item, or throws an Error with a message for the dialog. */
export function runProc(proc, ds, sel, opt) {
  for (const s of proc.slots) { const n = (sel[s.id] ?? []).length; if (!s.optional) need(n >= (s.min ?? 1), `Choose ${s.min > 1 ? `at least ${s.min} variables` : 'a variable'} for "${s.label}".`); }
  const o = Object.fromEntries((proc.options ?? []).map(x => [x.id, x.value])), c = new Ctx(ds, sel, { ...o, ...opt });
  need(c.rows.length, ds.filter ? 'The case filter excludes every case. Change it in Data > Select cases.' : 'There are no cases to analyse.');
  const names = proc.slots.filter(s => sel[s.id]?.length).map(s => `${s.label.replace(/ \(.*\)/, '')}: ${c.list(s.id).map(v => v.name).join(', ')}`);
  const r = proc.run(c), own = k => String(c.opt[k] ?? '').trim();
  if (proc.bar) for (const g of r.charts) { if (own('title')) g.title = own('title'); if (own('xl')) g.x = own('xl'); if (own('yl')) g.y = own('yl'); }
  return { title: proc.name, info: `${ds.name}. ${names.join('. ')}. ${c.rows.length} of ${ds.n} cases${ds.filter ? `, selected by ${ds.filter}` : ''}.`, tables: r.tables ?? [], charts: r.charts ?? [], summary: r.summary ?? '' };
}
