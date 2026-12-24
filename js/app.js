// User interface: menus, data grid, variable editor, dialogs and the output viewer.
import * as M from './data.js';
import { PROCS, runProc } from './procs.js';
import { readSav } from './sav.js';
import { readXlsx } from './xlsx.js';
import { scanWindow } from './scanui.js';
import { chartSVG, chartTable, CHART_CSS, esc, MARKS, SIZES, markSize, styleParts, styleVars } from './charts.js';

const $ = s => document.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && !k.startsWith('aria') && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids.flat().filter(k => k != null)); return e;
}
const mac = /Mac|iPhone|iPad/.test(navigator.platform), KEY = mac ? '⌘' : 'Ctrl+';
document.head.append(h('style', {}, CHART_CSS));

let ds = M.emptyDataset(), items = [], undo = [], redo = [], view = 'data', labels = false, active = null;
const cur = { r: 0, c: 0, r2: 0, c2: 0 };

/* ---------- state, undo, autosave ---------- */
function change(next, say) { undo.push(ds); if (undo.length > 100) undo.shift(); redo = []; ds = { ...ds, ...next }; after(say); }
function setVar(v, patch, say) { change({ vars: ds.vars.map(x => x.id === v.id ? { ...x, ...patch } : x) }, say); }
function step(from, to) { if (!from.length) return; to.push(ds); ds = from.pop(); after(from === undo ? 'Undone.' : 'Redone.'); }
function after(say) {
  active = null;
  if (ds.filter) try { active = new Set(M.activeRows(ds)); } catch (e) { say = `The case filter no longer works and was turned off. ${e.message}`; ds = { ...ds, filter: '' }; }
  clampCursor(); render(); save(); if (say) status(say);
}
function openDataset(d, say) { commitEdit(false); undo = []; redo = []; ds = d; Object.assign(cur, { r: 0, c: 0, r2: 0, c2: 0 }); $('#scroll').scrollTo(0, 0); show('data'); after(say); }
const status = t => { $('#st1').textContent = t; };
const dbp = new Promise(res => { try { const q = indexedDB.open('statsetu', 1); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch { res(null); } });
let timer;
function save() { clearTimeout(timer); timer = setTimeout(flush, 500); }
async function flush() { const db = await dbp; if (!db) { status('This browser is not letting StatSetu store data. Save a project file to keep your work.'); return; } const t = db.transaction('s', 'readwrite'); t.objectStore('s').put({ ds, items }, 'session'); t.onerror = t.onabort = () => status('Automatic saving failed. Save a project file to keep your work.'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(timer); flush(); } });

