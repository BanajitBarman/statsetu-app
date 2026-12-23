// Dataset model. Variables are treated as immutable: edits replace the variable object, so undo is cheap.
// variable = { id, name, label, type:'numeric'|'string', decimals, measure:'scale'|'ordinal'|'nominal', values:[[code,label]], missing:[code], data:[value|null] }
let seq = 0;
export const newId = () => 'v' + Date.now().toString(36) + (seq++).toString(36);
export const makeVar = (name, o = {}) => ({ id: newId(), name, label: '', type: 'numeric', decimals: 2, measure: 'scale', values: [], missing: [], data: [], ...o });
export const emptyDataset = () => ({ name: 'Untitled', n: 0, vars: [], filter: '' });

export function validName(name, ds, exceptId) {
  if (!/^[\p{L}_@#$][\p{L}\p{N}_.@#$]*$/u.test(name)) return 'Start the name with a letter and use only letters, digits, _ or a full stop.';
  if (['and', 'or', 'not', 'missing', 'casenum'].includes(name.toLowerCase())) return `"${name}" is reserved for formulas. Choose another name.`;
  if (ds.vars.some(v => v.id !== exceptId && v.name.toLowerCase() === name.toLowerCase())) return `Another variable is already called "${name}".`;
  return '';
}
export function cleanName(raw, used) {
  let s = String(raw).trim().replace(/[^\p{L}\p{N}_.@#$]+/gu, '_').replace(/^_+|_+$/g, '') || 'var';
  if (!/^[\p{L}@#$]/u.test(s)) s = 'v' + s;
  if (['and', 'or', 'not', 'missing', 'casenum'].includes(s.toLowerCase())) s += '_';
  let out = s, i = 2; while (used.has(out.toLowerCase())) out = s + '_' + i++;
  used.add(out.toLowerCase());
  return out;
}

export function parseNumber(s, comma = false) {
  let t = String(s).trim(); if (comma) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
  return Number(t);
}
export const isBlank = s => s == null || /^\s*(|\.|na|n\/a|nan|null)\s*$/i.test(s);

export function parseDelimited(text, delim) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cur = '', q = false, was = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === '') { q = true; was = true; }
    else if (c === delim) { row.push(cur); cur = ''; was = false; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; was = false; }
    else cur += c;
  }
  if (cur !== '' || row.length || was) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.length > 1 || r[0] !== '');
}
export function guessDelimiter(text) {
  const head = text.split(/\r?\n/, 20).join('\n'); let best = ',', score = 0;
  for (const d of [',', '\t', ';', '|']) {
    const c = parseDelimited(head, d).map(r => r.length), s = c.length ? Math.min(...c) : 0;
    if (s > score && s > 1) { best = d; score = s; }
  }
  return best;
}
/** A header row is unique text; a few blank cells are allowed. */
export function guessHeader(rows) {
  if (rows.length < 2) return false; const c = rows[0].map(x => x.trim()).filter(x => !isBlank(x)), w = Math.max(...rows.slice(0, 50).map(r => r.length));
  return c.length > 0 && c.length >= w / 2 && c.every(x => Number.isNaN(parseNumber(x))) && new Set(c).size === c.length;
}

function columnFrom(cells, comma) {
  const nums = cells.map(c => isBlank(c) ? null : parseNumber(c, comma));
  if (nums.some(v => Number.isNaN(v))) return { type: 'string', measure: 'nominal', decimals: 0, data: cells.map(c => c == null || c.trim() === '' ? null : c.trim()) };
  let dec = 0; for (const v of nums) if (v !== null && dec < 4) { const m = /\.(\d+)$/.exec(String(v)); if (m) dec = Math.max(dec, Math.min(4, m[1].length)); }
  const u = new Set(nums.filter(v => v !== null));
  return { type: 'numeric', decimals: dec, data: nums, measure: dec === 0 && u.size <= 7 && nums.length > u.size * 2 ? 'nominal' : 'scale' };
}
export function datasetFromRows(rows, { header, comma, name }) {
  const body = header ? rows.slice(1) : rows; let w = 0; for (const r of rows) w = Math.max(w, r.length);
  const used = new Set(), vars = [];
  for (let j = 0; j < w; j++) {
    const raw = header ? (rows[0][j] ?? '') : ''; if (header && !raw.trim() && body.every(r => !(r[j] ?? '').trim())) continue; // an empty column
    const nm = cleanName(raw || 'var' + (j + 1), used);
    vars.push(makeVar(nm, { ...columnFrom(body.map(r => r[j] ?? ''), comma), label: raw.trim() !== nm ? raw.trim() : '' }));
  }
  return { name, n: body.length, vars, filter: '' };
}
export function toCSV(ds) {
  const esc = v => v == null ? '' : /[",\n\r]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  return [ds.vars.map(v => esc(v.name)), ...Array.from({ length: ds.n }, (_, i) => ds.vars.map(v => esc(v.data[i])))].map(r => r.join(',')).join('\r\n');
}
/** Validate a parsed project file before it replaces the open data. */
export function checkDataset(d) {
  if (!d || !Array.isArray(d.vars) || !Number.isInteger(d.n) || d.n < 0) throw new Error('This file is not a StatSetu project.');
  const ds = { name: String(d.name ?? 'Untitled'), n: d.n, vars: [], filter: String(d.filter ?? '') };
  for (const v of d.vars) {
    if (!Array.isArray(v.data) || v.data.length !== d.n) throw new Error('The project file is damaged: a variable has the wrong number of cases.');
    const num = v.type !== 'string', cv = x => x == null ? null : num ? (Number.isFinite(x) ? x : null) : String(x);
    const bad = validName(String(v.name), ds); if (bad) throw new Error('The project file has an invalid variable name. ' + bad);
    ds.vars.push(makeVar(String(v.name), { label: String(v.label ?? ''), type: num ? 'numeric' : 'string', decimals: Math.min(10, Math.max(0, v.decimals | 0)),
      measure: ['scale', 'ordinal', 'nominal'].includes(v.measure) ? v.measure : 'nominal',
      values: (v.values ?? []).map(([a, b]) => [cv(a), String(b)]), missing: (v.missing ?? []).map(cv), data: v.data.map(cv) }));
  }
  return ds;
}

/* ---------- formulas ---------- */
const nn = a => a.filter(x => typeof x === 'number');
const var1 = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1); };
const agg = (min, f) => a => { const x = nn(a); return x.length < min ? null : f(x); };
const one = f => ([x]) => x === null ? null : f(x);
export const FUNCS = {
  abs: [1, 1, one(Math.abs)], sqrt: [1, 1, one(Math.sqrt)], ln: [1, 1, one(Math.log)], lg10: [1, 1, one(Math.log10)], exp: [1, 1, one(Math.exp)],
  rnd: [1, 1, one(x => Math.sign(x) * Math.round(Math.abs(x)))], trunc: [1, 1, one(Math.trunc)], sin: [1, 1, one(Math.sin)], cos: [1, 1, one(Math.cos)],
  mod: [2, 2, ([a, b]) => a === null || b === null ? null : a % b],
  sum: [1, 99, agg(1, x => x.reduce((s, v) => s + v, 0))], mean: [1, 99, agg(1, x => x.reduce((s, v) => s + v, 0) / x.length)],
  sd: [2, 99, agg(2, x => Math.sqrt(var1(x)))], min: [1, 99, agg(1, x => Math.min(...x))], max: [1, 99, agg(1, x => Math.max(...x))],
  nvalid: [1, 99, a => a.filter(x => x !== null).length],
  missing: [1, 1, ([x]) => x === null ? 1 : 0], if: [3, 3, ([c, a, b]) => c === null ? null : c ? a : b],
};
/** Compile a formula to a function of the row number. Throws Error with a readable message. */
export function compile(src, ds) {
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|("(?:[^"]|"")*"|'(?:[^']|'')*')|([\p{L}_@#$][\p{L}\p{N}_.@#$]*)|(\*\*|<=|>=|<>|!=|~=|==|&&|\|\||[-+*/^()=<>,&|~!]))/uy;
  const tk = []; re.lastIndex = 0;
  const end = src.trimEnd().length;
  while (re.lastIndex < end) {
    const at = re.lastIndex, m = re.exec(src);
    if (!m) throw new Error(`Unexpected character "${src.slice(at).trim()[0]}".`);
    tk.push(m[1] ? { n: Number(m[1]) } : m[2] ? { s: m[2].slice(1, -1).replaceAll(m[2][0] + m[2][0], m[2][0]) } : m[3] ? { id: m[3] } : { op: m[4] });
  }
  if (!tk.length) throw new Error('Enter a formula.');
  let p = 0;
  const word = w => tk[p]?.id?.toLowerCase() === w, op = (...o) => o.includes(tk[p]?.op);
  const num = f => (a, b) => i => {
    const x = a(i), y = b(i); if (x === null || y === null) return null;
    if (typeof x === 'string' || typeof y === 'string') throw new Error('Arithmetic needs numeric variables.');
    const r = f(x, y); return Number.isFinite(r) ? r : null;
  };
  const A = { '+': num((a, b) => a + b), '-': num((a, b) => a - b), '*': num((a, b) => a * b), '/': num((a, b) => a / b), '^': num((a, b) => a ** b) };
  const or = () => { let l = and(); while (word('or') || op('|', '||')) { p++; const a = l, b = and(); l = i => { const x = a(i), y = b(i); return x || y ? 1 : x === null || y === null ? null : 0; }; } return l; };
  const and = () => { let l = not(); while (word('and') || op('&', '&&')) { p++; const a = l, b = not(); l = i => { const x = a(i), y = b(i); return x === 0 || y === 0 ? 0 : x === null || y === null ? null : x && y ? 1 : 0; }; } return l; };
  const not = () => { if (word('not') || op('~', '!')) { p++; const a = not(); return i => { const x = a(i); return x === null ? null : x ? 0 : 1; }; } return cmp(); };
  const cmp = () => {
    const a = add(); if (!op('=', '==', '<>', '!=', '~=', '<', '<=', '>', '>=')) return a;
    const o = tk[p++].op, b = add(), f = { '=': (x, y) => x === y, '==': (x, y) => x === y, '<': (x, y) => x < y, '<=': (x, y) => x <= y, '>': (x, y) => x > y, '>=': (x, y) => x >= y }[o] ?? ((x, y) => x !== y);
    return i => { const x = a(i), y = b(i); if (x === null || y === null) return null; if (typeof x !== typeof y) throw new Error('A number is being compared with text. Put text values in quotes.'); return f(x, y) ? 1 : 0; };
  };
  const add = () => { let l = mul(); while (op('+', '-')) { const o = tk[p++].op; l = A[o](l, mul()); } return l; };
  const mul = () => { let l = un(); while (op('*', '/')) { const o = tk[p++].op; l = A[o](l, un()); } return l; };
  const un = () => { if (op('-')) { p++; return A['-'](() => 0, un()); } if (op('+')) { p++; return un(); } return pow(); };
  const pow = () => { const a = atom(); if (op('**', '^')) { p++; return A['^'](a, un()); } return a; };
  const atom = () => {
    const t = tk[p++]; if (!t) throw new Error('The formula ends too early.');
    if ('n' in t) return () => t.n;
    if ('s' in t) return () => t.s;
    if (t.op === '(') { const e = or(); if (!op(')')) throw new Error('A closing bracket is missing.'); p++; return e; }
    if (!t.id) throw new Error(`Unexpected "${t.op}".`);
    if (op('(')) {
      const key = t.id.toLowerCase(), F = Object.hasOwn(FUNCS, key) && FUNCS[key]; if (!F) throw new Error(`There is no function called "${t.id}".`);
      p++; const args = []; if (!op(')')) { args.push(or()); while (op(',')) { p++; args.push(or()); } }
      if (!op(')')) throw new Error('A closing bracket is missing.'); p++;
      if (args.length < F[0] || args.length > F[1]) throw new Error(`${t.id} needs ${F[0] === F[1] ? F[0] : 'at least ' + F[0]} value${F[0] > 1 ? 's' : ''}.`);
      const numeric = !['missing', 'if', 'nvalid'].includes(key);
      return i => { const v = args.map(a => a(i)); if (numeric && v.some(x => typeof x === 'string')) throw new Error(`${t.id} needs numeric values.`); const r = F[2](v); return typeof r === 'number' && !Number.isFinite(r) ? null : r; };
    }
    if (t.id.toLowerCase() === '$casenum' || t.id.toLowerCase() === 'casenum') return i => i + 1;
    const v = ds.vars.find(v => v.name.toLowerCase() === t.id.toLowerCase()); if (!v) throw new Error(`There is no variable called "${t.id}".`);
    const miss = new Set(v.missing); return i => { const x = v.data[i]; return x == null || miss.has(x) ? null : x; };
  };
  const f = or(); if (p < tk.length) { const t = tk[p]; throw new Error(`Unexpected "${t.op ?? t.id ?? t.s ?? t.n}".`); }
  return f;
}
/** Row numbers included in analyses under the current filter. */
export function activeRows(ds) {
  const all = Array.from({ length: ds.n }, (_, i) => i); if (!ds.filter) return all;
  const f = compile(ds.filter, ds); return all.filter(i => f(i));
}
export const valueLabel = (v, x) => x == null ? '' : v.values.find(p => p[0] === x)?.[1] ?? String(x);

