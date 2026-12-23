// Reader for SPSS system files (.sav, and .zsav with zlib blocks), written from the published format description.
import { makeVar, cleanName } from './data.js';

const DATE_ONLY = new Set([20, 23, 24, 28, 29, 30, 38, 39]), DATE_TIME = new Set([22, 41]);
const EPOCH = Date.UTC(1582, 9, 14);
/** SPSS dates count seconds from 14 October 1582. */
function isoDate(s, time) {
  const d = new Date(EPOCH + Math.round(s) * 1000); if (Number.isNaN(d.getTime())) return null;
  const t = d.toISOString(); return time ? t.slice(0, 19).replace('T', ' ') : t.slice(0, 10);
}
const bad = m => new Error(`The SPSS file could not be read: ${m}`);
export async function inflate(bytes, format, limit = Infinity) {
  const out = [], rd = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > limit) { await rd.cancel(); throw new Error('The file expands to more data than it declares.'); } out.push(value); }
  const all = new Uint8Array(n); n = 0; for (const c of out) { all.set(c, n); n += c.length; } return all;
}
const CODEPAGE = c => c === 65001 ? 'utf-8' : c >= 1250 && c <= 1258 ? 'windows-' + c : c === 28591 ? 'iso-8859-1' : c > 28591 && c <= 28606 ? 'iso-8859-' + (c - 28590) : { 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 20866: 'koi8-r', 54936: 'gb18030' }[c];