/* ---------- views ---------- */
function show(v) { commitEdit(true); view = v; render(); if (v === 'data' && ds.vars.length) focusGrid(); }
document.querySelectorAll('[role=tab]').forEach(b => b.onclick = () => show(b.dataset.view));
function render() {
  document.querySelectorAll('[role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.view === view));
  for (const id of ['data', 'vars', 'out']) $('#' + id).hidden = view !== id;
  $('#file').textContent = ds.name; $('#count').textContent = items.length ? `(${items.length})` : '';
  $('#st2').textContent = ds.vars.length ? `${ds.n.toLocaleString('en')} cases, ${ds.vars.length} variables${ds.filter ? `. Filter on: ${ds.filter} (${active?.size ?? 0} cases)` : ''}` : '';
  const T = $('#tools'); T.replaceChildren();
  if (view === 'data' && ds.vars.length) T.append(h('label', {}, h('input', { type: 'checkbox', checked: labels, onchange: e => { labels = e.target.checked; drawGrid(); } }), ' Show value labels'));
  if (view === 'out' && items.length) T.append(h('button', { className: 'btn', onclick: exportHTML }, 'Export HTML'), h('button', { className: 'btn', onclick: () => print() }, 'Print or save PDF'));
  if (view === 'data') { $('#welcome').hidden = ds.vars.length > 0; drawGrid(); } else if (view === 'vars') drawVars(); else drawOut();
}
$('#welcome').append(h('div', {}, h('img', { src: 'icons/icon.svg', alt: 'StatSetu', width: 72, height: 72 }), h('h1', {}, 'Open some data to begin'), h('p', {}, 'Open an SPSS (.sav), Excel (.xlsx) or CSV file, scan a printed table with your camera, or paste a table copied from a spreadsheet. Your data stays on this computer.'),
  h('div', { className: 'row' }, h('button', { className: 'btn pri', onclick: () => $('#pick').click() }, 'Open a file'), h('button', { className: 'btn', onclick: () => scan() }, 'Scan a table'), h('button', { className: 'btn', onclick: blank }, 'Type in data'), h('button', { className: 'btn', onclick: example }, 'Use the example data'))));
function blank() { openDataset({ ...M.emptyDataset(), n: 1, vars: [M.makeVar('var1', { data: [null] })] }, 'Type a value and press Enter.'); }
function example() { confirmReplace(() => openDataset(M.sampleDataset(), 'Example data opened. The numbers are simulated.')); }

/* ---------- data grid ---------- */
const CW = 112, RH = 26, sc = $('#scroll'), edit = $('#edit');
const box = () => ({ r0: Math.min(cur.r, cur.r2), r1: Math.max(cur.r, cur.r2), c0: Math.min(cur.c, cur.c2), c1: Math.max(cur.c, cur.c2) });
function clampCursor() { for (const k of ['r', 'r2']) cur[k] = Math.max(0, Math.min(cur[k], ds.n)); for (const k of ['c', 'c2']) cur[k] = Math.max(0, Math.min(cur[k], ds.vars.length)); }
const cellText = (v, x) => x == null ? (v.type === 'numeric' ? '.' : '') : labels && v.values.length ? M.valueLabel(v, x) : v.type === 'numeric' ? (Number.isInteger(x) && !v.decimals ? String(x) : x.toFixed(v.decimals)) : x;
function drawGrid() {
  if (view !== 'data') return;
  const nr = ds.n + 1, nc = ds.vars.length + 1, B = box();
  Object.assign($('#space').style, { width: nc * CW + 'px', height: nr * RH + 'px' });
  const r0 = Math.max(0, Math.floor(sc.scrollTop / RH) - 3), r1 = Math.min(nr, Math.ceil((sc.scrollTop + sc.clientHeight) / RH) + 3), c0 = Math.max(0, Math.floor(sc.scrollLeft / CW) - 1), c1 = Math.min(nc, Math.ceil((sc.scrollLeft + sc.clientWidth) / CW) + 1);
  let s = '', hd = '', nm = '';
  for (let c = c0; c < c1; c++) {
    const v = ds.vars[c], ms = v && new Set(v.missing); hd += `<button tabindex="-1" data-c="${c}" style="left:${c * CW}px" class="${c >= B.c0 && c <= B.c1 ? 'on' : ''}${v ? '' : ' new'}" title="${v ? esc(v.label || v.name) : 'Add a variable'}">${v ? esc(v.name) : '+ variable'}</button>`;
    for (let r = r0; r < r1; r++) { const x = v && r < ds.n ? v.data[r] : null, sel = r >= B.r0 && r <= B.r1 && c >= B.c0 && c <= B.c1; s += `<div data-r="${r}" data-c="${c}" class="c${v?.type === 'numeric' ? ' n' : ''}${x == null || ms?.has(x) ? ' m' : ''}${sel ? ' s' : ''}${r === cur.r && c === cur.c ? ' cur' : ''}" style="left:${c * CW}px;top:${r * RH}px">${v && r < ds.n ? esc(cellText(v, x)) : ''}</div>`; }
  }
  for (let r = r0; r < r1; r++) nm += `<button tabindex="-1" data-r="${r}" style="top:${r * RH}px" class="${r >= B.r0 && r <= B.r1 ? 'on' : ''}${active && r < ds.n && !active.has(r) ? ' off' : ''}">${r + 1}</button>`;
  $('#cells').innerHTML = s; const H = $('#heads').firstElementChild, N = $('#nums').firstElementChild; H.innerHTML = hd; N.innerHTML = nm;
  H.style.transform = `translateX(${-sc.scrollLeft}px)`; N.style.transform = `translateY(${-sc.scrollTop}px)`;
  placeEdit(); edit.setAttribute('aria-label', `Case ${cur.r + 1}, ${ds.vars[cur.c]?.name ?? 'new variable'}, value ${ds.vars[cur.c]?.data[cur.r] ?? 'empty'}`);
  const v = ds.vars[cur.c]; $('#cellname').textContent = `${cur.r + 1} : ${v?.name ?? 'new variable'}`; if (document.activeElement !== $('#cellvalue')) $('#cellvalue').value = v?.data[cur.r] ?? '';
}
sc.addEventListener('scroll', () => requestAnimationFrame(drawGrid)); new ResizeObserver(drawGrid).observe(sc);
function moveTo(r, c, extend) {
  cur.r2 = r; cur.c2 = c; if (!extend) { cur.r = r; cur.c = c; } clampCursor(); if (!extend) { cur.r2 = cur.r; cur.c2 = cur.c; }
  const x = cur.c2 * CW, y = cur.r2 * RH; if (x < sc.scrollLeft) sc.scrollLeft = x; else if (x + CW > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = x + CW - sc.clientWidth;
  if (y < sc.scrollTop) sc.scrollTop = y; else if (y + RH > sc.scrollTop + sc.clientHeight) sc.scrollTop = y + RH - sc.clientHeight; drawGrid();
}
/** Write a block of text cells, adding cases and variables where needed. */
function writeCells(r0, c0, block) {
  let vars = [...ds.vars], n = Math.max(ds.n, r0 + block.length), lost = 0; const w = Math.max(...block.map(r => r.length)), used = new Set(vars.map(v => v.name.toLowerCase()));
  if (n > ds.n) vars = vars.map(v => ({ ...v, data: v.data.concat(new Array(n - ds.n).fill(null)) }));
  for (let j = 0; j < w; j++) {
    const c = c0 + j; let fresh = false; if (!vars[c]) { vars[c] = M.makeVar(M.cleanName('var' + (c + 1), used), { data: new Array(n).fill(null), decimals: 0 }); fresh = true; }
    let v = { ...vars[c], data: [...vars[c].data] }; const cells = block.map(r => (r[j] ?? '').trim());
    if ((fresh || v.data.every(x => x == null)) && v.type === 'numeric' && cells.some(t => !M.isBlank(t) && Number.isNaN(M.parseNumber(t)))) Object.assign(v, { type: 'string', measure: 'nominal', decimals: 0, values: [], missing: [], data: v.data.map(x => x == null ? null : String(x)) });
    cells.forEach((t, i) => { let x = null; if (v.type === 'string') x = t || null; else if (!M.isBlank(t)) { x = M.parseNumber(t); if (Number.isNaN(x)) { const l = v.values.find(p => p[1].toLowerCase() === t.toLowerCase()); if (l) x = l[0]; else { lost++; x = v.data[r0 + i]; } } else if (fresh) v.decimals = Math.max(v.decimals, Math.min(4, (/\.(\d+)$/.exec(String(x))?.[1].length) ?? 0)); } v.data[r0 + i] = x; });
    vars[c] = v;
  }
  if (lost) { status(`${lost === 1 ? 'That value is' : lost + ' values are'} not a number, so ${lost === 1 ? 'it was' : 'they were'} not entered. To hold text, change the type to Text in the Variables tab.`); if (lost === block.length * w) { drawGrid(); return; } }
  change({ vars, n }, lost ? $('#st1').textContent : ' ');
}
// The cell editor always holds the focus while the grid is in use. It is invisible until text arrives, so
// ordinary keys, input methods, dictation and touch keyboards all start an edit in the same way.
let editing = false;
function placeEdit() { Object.assign(edit.style, { left: cur.c * CW + 'px', top: cur.r * RH + 'px' }); }
function setEditing(on) { editing = on; edit.classList.toggle('idle', !on); }
function focusGrid() { placeEdit(); if (!editing) edit.value = ''; edit.focus({ preventScroll: true }); }
function startEdit() { setEditing(true); placeEdit(); edit.value = ds.vars[cur.c]?.data[cur.r] ?? ''; edit.focus({ preventScroll: true }); edit.select(); }
function commitEdit(keep) { if (!editing) return; const t = edit.value; setEditing(false); edit.value = ''; if (keep && t !== String(ds.vars[cur.c]?.data[cur.r] ?? '')) writeCells(cur.r, cur.c, [[t]]); }
edit.addEventListener('input', () => { if (!editing) setEditing(true); });
edit.addEventListener('compositionstart', () => { if (!editing) setEditing(true); });
edit.addEventListener('keydown', e => {
  if (e.isComposing) return; if (!editing) return gridKey(e); e.stopPropagation();
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); commitEdit(true); if (e.key === 'Enter') moveTo(cur.r + 1, cur.c); else moveTo(cur.r, cur.c + (e.shiftKey ? -1 : 1)); focusGrid(); } else if (e.key === 'Escape') { commitEdit(false); focusGrid(); }
});
edit.addEventListener('blur', () => commitEdit(true));
$('#cellvalue').addEventListener('keydown', e => { if (e.key === 'Enter') { writeCells(cur.r, cur.c, [[e.target.value]]); focusGrid(); moveTo(cur.r + 1, cur.c); } else if (e.key === 'Escape') { focusGrid(); drawGrid(); } });
$('#cellvalue').addEventListener('blur', drawGrid);
let drag = false;
$('#cells').addEventListener('mousedown', e => { const c = e.target.closest('.c'); if (!c || e.button) return; e.preventDefault(); commitEdit(true); focusGrid(); drag = true; moveTo(+c.dataset.r, +c.dataset.c, e.shiftKey); });
$('#cells').addEventListener('mousemove', e => { const c = drag && e.target.closest('.c'); if (c && (+c.dataset.r !== cur.r2 || +c.dataset.c !== cur.c2)) moveTo(+c.dataset.r, +c.dataset.c, true); });
addEventListener('mouseup', () => { drag = false; });
$('#cells').addEventListener('dblclick', () => startEdit());
$('#heads').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const c = +b.dataset.c; commitEdit(true); if (c === ds.vars.length) { addVar(); return; } Object.assign(cur, { r: 0, r2: Math.max(0, ds.n - 1), c2: c }); if (!e.shiftKey) cur.c = c; focusGrid(); drawGrid(); });
$('#nums').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; commitEdit(true); Object.assign(cur, { c: 0, c2: Math.max(0, ds.vars.length - 1), r2: +b.dataset.r }); if (!e.shiftKey) cur.r = +b.dataset.r; focusGrid(); drawGrid(); });
function gridKey(e) {
  if (!ds.vars.length) return; const m = e.metaKey || e.ctrlKey, page = Math.max(1, Math.floor(sc.clientHeight / RH) - 1);
  const [r, c] = e.shiftKey ? [cur.r2, cur.c2] : [cur.r, cur.c];
  const go = { ArrowUp: [m ? 0 : r - 1, c], ArrowDown: [m ? ds.n - 1 : r + 1, c], ArrowLeft: [r, m ? 0 : c - 1], ArrowRight: [r, m ? ds.vars.length - 1 : c + 1], PageUp: [r - page, c], PageDown: [r + page, c], Home: [m ? 0 : r, 0], End: [m ? ds.n - 1 : r, ds.vars.length - 1] }[e.key];
  if (go) { e.preventDefault(); moveTo(...go, e.shiftKey); }
  else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearCells(); }
  else if (m && e.key.toLowerCase() === 'a') { e.preventDefault(); Object.assign(cur, { r: 0, c: 0, r2: Math.max(0, ds.n - 1), c2: ds.vars.length - 1 }); drawGrid(); }
}
function clearCells() { const B = box(); change({ vars: ds.vars.map((v, c) => { if (c < B.c0 || c > B.c1) return v; const d = [...v.data]; for (let r = B.r0; r <= B.r1 && r < ds.n; r++) d[r] = null; return { ...v, data: d }; }) }); }
const inGrid = () => view === 'data' && document.activeElement === edit && !editing && ds.vars.length;
function gridText() { const B = box(), out = []; for (let r = B.r0; r <= Math.min(B.r1, ds.n - 1); r++) out.push(ds.vars.slice(B.c0, B.c1 + 1).map(v => v.data[r] == null ? '' : labels ? M.valueLabel(v, v.data[r]) : String(v.data[r])).join('\t')); return out.join('\n'); }
for (const t of ['beforecopy', 'beforecut']) document.addEventListener(t, e => { if (inGrid()) e.preventDefault(); }); // lets Safari copy without a text selection
document.addEventListener('copy', e => { if (inGrid()) { e.clipboardData.setData('text/plain', gridText()); e.preventDefault(); } });
document.addEventListener('cut', e => { if (inGrid()) { e.clipboardData.setData('text/plain', gridText()); e.preventDefault(); clearCells(); } });
document.addEventListener('paste', e => {
  if ((!inGrid() && /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) || document.querySelector('dialog[open]') || view !== 'data') return; const t = e.clipboardData.getData('text/plain'); if (!t) return; e.preventDefault();
  if (!ds.vars.length) importDialog(t, 'Pasted data'); else { const b = M.parseDelimited(t, '\t'); if (b.length) writeCells(cur.r, cur.c, b); }
});