/** Simulated example so a new user can try every menu. Deterministic. */
export function sampleDataset() {
  let s = 20261; const u = () => (s = (s * 48271) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const n = 120, c = { id: [], gender: [], method: [], hours: [], sleep: [], pre: [], post: [], passed: [], q1: [], q2: [], q3: [], q4: [] };
  const lik = t => Math.max(1, Math.min(5, Math.round(3.3 + t)));
  for (let i = 0; i < n; i++) {
    const ge = u() < .5 ? 1 : 2, m = i % 3 + 1, h = Math.max(0.5, Math.round((6 + 2.5 * g()) * 10) / 10), sl = Math.round((7 + g()) * 10) / 10, a = .75 * g();
    const pre = Math.round(Math.max(15, Math.min(95, 52 + 9 * g() + 1.2 * (h - 6)))), post = Math.round(Math.max(15, Math.min(100, pre + [3, 7, 11][m - 1] + 1.1 * (h - 6) + 5.5 * g())));
    c.id.push(i + 1); c.gender.push(ge); c.method.push(m); c.hours.push(h); c.sleep.push(i === 17 || i === 71 ? null : sl); c.pre.push(pre); c.post.push(post);
    c.passed.push(post + 7 * g() >= 60 ? 1 : 0); for (const q of ['q1', 'q2', 'q3', 'q4']) c[q].push(lik(a + .7 * g()));
  }
  c.q3[40] = 9;
  const ag = [[1, 'Strongly disagree'], [2, 'Disagree'], [3, 'Neutral'], [4, 'Agree'], [5, 'Strongly agree']], N = (name, label, o = {}) => makeVar(name, { label, data: c[name], decimals: 0, ...o });
  return { name: 'Example: teaching methods (simulated)', n, filter: '', vars: [
    N('id', 'Student number', { measure: 'nominal' }), N('gender', 'Gender', { measure: 'nominal', values: [[1, 'Female'], [2, 'Male']] }),
    N('method', 'Teaching method', { measure: 'nominal', values: [[1, 'Lecture'], [2, 'Tutorial'], [3, 'Project']] }),
    N('hours', 'Study hours per week', { decimals: 1 }), N('sleep', 'Sleep hours per night', { decimals: 1 }), N('pre', 'Score before course'), N('post', 'Score after course'),
    N('passed', 'Passed the exam', { measure: 'nominal', values: [[0, 'No'], [1, 'Yes']] }),
    ...[['q1', 'The course was clear'], ['q2', 'The course was useful'], ['q3', 'I felt supported'], ['q4', 'I would recommend it']].map(([a, b]) => N(a, b, { measure: 'ordinal', values: [...ag, [9, 'No answer']], missing: [9] }))] };
}