export async function readSav(buffer, fileName) {
  try { return await read(buffer, fileName); } catch (e) { if (e instanceof RangeError) throw bad('it ends too early or is damaged.'); throw e; }
}
async function read(buffer, fileName) {
  const B = new Uint8Array(buffer), V = new DataView(buffer), latin = new TextDecoder('windows-1252');
  const magic = latin.decode(B.subarray(0, 4)); if (magic !== '$FL2' && magic !== '$FL3') throw bad('it is not an SPSS data file.');
  const le = [2, 3].includes(V.getInt32(64, true)); if (!le && ![2, 3].includes(V.getInt32(64))) throw bad('its layout is not recognised.');
  let p = 72; const i32 = () => { p += 4; return V.getInt32(p - 4, le); }, take = n => { if (n < 0 || p + n > B.length) throw new RangeError(); p += n; return B.subarray(p - n, p); };
  const f64 = (b, o = 0) => new DataView(b.buffer, b.byteOffset + o, 8).getFloat64(0, le);
  const compression = i32(), weight = i32(), nCases = i32(), bias = V.getFloat64(p, le); p += 8 + 17 + 64 + 3;
  // Dictionary. Text is kept as bytes until the encoding is known.
  const slots = [], labelSets = [], ext = {}; let enc = '', cp = 0, sysmis = -Number.MAX_VALUE;
  for (;;) {
    const type = i32();
    if (type === 999) { i32(); break; }
    if (type === 2) {
      const width = i32(), hasLabel = i32(), nMiss = i32(), fmt = i32(); i32(); const v = { width, fmt, name: take(8), nMiss, miss: [], sets: [], slot: slots.length };
      if (hasLabel) { const n = i32(); v.label = take(n); take((4 - n % 4) % 4); }
      if (Math.abs(nMiss) > 3) throw bad('a variable definition is damaged.');
      for (let i = 0; i < Math.abs(nMiss); i++) v.miss.push(take(8)); slots.push(v);
    } else if (type === 3) {
      const n = i32(), set = []; for (let i = 0; i < n; i++) { const value = take(8), len = take(1)[0], label = take(len); take((8 - (len + 1) % 8) % 8); set.push([value, label]); }
      if (i32() !== 4) throw bad('its value labels are damaged.'); const k = i32(), idx = []; for (let i = 0; i < k; i++) idx.push(i32() - 1); labelSets.push({ set, idx });
    } else if (type === 6) take(80 * i32());
    else if (type === 7) {
      const sub = i32(), size = i32(), count = i32(); if (size < 0 || count < 0) throw bad('an extension record is damaged.'); const d = take(size * count);
      if (sub === 3 && size === 4 && count >= 8) cp = new DataView(d.buffer, d.byteOffset).getInt32(28, le);
      else if (sub === 4 && size === 8 && count >= 1) sysmis = f64(d);
      else if (sub === 20) enc = latin.decode(d).trim();
      else ext[sub] = { d, count, size };
    } else throw bad(`it contains an unknown record (${type}).`);
  }
  let td; for (const e of [enc, CODEPAGE(cp), 'windows-1252']) { if (e) try { td = new TextDecoder(e); break; } catch { /* try the next one */ } }
  const text = b => td.decode(b).replace(/[\0 ]+$/, ''), pairs = s => (ext[s] ? td.decode(ext[s].d) : '').split('\t').map(x => x.replace(/\0+$/, '')).filter(x => x.includes('=')).map(x => { const i = x.indexOf('='); return [x.slice(0, i).trim().toUpperCase(), x.slice(i + 1)]; });
  for (const { set, idx } of labelSets) for (const i of idx) { if (!slots[i]) throw bad('its value labels are damaged.'); slots[i].sets.push(...set); }
  const long = new Map(pairs(13)), very = new Map(pairs(14)), notes = [], prim = slots.filter(v => v.width >= 0);
  // Join the 255-byte segments of very long strings.
  const vars = [];
  for (let i = 0; i < prim.length; i++) {
    const v = prim[i]; v.short = text(v.name); v.long = long.get(v.short.toUpperCase()) ?? v.short; v.total = v.width; v.segs = [v]; v.order = i;
    const w = parseInt(very.get(v.short.toUpperCase()), 10);
    if (w > 255) { const n = Math.ceil(w / 252); v.total = w; for (let k = 1; k < n; k++) { if (!prim[i + 1]) throw bad('a long text variable is damaged.'); v.segs.push(prim[++i]); } }
    vars.push(v);
  }
  if (ext[11]?.size === 4) { const e = ext[11], per = e.count / prim.length, dv = new DataView(e.d.buffer, e.d.byteOffset, e.d.length); if (per === 2 || per === 3) for (const v of vars) v.measure = [null, 'nominal', 'ordinal', 'scale'][dv.getInt32(v.order * per * 4, le)]; }
  // Labels and missing codes for text longer than 8 bytes.
  const find = n => vars.find(v => v.long.toUpperCase() === n.toUpperCase() || v.short.toUpperCase() === n.toUpperCase());
  const sub = (id, f) => { if (!ext[id]) return; const d = ext[id].d, dv = new DataView(d.buffer, d.byteOffset, d.length); let q = 0; const R = { int: () => { q += 4; return dv.getInt32(q - 4, le); }, byte: () => d[q++], str: n => { if (n < 0 || q + n > d.length) throw new RangeError(); q += n; return text(d.subarray(q - n, q)); } }; while (q < d.length) f(R); };
  sub(21, r => { const v = find(r.str(r.int())); r.int(); const n = r.int(), L = []; for (let i = 0; i < n; i++) { const a = r.str(r.int()); L.push([a, r.str(r.int())]); } if (v) v.longLabels = L; });
  sub(22, r => { const v = find(r.str(r.int())), n = r.byte(), len = r.int(), L = []; for (let i = 0; i < n; i++) L.push(r.str(len)); if (v) v.longMissing = L; });

  /* ----- cases ----- */
  const W = slots.length; if (!vars.length) throw bad('it has no variables.');
  let data = B.subarray(p); if (compression === 2) data = await unzsav(B, V, p, le); else if (compression !== 0 && compression !== 1) throw bad('its compression is not recognised.');
  const cols = vars.map(() => []), row = new Uint8Array(W * 8), rv = new DataView(row.buffer), dv = new DataView(data.buffer, data.byteOffset, data.length);
  const strs = vars.map(v => { const buf = new Uint8Array(v.total); return () => { let at = 0; for (const s of v.segs) { const n = Math.min(v.segs.length > 1 ? 255 : v.total, v.total - at); if (n > 0) { buf.set(row.subarray(s.slot * 8, s.slot * 8 + n), at); at += n; } } return text(buf) || null; }; });
  const flush = () => vars.forEach((v, j) => { if (v.width) cols[j].push(strs[j]()); else { const x = rv.getFloat64(v.slot * 8, le); cols[j].push(x === sysmis || !Number.isFinite(x) ? null : x); } });
  let n = 0, cut = false; const more = () => nCases < 0 || n < nCases;
  if (compression === 0) { for (let q = 0; more() && q < data.length; q += W * 8) { if (q + W * 8 > data.length) { cut = true; break; } row.set(data.subarray(q, q + W * 8)); flush(); n++; } }
  else {
    let q = 0, op = 8, at = 0, c = 0;
    loop: while (more()) {
      for (at = 0; at < W;) {
        if (op === 8) { if (q + 8 > data.length) { cut = at > 0; break loop; } c = q; q += 8; op = 0; }
        const k = data[c + op++], o = at * 8;
        if (k === 0) continue; if (k === 252) { cut = at > 0; break loop; }
        if (k === 253) { if (q + 8 > data.length) { cut = true; break loop; } row.set(data.subarray(q, q + 8), o); q += 8; }
        else if (k === 254) row.fill(32, o, o + 8); else if (k === 255) rv.setFloat64(o, sysmis, le);
        else rv.setFloat64(o, k - bias, le);
        at++;
      }
      flush(); n++;
    }
  }
  if (cut || (nCases >= 0 && n < nCases)) throw bad(`it ends too early, after ${n}${nCases > 0 ? ` of ${nCases}` : ''} cases.`);

  /* ----- convert to StatSetu variables ----- */
  const used = new Set(), out = []; let dates = 0, times = 0, ranges = 0;
  vars.forEach((v, j) => {
    const str = v.width > 0, ft = v.fmt >>> 16 & 255, dt = !str && (DATE_ONLY.has(ft) || DATE_TIME.has(ft)), conv = str ? text : dt ? b => isoDate(f64(b), DATE_TIME.has(ft)) : b => f64(b);
    if (!str && (ft === 21 || ft === 25)) times++;
    let d = cols[j], missing = [], values = new Map((v.longLabels ?? v.sets.map(([a, b]) => [conv(a), text(b)])).filter(l => l[0] !== null && l[0] !== ''));
    if (v.nMiss > 0) missing = v.miss.map(conv);
    else if (v.nMiss < 0) { // a range of codes: keep the codes that occur
      const lo = f64(v.miss[0]), hi = f64(v.miss[1]), S = new Set(d.filter(x => x !== null && x >= lo && x <= hi)); if (!dt) for (const x of values.keys()) if (x >= lo && x <= hi) S.add(x);
      missing = [...S].sort((a, b) => a - b); if (dt) missing = missing.map(x => isoDate(x, DATE_TIME.has(ft))); if (v.nMiss === -3) missing.push(conv(v.miss[2])); ranges++;
    }
    if (v.longMissing) missing = v.longMissing;
    if (dt) { d = d.map(x => x === null ? null : isoDate(x, DATE_TIME.has(ft))); dates++; }
    const text_ = str || dt; out.push(makeVar(cleanName(v.long, used), { type: text_ ? 'string' : 'numeric', decimals: text_ ? 0 : Math.min(10, v.fmt & 255), label: v.label ? text(v.label) : '', measure: text_ && v.measure !== 'ordinal' ? 'nominal' : v.measure ?? 'scale', values: [...values], missing: [...new Set(missing)].filter(x => x !== null && x !== ''), data: d }));
  });
  if (weight > 0) { const v = vars.find(v => v.slot === weight - 1); notes.push(`The file weights its cases by "${v?.long ?? 'a variable'}". StatSetu does not support case weights, so its results will differ from weighted SPSS results.`); }
  if (dates) notes.push(`${dates === 1 ? 'One date variable was' : dates + ' date variables were'} imported as text in the form 2026-12-31.`);
  if (times) notes.push(`${times === 1 ? 'One time variable was' : times + ' time variables were'} imported as a number of seconds.`);
  if (ranges) notes.push(`${ranges === 1 ? 'One variable has' : ranges + ' variables have'} a range of missing values. Only the codes found in this file were marked as missing. Check them if you add data.`);
  return { ds: { name: fileName, n, vars: out, filter: '' }, notes };
}
async function unzsav(B, V, p, le) {
  const n = o => { const x = Number(V.getBigInt64(o, le)); if (x < 0 || x > B.length) throw new RangeError(); return x; };
  const tail = n(p + 8), count = V.getInt32(tail + 20, le), parts = []; let total = 0;
  for (let i = 0; i < count; i++) { const o = tail + 24 + i * 24, at = n(o + 8), usize = V.getInt32(o + 16, le), size = V.getInt32(o + 20, le); if (usize < 0 || size < 0 || at + size > B.length) throw new RangeError(); let b; try { b = await inflate(B.subarray(at, at + size), 'deflate', usize); } catch { throw bad('a compressed block is damaged.'); } if (b.length !== usize) throw bad('a compressed block is damaged.'); parts.push(b); total += usize; }
  const out = new Uint8Array(total); total = 0; for (const b of parts) { out.set(b, total); total += b.length; } return out;
}