/* ---------- variables view ---------- */
function addVar() { const used = new Set(ds.vars.map(v => v.name.toLowerCase())), v = M.makeVar(M.cleanName('var' + (ds.vars.length + 1), used), { data: new Array(ds.n).fill(null) }); change({ vars: [...ds.vars, v] }, `Added ${v.name}.`); if (view === 'data') moveTo(0, ds.vars.length - 1); }
function setType(v, type) {
  if (type === 'string') { const f = x => x == null ? null : String(x); return setVar(v, { type, decimals: 0, measure: 'nominal', data: v.data.map(f), values: v.values.map(([a, b]) => [f(a), b]), missing: v.missing.map(f) }); }
  const f = x => { const n = M.parseNumber(x ?? ''); return Number.isNaN(n) ? null : n; }, data = v.data.map(f), lost = data.filter((x, i) => x === null && v.data[i] != null).length;
  setVar(v, { type, data, values: v.values.filter(p => f(p[0]) !== null).map(([a, b]) => [f(a), b]), missing: v.missing.map(f).filter(x => x !== null) }, lost ? `${lost} text values in ${v.name} are not numbers and became missing. Undo restores them.` : `${v.name} is now numeric.`);
}
function drawVars() {
  const P = $('#vars'); if (!ds.vars.length) { P.replaceChildren(h('p', { className: 'empty' }, 'There are no variables yet. Open a file or type in data from the Data tab.')); return; }
  const parse = (v, t) => t.split(',').map(s => s.trim()).filter(Boolean).map(s => v.type === 'numeric' ? M.parseNumber(s) : s);
  const row = (v, i) => h('tr', {}, h('td', {}, String(i + 1)),
    h('td', {}, h('input', { value: v.name, 'aria-label': 'Name', spellcheck: false, onchange: e => { const n = e.target.value.trim(), bad = M.validName(n, ds, v.id); if (bad) { status(bad); e.target.value = v.name; } else rename(v, n); } })),
    h('td', {}, sel(v.type, [['numeric', 'Number'], ['string', 'Text']], 'Type', x => setType(v, x))),
    h('td', {}, h('input', { type: 'number', min: 0, max: 10, value: v.decimals, disabled: v.type === 'string', 'aria-label': 'Decimals', onchange: e => setVar(v, { decimals: Math.max(0, Math.min(10, e.target.value | 0)) }) })),
    h('td', {}, h('input', { value: v.label, 'aria-label': 'Label', onchange: e => setVar(v, { label: e.target.value.trim() }) })),
    h('td', {}, h('button', { className: 'cellbtn', 'aria-label': 'Value labels for ' + v.name, onclick: () => valuesDialog(v) }, v.values.length ? v.values.map(p => `${p[0]} = ${p[1]}`).join(', ') : 'None')),
    h('td', {}, h('input', { value: v.missing.join(', '), placeholder: 'None', 'aria-label': 'Missing codes', onchange: e => { const m = parse(v, e.target.value); if (m.some(x => Number.isNaN(x))) { status('Missing codes for a numeric variable must be numbers separated by commas.'); e.target.value = v.missing.join(', '); } else setVar(v, { missing: [...new Set(m)] }); } })),
    h('td', {}, sel(v.measure, [['scale', 'Scale'], ['ordinal', 'Ordinal'], ['nominal', 'Nominal']], 'Measure', x => setVar(v, { measure: x }))),
    h('td', {}, h('button', { className: 'link', 'aria-label': 'Delete ' + v.name, onclick: () => change({ vars: ds.vars.filter(x => x.id !== v.id) }, `Deleted ${v.name}. Undo restores it.`) }, 'Delete')));
  P.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, ['', 'Name', 'Type', 'Decimals', 'Label', 'Value labels', 'Missing codes', 'Measure', ''].map(t => h('th', {}, t)))), h('tbody', {}, ds.vars.map(row))), h('div', { className: 'pad' }, h('button', { className: 'btn', onclick: addVar }, 'Add variable')));
}
function rename(v, n) { // keep the filter working when a variable it uses is renamed
  const f = ds.filter.replace(/("[^"]*"|'[^']*')|[\p{L}_@#$][\p{L}\p{N}_.@#$]*/gu, (m, q) => q || m.toLowerCase() !== v.name.toLowerCase() ? m : n);
  change({ filter: f, vars: ds.vars.map(x => x.id === v.id ? { ...x, name: n } : x) });
}
const sel = (value, ch, label, on) => { const s = h('select', { 'aria-label': label, onchange: e => on?.(e.target.value) }, ch.map(([v, t]) => h('option', { value: v }, t))); s.value = value; return s; };

/* ---------- dialogs ---------- */
function dialog(title, body, ok, run, extra) {
  const err = h('span', { className: 'err', role: 'alert' }), d = h('dialog', { 'aria-label': title });
  const f = h('form', { method: 'dialog', onsubmit: e => { e.preventDefault(); err.textContent = ''; try { if (run() !== false) d.close(); } catch (x) { console.error(x); err.textContent = x.message; } } },
    h('h2', {}, title), h('div', { className: 'body' }, body), h('div', { className: 'foot' }, extra, err, h('button', { type: 'button', className: 'btn', onclick: () => d.close() }, ok ? 'Cancel' : 'Close'), ok && h('button', { className: 'btn pri' }, ok)));
  d.append(f); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d;
}
const fld = (label, el, hint) => h('label', { className: 'fld' }, label, el, hint && h('span', { className: 'hint' }, hint));
function confirmReplace(go) { if (!ds.vars.length) return go(); dialog('Replace the open data?', h('p', { className: 'hint' }, `"${ds.name}" will be closed. Save it as a project first if you want to keep it. Your output stays.`), 'Replace data', () => { setTimeout(go); }); }
const memory = {};
function procDialog(p) {
  if (!ds.vars.length) { show('data'); status('Open some data first.'); return; }
  const mem = memory[p.id] ??= { sel: {}, opt: {} }, S = Object.fromEntries(p.slots.map(s => [s.id, (mem.sel[s.id] ?? []).filter(id => ds.vars.some(v => v.id === id))]));
  const name = v => v.label ? `${v.name}: ${v.label}` : v.name, by = id => ds.vars.find(v => v.id === id), okType = (s, v) => !s.type || v.type === s.type;
  const src = h('select', { multiple: true, 'aria-label': 'Available variables', ondblclick: () => { const v = by(src.value); if (!v) return; const s = p.slots.find(s => okType(s, v) && (s.multi ? S[s.id].length < (s.max ?? 1e9) : !S[s.id].length)); if (s) add(s, [v.id]); } });
  const err = t => { d.querySelector('.err').textContent = t; };
  function add(s, ids) { err(''); const good = ids.filter(id => okType(s, by(id))); if (good.length < ids.length) err(`"${s.label}" takes numeric variables only.`); if (!good.length) return; if (s.multi) { S[s.id] = [...S[s.id], ...good].slice(0, s.max ?? 1e9); } else S[s.id] = [good[0]]; draw(); }
  const slots = p.slots.map(s => { const l = h('select', { multiple: true, size: s.multi ? Math.max(3, 8 - 2 * p.slots.length) : 2, id: 'slot-' + s.id, ondblclick: () => move() }), b = h('button', { type: 'button', className: 'mv' });
    const move = () => { const back = [...l.selectedOptions].map(o => o.value); if (back.length) { S[s.id] = S[s.id].filter(x => !back.includes(x)); draw(); } else add(s, [...src.selectedOptions].map(o => o.value)); };
    b.onclick = move; const arrow = () => { const r = l.selectedOptions.length; b.textContent = r ? '←' : '→'; b.setAttribute('aria-label', r ? `Remove from ${s.label}` : `Add to ${s.label}`); };
    l.onchange = () => { src.selectedIndex = -1; slots.forEach(o => { if (o.l !== l) { o.l.selectedIndex = -1; o.arrow(); } }); arrow(); }; return { s, l, b, arrow }; });
  src.onchange = () => slots.forEach(o => { o.l.selectedIndex = -1; o.arrow(); });
  const opt = v => h('option', { value: v.id, title: name(v) }, name(v));
  function draw() { const used = new Set(Object.values(S).flat()); src.replaceChildren(...ds.vars.filter(v => !used.has(v.id)).map(opt)); slots.forEach(o => { o.l.replaceChildren(...S[o.s.id].map(id => opt(by(id)))); o.arrow(); }); }
  const ctl = (p.options ?? []).map(o => { const val = o.type === 'text' ? '' : mem.opt[o.id] ?? o.value; const el = o.type === 'check' ? h('input', { type: 'checkbox', checked: val }) : o.type === 'select' ? sel(val, o.choices, o.label) : o.type === 'text' ? h('input', { type: 'text', placeholder: 'Automatic', maxLength: 72 }) : h('input', { type: 'number', min: o.min ?? '', max: o.max ?? '', step: o.step ?? 'any', value: val, required: true }); return { o, el }; });
  const d = dialog(p.name, [h('div', { className: 'pickv' }, h('div', { className: 'src' }, h('span', {}, 'Variables'), src), h('div', {}, slots.map(o => h('div', { className: 'slot' }, h('label', { htmlFor: 'slot-' + o.s.id }, o.s.label), o.b, o.l)))),
    ctl.length ? h('div', { className: 'opts' }, ctl.map(({ o, el }) => h('label', {}, o.type === 'check' ? [el, o.label] : [o.label, el]))) : null].filter(Boolean), 'Run', () => {
    const op = Object.fromEntries(ctl.map(({ o, el }) => [o.id, o.type === 'check' ? el.checked : el.value])); const r = runProc(p, ds, S, op);
    memory[p.id] = { sel: S, opt: op }; items.push({ id: M.newId(), ...r }); show('out'); save(); status(`${p.name} finished.`); requestAnimationFrame(() => $('#sheet')?.lastElementChild?.scrollIntoView());
  }, h('button', { type: 'button', className: 'btn', onclick: () => { p.slots.forEach(s => { S[s.id] = []; }); err(''); draw(); } }, 'Reset'));
  draw(); src.focus();
}
function valuesDialog(v) {
  const g = h('div', { className: 'rules' }), add = (a = '', b = '') => g.append(h('input', { value: a, 'aria-label': 'Value' }), h('input', { value: b, 'aria-label': 'Label' }));
  v.values.forEach(p => add(...p)); if (!v.values.length) { const u = [...new Set(v.data.filter(x => x != null))].sort((a, b) => a > b ? 1 : -1); (u.length <= 12 ? u : ['']).forEach(x => add(x)); } add();
  dialog(`Value labels: ${v.name}`, [h('p', { className: 'hint' }, 'Enter a value on the left and its label on the right. Rows without a label are ignored.'), g, h('div', {}, h('button', { type: 'button', className: 'btn', onclick: () => add() }, 'Add row'))], 'Save labels', () => {
    const I = [...g.querySelectorAll('input')].map(i => i.value.trim()), out = new Map(); for (let i = 0; i < I.length; i += 2) if (I[i] !== '' && I[i + 1]) { const x = v.type === 'numeric' ? M.parseNumber(I[i]) : I[i]; if (Number.isNaN(x)) throw new Error(`"${I[i]}" is not a number.`); out.set(x, I[i + 1]); } setVar(v, { values: [...out] });
  });
}
const needData = f => () => ds.vars.length ? f() : status('Open some data first.');
const computeDialog = needData(() => {
  const n = h('input', { required: true, autocomplete: 'off' }), f = h('input', { required: true, autocomplete: 'off', spellcheck: false });
  dialog('Compute variable', [fld('New or existing variable', n), fld('Formula', f, 'For example: post - pre, or mean(q1, q2, q3, q4), or if(hours > 5, 1, 0)'), h('p', { className: 'hint' }, 'Functions: ' + Object.keys(M.FUNCS).join(', ') + '. Operators: + - * / ^ = <> < <= > >= and or not.')], 'Compute', () => {
    const nm = n.value.trim(), old = ds.vars.find(v => v.name.toLowerCase() === nm.toLowerCase()), bad = !old && M.validName(nm, ds); if (bad) throw new Error(bad);
    const fn = M.compile(f.value, ds), data = Array.from({ length: ds.n }, (_, i) => fn(i)), str = data.some(x => typeof x === 'string'); if (str && data.some(x => typeof x === 'number')) throw new Error('The formula gives numbers for some cases and text for others.');
    const p = { data, type: str ? 'string' : 'numeric', decimals: str || data.every(x => x === null || Number.isInteger(x)) ? 0 : 2 }, miss = data.filter(x => x === null).length, say = `Computed ${old?.name ?? nm}.${miss ? ` ${miss} cases are missing.` : ''}`;
    if (old) setVar(old, old.type === p.type ? p : { ...p, values: [], missing: [], measure: str ? 'nominal' : 'scale' }, say); else change({ vars: [...ds.vars, M.makeVar(nm, { ...p, measure: str ? 'nominal' : 'scale' })] }, say);
  });
});
const recodeDialog = needData(() => {
  const s = sel(ds.vars[0].id, ds.vars.map(v => [v.id, v.name + (v.label ? ': ' + v.label : '')]), 'Variable'), n = h('input', { required: true, autocomplete: 'off' }), g = h('div', { className: 'rules' }, h('span', {}, 'Old value'), h('span', {}, 'New value')), add = () => g.append(h('input', { 'aria-label': 'Old value' }), h('input', { 'aria-label': 'New value' })); add(); add(); add();
  dialog('Recode into a new variable', [fld('Recode', s), fld('New variable name', n), g, h('div', {}, h('button', { type: 'button', className: 'btn', onclick: add }, 'Add row')), h('p', { className: 'hint' }, 'Old values can be a single value, a range such as 1 to 3, "lowest to 5", "6 to highest", "missing" or "else". The first matching row is used. Leave the new value empty to make it missing. Values without a matching row become missing.')], 'Recode', () => {
    const v = ds.vars.find(x => x.id === s.value), nm = n.value.trim(), bad = M.validName(nm, ds); if (bad) throw new Error(bad); const I = [...g.querySelectorAll('input')].map(i => i.value.trim()), rules = [], ms = new Set(v.missing), num = v.type === 'numeric';
    const N = t => { const x = M.parseNumber(t); if (Number.isNaN(x)) throw new Error(`"${t}" is not a number.`); return x; };
    for (let i = 0; i < I.length; i += 2) { const o = I[i], w = o.toLowerCase(), r = num && /^(.+?)\s+to\s+(.+)$/i.exec(o); if (!o) { if (I[i + 1]) throw new Error(`Enter the old value for "${I[i + 1]}".`); continue; }
      let t; if (w === 'else') t = x => x != null; else if (w === 'missing') t = x => x == null || ms.has(x); else if (r) { const a = /^lowest$/i.test(r[1]) ? -Infinity : N(r[1]), b = /^highest$/i.test(r[2]) ? Infinity : N(r[2]); t = x => x != null && !ms.has(x) && x >= a && x <= b; } else { const k = num ? N(o) : o; t = x => x === k; } rules.push([t, I[i + 1]]); }
    if (!rules.length) throw new Error('Enter at least one rule.'); const isN = rules.every(r => r[1] === '' || !Number.isNaN(M.parseNumber(r[1]))), data = v.data.map(x => { const r = rules.find(r => r[0](x)); return !r || r[1] === '' ? null : isN ? M.parseNumber(r[1]) : r[1]; });
    change({ vars: [...ds.vars, M.makeVar(nm, { data, type: isN ? 'numeric' : 'string', decimals: data.every(x => x === null || !isN || Number.isInteger(x)) ? 0 : 2, measure: 'nominal', label: v.label ? `${v.label} (recoded)` : '' })] }, `Created ${nm} from ${v.name}.`);
  });
});
const filterDialog = needData(() => { const f = h('input', { value: ds.filter, autocomplete: 'off', spellcheck: false }); dialog('Select cases', [fld('Use only cases where', f, 'For example: method = 1 and hours >= 5. Leave empty to use every case.'), h('p', { className: 'hint' }, 'No data is deleted. Excluded rows are crossed out in the Data tab.')], 'Apply', () => { const t = f.value.trim(), k = t ? M.activeRows({ ...ds, filter: t }).length : ds.n; change({ filter: t }, t ? `${k} of ${ds.n} cases selected.` : 'All cases are used.'); }); });
const sortDialog = needData(() => { const s = sel((ds.vars[cur.c] ?? ds.vars[0]).id, ds.vars.map(v => [v.id, v.name]), 'Variable'), o = sel('1', [['1', 'Ascending'], ['-1', 'Descending']], 'Order'); dialog('Sort cases', [fld('Sort by', s), fld('Order', o)], 'Sort', () => { const v = ds.vars.find(x => x.id === s.value), k = +o.value, d = v.data, ix = [...d.keys()].sort((a, b) => d[a] == null || d[b] == null ? (d[a] == null) - (d[b] == null) : k * (v.type === 'numeric' ? d[a] - d[b] : d[a].localeCompare(d[b]))); change({ vars: ds.vars.map(x => ({ ...x, data: ix.map(i => x.data[i]) })) }, `Sorted by ${v.name}.`); }); });
const insertCase = needData(() => { const r = Math.min(cur.r, ds.n); change({ n: ds.n + 1, vars: ds.vars.map(v => ({ ...v, data: v.data.toSpliced(r, 0, null) })) }, 'Inserted a case.'); });
const deleteCases = needData(() => { const B = box(), k = Math.min(B.r1, ds.n - 1) - B.r0 + 1; if (k > 0) change({ n: ds.n - k, vars: ds.vars.map(v => ({ ...v, data: v.data.toSpliced(B.r0, k) })) }, `Deleted ${k} ${k === 1 ? 'case' : 'cases'}. Undo restores ${k === 1 ? 'it' : 'them'}.`); });

/* ---------- files ---------- */
function download(name, data, type) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); h('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 10000); }
const base = () => ds.name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'statsetu';
const saveProject = () => { download(base() + '.statsetu.json', JSON.stringify({ app: 'statsetu', version: 1, dataset: ds, output: items }), 'application/json'); status('Project saved to your downloads.'); };
function scan(file) {
  const make = (rows, header) => M.datasetFromRows(rows, { header, comma: false, name: 'Scanned table' });
  scanWindow({ h, file, replaces: ds.vars.length ? ds.name : '', csv: (r, hd) => { download('scanned-table.csv', '\uFEFF' + M.toCSV(make(r, hd)), 'text/csv'); status('Table saved to your downloads.'); },
    use: (r, hd) => { const x = make(r, hd); openDataset(x, `Imported ${x.n} ${x.n === 1 ? 'case' : 'cases'} and ${x.vars.length} ${x.vars.length === 1 ? 'variable' : 'variables'} from the photo. Check their types in the Variables tab.`); } });
}
async function openFile(f) {
  if (/^image\//.test(f.type)) return scan(f);
  try {
    const buf = await f.arrayBuffer(), sig = new TextDecoder('latin1').decode(buf.slice(0, 48)), ext = /\.(\w+)$/.exec(f.name)?.[1].toLowerCase();
    if (/^\$FL[23]/.test(sig)) {
      status(`Reading ${f.name}…`); const r = await readSav(buf, f.name);
      return confirmReplace(() => { openDataset(r.ds, `Opened ${r.ds.n} cases and ${r.ds.vars.length} variables.`); if (r.notes.length) dialog('About this SPSS file', r.notes.map(n => h('p', { className: 'para' }, n))); });
    }
    if (sig.startsWith('PK')) { status(`Reading ${f.name}…`); const sheets = await readXlsx(buf), first = Math.max(0, sheets.findIndex(x => !x.hidden)); const rows = await sheets[first].rows(); status(''); return importDialog({ sheets, first, rows }, f.name); }
    if (sig.includes('ENCRYPTEDSAV')) throw new Error('This SPSS file is encrypted. Save an unencrypted copy in SPSS and open that.');
    if (sig.startsWith('\u00D0\u00CF\u0011\u00E0')) throw new Error('This is an older Excel file (.xls) or a password-protected workbook. In Excel, save it without a password as "Excel Workbook (.xlsx)" and open that file.');
    if (/^z?sav$/.test(ext)) throw new Error('This is not an SPSS data file, although its name ends in .' + ext + '.');
    if (/^(por|xls[xmb]?|sas7bdat|dta)$/.test(ext)) throw new Error('StatSetu cannot open this file. Save the data as .sav, .xlsx or .csv and open that.');
    let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }
    if (ext === 'json') { let j; try { j = JSON.parse(t); } catch { throw new Error('This file is not a StatSetu project.'); } const d = M.checkDataset(j.dataset); confirmReplace(() => { if (Array.isArray(j.output)) items = j.output.filter(o => { try { itemNode(o); return true; } catch { return false; } }).map(o => ({ ...o, id: M.newId() })); openDataset(d, 'Project opened.'); }); }
    else { if (t.includes('\0')) throw new Error('This does not look like a text file.'); importDialog({ text: t }, f.name); }
  } catch (e) { console.error(e); status(''); dialog('The file could not be opened', h('p', { className: 'para' }, e.message)); }
}
$('#pick').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) openFile(f); };
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }); addEventListener('drop', e => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); openFile(f); } });
/** Preview and import a table. src is { text } or { sheets, first, rows }. */
function importDialog(src, name) {
  const { text, sheets } = src, pv = h('div', { className: 'prev' }), hd = h('input', { type: 'checkbox', onchange: () => draw() }); let rows = src.rows;
  const dl = sheets ? null : sel(M.guessDelimiter(text), [[',', 'Comma'], ['\t', 'Tab'], [';', 'Semicolon'], ['|', 'Vertical bar']], 'Separator', () => { rows = M.parseDelimited(text, dl.value); draw(); });
  const cm = sheets ? null : h('input', { type: 'checkbox', checked: dl.value === ';' && /\d,\d/.test(text.slice(0, 5000)) });
  const sh = sheets ? sel(String(src.first), sheets.map((x, i) => [String(i), x.name + (x.hidden ? ' (hidden)' : '')]), 'Sheet', async i => { go.disabled = true; d.querySelector('.err').textContent = ''; try { const r = await sheets[i].rows(); if (sh.value !== i) return; rows = r; hd.checked = M.guessHeader(rows); } catch (e) { rows = []; d.querySelector('.err').textContent = e.message; } go.disabled = false; draw(); }) : null;
  if (!sheets) rows = M.parseDelimited(text, dl.value);
  const draw = () => { const b = hd.checked ? rows.slice(1, 9) : rows.slice(0, 8); pv.replaceChildren(rows.length ? h('table', {}, hd.checked ? h('tr', {}, rows[0].slice(0, 30).map(c => h('th', {}, c))) : null, b.map(r => h('tr', {}, r.slice(0, 30).map(c => h('td', {}, c))))) : h('p', { className: 'para pad' }, 'This sheet is empty.')); };
  hd.checked = M.guessHeader(rows); draw();
  const d = dialog(`Import ${name}`, [h('div', { className: 'opts' }, sheets ? h('label', {}, 'Sheet', sh) : h('label', {}, 'Separator', dl), h('label', {}, hd, 'First row holds variable names'), sheets ? null : h('label', {}, cm, 'Decimal comma')), pv, ds.vars.length ? h('p', { className: 'hint' }, `This replaces the open data, "${ds.name}". Save it as a project first if you want to keep it.`) : ''], 'Import', () => {
    if (rows.length < (hd.checked ? 2 : 1)) throw new Error('There are no rows of data to import.'); const x = M.datasetFromRows(rows, { header: hd.checked, comma: !!cm?.checked, name: sheets?.length > 1 ? `${name}: ${sheets[sh.value].name}` : name });
    openDataset(x, `Imported ${x.n} ${x.n === 1 ? 'case' : 'cases'} and ${x.vars.length} ${x.vars.length === 1 ? 'variable' : 'variables'}. Check their types in the Variables tab.`);
  }), go = d.querySelector('.btn.pri');
}

/* ---------- output ---------- */
function tableNode(t) {
  const cell = (tag, x, i) => h(tag, { className: i < t.stub ? 'l' : '' }, String(x ?? ''));
  return h('div', { className: 'tw' }, h('table', { className: 'res' }, h('caption', {}, t.title), h('thead', {}, h('tr', {}, t.head.map((x, i) => cell('th', x, i)))), h('tbody', {}, t.rows.map(r => { const c = r.cells ?? r; return h('tr', { className: r.total ? 'tot' : '' }, c.map((x, i) => cell(i === 0 && t.stub ? 'th' : 'td', x, i))); }))), t.notes.map(n => h('p', { className: 'note' }, n)));
}
async function savePNG(c) { const i = new Image(); i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(chartSVG(c, true)); await i.decode(); const k = h('canvas', { width: 1800, height: 1080 }); k.getContext('2d').drawImage(i, 0, 0, 1800, 1080); k.toBlob(b => download(slug(c.title) + '.png', b)); }
const slug = s => s.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60);
function drawChart(box, c, alone) { box.innerHTML = chartSVG(c, alone); if (!alone) for (const [k, v] of Object.entries(styleVars(c))) box.firstChild.style.setProperty(k, v); }
/** Change the wording and look of a finished graph. The preview follows every change; nothing is kept until Apply. */
function editChart(c) {
  const first = c.first ?? { title: c.title, x: c.x, y: c.y }, parts = styleParts(c), box = h('div', { className: 'gprev' }), form = h('div', { className: 'gform' }); let n;
  const start = (from, style) => { n = { ...from, first, style: { ...style, colors: { ...style?.colors }, marks: { ...style?.marks } } }; build(); draw(); };
  const draw = () => drawChart(box, n), now = i => getComputedStyle(document.documentElement).getPropertyValue(`--s${i + 1}`).trim();
  const text = (k, label) => fld(label, h('input', { type: 'text', value: n[k] ?? (k === 'y' && c.type === 'hist' ? 'Frequency' : ''), maxLength: 120, oninput: e => { n[k] = e.target.value; draw(); } }));
  const size = (k, label, [d, lo, hi], step) => fld(label, h('input', { type: 'number', min: lo, max: hi, step, value: n.style[k] ?? d, oninput: e => { const v = e.target.valueAsNumber; if (v >= lo && v <= hi) { n.style[k] = v; draw(); } } }));
  function build() {
    const mk = parts.marks && (c.type !== 'box' || c.groups.some(g => g.out.length));
    form.replaceChildren(h('h3', {}, 'Text'), h('div', { className: 'grow' }, text('title', 'Title'), size('title', 'Size', SIZES.title, 1)),
      ...(parts.axes ? [h('div', { className: 'grow' }, text('x', 'Horizontal axis title'), text('y', 'Vertical axis title'), size('axis', 'Size', SIZES.axis, .5))] : []), h('div', { className: 'grow' }, size('tick', parts.axes ? 'Size of axis numbers and key' : 'Size of labels', SIZES.tick, .5)),
      h('h3', {}, mk ? 'Colours and markers' : 'Colours'), ...parts.names.map((name, i) => h('div', { className: 'grow' }, fld(name || 'Colour', h('input', { type: 'color', value: n.style.colors[i] ?? now(i), 'aria-label': `Colour${name ? ' of ' + name : ''}`, oninput: e => { n.style.colors[i] = e.target.value; draw(); } })),
        mk ? fld('Marker', sel(n.style.marks[i] ?? 'circle', MARKS, `Marker${name ? ' for ' + name : ''}`, v => { n.style.marks[i] = v; draw(); })) : null)),
      ...(mk ? [h('div', { className: 'grow' }, size('size', 'Marker size', [markSize(c), 1, 14], .5))] : []));
  }
  start(c, c.style);
  const d = dialog('Edit graph', [box, form], 'Apply', () => { const bad = form.querySelector('input[type=number]:invalid'); if (bad) throw new Error(`Enter a size from ${bad.min} to ${bad.max}.`); items = items.map(o => o.charts.includes(c) ? { ...o, charts: o.charts.map(x => x === c ? n : x) } : o); render(); save(); status('Graph changed.'); },
    h('button', { type: 'button', className: 'btn', onclick: () => start({ ...c, ...first }, null) }, 'Reset'));
  d.classList.add('gedit'); d.querySelector('form').noValidate = true;
}
function figNode(c, live = true) {
  const s = h('div'); drawChart(s, c, !live); const f = h('figure', {}, s, h('figcaption', {}, c.note ?? '', live ? [h('button', { className: 'link', onclick: () => editChart(c) }, 'Edit graph'), h('button', { className: 'link', onclick: () => savePNG(c) }, 'Save PNG'), h('button', { className: 'link', onclick: () => download(slug(c.title) + '.svg', chartSVG(c, true), 'image/svg+xml') }, 'Save SVG')] : []));
  if (live) { const dt = h('details', { ontoggle: () => { if (dt.open && dt.children.length === 1) dt.append(tableNode(chartTable(c))); } }, h('summary', {}, 'Show the numbers')); f.lastChild.append(dt); } return f;
}
function itemNode(o, live = true) {
  return h('article', { id: 'o-' + o.id }, h('header', {}, h('h2', {}, o.title), live ? h('span', { className: 'act' }, h('button', { className: 'link', onclick: () => copyItem(o) }, 'Copy tables'), h('button', { className: 'link', onclick: () => { items = items.filter(x => x !== o); render(); save(); status(`Deleted ${o.title} from the output.`); } }, 'Delete')) : null),
    h('p', { className: 'info' }, o.info), o.summary ? h('p', { className: 'sum' }, o.summary) : null, o.tables.map(tableNode), o.charts.length ? h('div', { className: 'figs' }, o.charts.map(c => figNode(c, live))) : null);
}
let drawn = null;
function drawOut() {
  if (!items.length) { drawn = null; $('#out').replaceChildren(h('p', { className: 'empty' }, 'Results appear here. Choose a test from the Analyze menu.')); return; }
  if (drawn === items && $('#sheet')?.children.length === items.length) return;
  const top = $('#out').scrollTop; $('#out').replaceChildren(h('div', { className: 'outwrap' }, h('nav', { id: 'toc', 'aria-label': 'Output contents' }, items.map(o => h('button', { onclick: () => document.getElementById('o-' + o.id).scrollIntoView() }, o.title))), h('div', { id: 'sheet' }, items.map(o => itemNode(o))))); $('#out').scrollTop = top; drawn = items;
}
async function copyItem(o) {
  const T = o.tables, st = 'border-collapse:collapse;font-family:Arial;font-size:10pt', bd = (i, last) => `padding:3px 8px;text-align:${i ? 'right' : 'left'};${last}`;
  const html = T.map(t => `<p><b>${esc(t.title)}</b></p><table style="${st}"><tr>${t.head.map((x, i) => `<th style="${bd(i >= t.stub, 'border-top:1.5pt solid #000;border-bottom:.75pt solid #000')}">${esc(x)}</th>`).join('')}</tr>${t.rows.map((r, k) => `<tr>${(r.cells ?? r).map((x, i) => `<td style="${bd(i >= t.stub, k === t.rows.length - 1 ? 'border-bottom:1.5pt solid #000' : '')}">${esc(x)}</td>`).join('')}</tr>`).join('')}</table>${t.notes.map(n => `<p>${esc(n)}</p>`).join('')}`).join('');
  const text = T.map(t => [t.title, t.head.join('\t'), ...t.rows.map(r => (r.cells ?? r).join('\t')), ...t.notes].join('\n')).join('\n\n');
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); status('Tables copied. Paste them into Word, Excel or a document.'); } catch { status('The browser blocked copying. Select the table and copy it instead.'); }
}
async function exportHTML() {
  const css = 'body{font:14px/1.45 system-ui,sans-serif;max-width:900px;margin:32px auto;padding:0 16px;color:#191919}article{border-bottom:1px solid #ddd;padding:16px 0}.info,.note{color:#5b6470}.sum{background:#eef5f6;padding:10px 14px}.tw{overflow-x:auto;margin-top:18px}table{border-collapse:collapse;border-top:1.5px solid;border-bottom:1.5px solid}caption{text-align:left;font-weight:600;padding-bottom:6px}thead th{border-bottom:1px solid}th,td{padding:4px 12px;text-align:right;font-weight:400}.l{text-align:left}figure{margin:20px 0}svg{max-width:100%;height:auto}';
  download(base() + '-output.html', `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>${esc(ds.name)}: output</title><style>${css}</style>${items.map(o => itemNode(o, false).outerHTML).join('')}</html>`, 'text/html');
}
const tipEl = $('#tip');
document.addEventListener('mousemove', e => { const t = e.target.closest?.('[data-tip]'); tipEl.hidden = !t; if (!t) return; tipEl.textContent = t.dataset.tip; const r = tipEl.getBoundingClientRect(); tipEl.style.left = Math.min(e.clientX + 14, innerWidth - r.width - 8) + 'px'; tipEl.style.top = Math.max(4, e.clientY - r.height - 10) + 'px'; });

/* ---------- menus ---------- */
const P = (f) => PROCS.filter(f).map(p => [p.name, () => procDialog(p)]);
const groups = [...new Set(PROCS.filter(p => p.menu).map(p => p.menu))];
const about = () => dialog('About StatSetu', [h('p', {}, 'StatSetu is a statistics program that runs in your browser. It is an independent project and is not connected with IBM or SPSS.'), h('p', {}, 'Files you open are read on this computer. Your work is kept in this browser, and clearing the browser\'s site data erases it, so save a project file for anything important.'), h('p', { className: 'hint' }, 'Version 0.5. Photos of tables are read by Tesseract (tesseract.js 7, Apache License 2.0; English language data, MIT), which runs in this browser. Check important results against another program before you publish them.'), h('p', { className: 'hint' }, '© 2026 Banajit Barman. All rights reserved. StatSetu is free to use on this website. Its code, name and logo may not be copied or republished without permission.')]);
const how = () => dialog('Getting started', h('ol', {}, ['Open an SPSS, Excel or CSV file, paste a table from a spreadsheet, or use the example data from the File menu.', 'To turn a printed table into data, choose Scan a table from a photo in the File menu, then check every value against the photo.', 'In the Variables tab, add labels, value labels and codes that mean "missing".', 'Choose a test from the Analyze menu. Select variables on the left and move them with the arrow button, or double-click them.', 'Read the results in the Output tab. Copy tables into Word, or save charts as PNG or SVG. Edit graph, under each chart, changes its titles, text sizes, colours and markers.'].map(t => h('li', {}, t))));
const MENUS = {
  File: [['New data', () => confirmReplace(blank)], ['Open file…', () => $('#pick').click(), KEY + 'O'], ['Scan a table from a photo…', () => scan()], ['Open example data', example], '-', ['Save project', saveProject, KEY + 'S'], ['Export data as CSV', needData(() => download(base() + '.csv', '\uFEFF' + M.toCSV(ds), 'text/csv'))], ['Export output as HTML', () => items.length ? exportHTML() : status('There is no output to export.')]],
  Edit: [['Undo', () => step(undo, redo), KEY + 'Z', () => undo.length], ['Redo', () => step(redo, undo), mac ? '⇧⌘Z' : 'Ctrl+Y', () => redo.length], '-', ['Clear selected cells', needData(clearCells)], ['Clear all output', () => dialog('Clear all output?', h('p', {}, 'This deletes every result in the Output tab. It cannot be undone.'), 'Clear output', () => { items = []; render(); save(); }), '', () => items.length]],
  Data: [['Select cases…', filterDialog], ['Sort cases…', sortDialog], '-', ['Insert variable', addVar], ['Insert case', insertCase], ['Delete selected cases', deleteCases]],
  Transform: [['Compute variable…', computeDialog], ['Recode into new variable…', recodeDialog]],
  Analyze: groups.flatMap(g => [{ g }, ...P(p => p.menu === g)]), Graphs: P(p => p.bar === 'Graphs'), Help: [['Getting started', how], ['About StatSetu', about]],
};
let openMenu = null;
function closeMenu(focus) { if (!openMenu) return; openMenu.querySelector('.menu').remove(); const b = openMenu.firstChild; b.setAttribute('aria-expanded', 'false'); openMenu = null; if (focus) b.focus(); }
function toggle(w, name, first) {
  const same = openMenu === w; closeMenu(); if (same && !first) return; commitEdit(true); openMenu = w; w.firstChild.setAttribute('aria-expanded', 'true');
  const m = h('div', { className: 'menu', role: 'menu', 'aria-label': name }, MENUS[name].map(i => i === '-' ? h('hr') : i.g ? h('h6', {}, i.g) : h('button', { role: 'menuitem', disabled: i[3] && !i[3](), onclick: () => { closeMenu(true); i[1](); } }, i[0], i[2] ? h('kbd', {}, i[2]) : null)));
  w.append(m); if (first) m.querySelector('button:not(:disabled)')?.focus();
}
for (const name of Object.keys(MENUS)) { const w = h('div', {}); w.append(h('button', { role: 'menuitem', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => toggle(w, name), onmouseenter: () => { if (openMenu && openMenu !== w) toggle(w, name); } }, name)); $('#menus').append(w); }
document.addEventListener('mousedown', e => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); });
$('#menus').addEventListener('keydown', e => {
  const all = [...$('#menus').children], w = e.target.closest('#menus>div'), i = all.indexOf(w), go = d => { const n = all[(i + d + all.length) % all.length]; if (openMenu) toggle(n, n.firstChild.textContent, true); else n.firstChild.focus(); };
  const b = openMenu ? [...openMenu.querySelectorAll('.menu button:not(:disabled)')] : [], k = b.indexOf(document.activeElement);
  if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowDown') { if (!openMenu) toggle(w, w.firstChild.textContent, true); else b[(k + 1) % b.length]?.focus(); } else if (e.key === 'ArrowUp' && openMenu) b[(k - 1 + b.length) % b.length]?.focus(); else if (e.key === 'Escape') closeMenu(true); else return;
  e.preventDefault();
});
document.addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase(), text = !inGrid() && /INPUT/.test(document.activeElement?.tagName) && document.activeElement.type !== 'checkbox';
  if (k === 's') { e.preventDefault(); commitEdit(true); saveProject(); } else if (k === 'o') { e.preventDefault(); $('#pick').click(); } else if (!text && k === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (!text && k === 'y') { e.preventDefault(); step(redo, undo); }
});

/* ---------- start ---------- */
(async () => {
  const db = await dbp; const s = db && await new Promise(r => { const q = db.transaction('s').objectStore('s').get('session'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
  if (s?.ds?.vars) { ds = s.ds; items = s.items ?? []; if (ds.filter) try { active = new Set(M.activeRows(ds)); } catch { ds.filter = ''; } }
  render(); if (ds.vars.length) status('Your last session was restored.');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
