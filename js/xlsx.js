// Reader for Excel workbooks (.xlsx, .xlsm): a zip archive of XML files. Reads stored values, not formulas or formatting.
import { inflate } from './sav.js';
const bad = m => new Error(`The Excel file could not be read: ${m}`), MAX = 600e6;

async function unzip(buffer) {
  const V = new DataView(buffer), B = new Uint8Array(buffer), td = new TextDecoder(); let e = B.length - 22;
  while (e >= 0 && V.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad('it is not a complete workbook.');
  const files = new Map(); let p = V.getUint32(e + 16, true);
  for (let i = V.getUint16(e + 10, true); i > 0; i--) {
    if (V.getUint32(p, true) !== 0x02014b50) throw bad('its archive is damaged.');
    const nl = V.getUint16(p + 28, true); files.set(td.decode(B.subarray(p + 46, p + 46 + nl)).replace(/^\//, '').toLowerCase(), { flags: V.getUint16(p + 8, true), method: V.getUint16(p + 10, true), size: V.getUint32(p + 20, true), full: V.getUint32(p + 24, true), at: V.getUint32(p + 42, true) });
    p += 46 + nl + V.getUint16(p + 30, true) + V.getUint16(p + 32, true);
  }
  return async name => {
    const f = files.get(name.toLowerCase()); if (!f) return null; if (f.flags & 1) throw bad('it is password protected.'); if (f.full > MAX) throw bad('a sheet is too large. Save it as CSV and open that instead.');
    const s = f.at + 30 + V.getUint16(f.at + 26, true) + V.getUint16(f.at + 28, true), raw = B.subarray(s, s + f.size); if (raw.length !== f.size) throw new RangeError();
    if (f.method !== 0 && f.method !== 8) throw bad('it uses an unknown compression method.');
    return td.decode(f.method ? await inflate(raw, 'deflate-raw', f.full) : raw);
  };
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = s => s.includes('&') ? s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? +d : -1; return c >= 0 ? (c <= 0x10ffff ? String.fromCodePoint(c) : '') : ENT[n] ?? m; }) : s;
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(s); return m ? unesc(m[1] ?? m[2]) : null; };
/** Elements called `name`, with or without a namespace prefix, as [attributes, inner XML]. */
function* els(xml, name) { const re = new RegExp(`<((?:[\\w.-]+:)?${name})(?=[\\s/>])((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</\\1\\s*>)`, 'g'); for (let m; (m = re.exec(xml));) yield [m[2], m[3] ?? '']; }
const first = (xml, name) => els(xml, name).next().value;
const plain = xml => { let s = ''; for (const [, t] of els(xml.replace(/<((?:[\w.-]+:)?rPh)[\s>][\s\S]*?<\/\1\s*>/g, ''), 't')) s += unesc(t); return s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))); };

/** What a number format shows: 'date', 'datetime', 'time' or '' for an ordinary number. */
function formatKind(id, custom) {
  let c = custom.get(id); if (c == null) { if (id >= 14 && id <= 17 || id >= 27 && id <= 31 || id >= 50 && id <= 58 || id === 36) return 'date'; if (id === 22) return 'datetime'; if (id >= 18 && id <= 21 || id >= 32 && id <= 35 || id >= 45 && id <= 47) return 'time'; return ''; }
  c = c.split(';')[0].replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').toLowerCase(); if (/general/.test(c)) return '';
  const day = /[yd]/.test(c) || /m/.test(c) && !/[hs]/.test(c), time = /[hs]/.test(c); return day && time ? 'datetime' : day ? 'date' : time ? 'time' : '';
}
const p2 = n => String(n).padStart(2, '0');
function serial(x, kind, d1904) {
  if (kind === 'time') { const s = Math.round(x * 86400); return `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`; }
  const days = d1904 ? x + 1462 : x < 60 ? x + 1 : x, d = new Date(Date.UTC(1899, 11, 30) + Math.round(days * 86400) * 1000); // Excel counts a 29 February 1900 that never was
  if (Number.isNaN(d.getTime())) return String(x); const t = d.toISOString(); return kind === 'datetime' ? t.slice(0, 19).replace('T', ' ') : t.slice(0, 10);
}
const colNo = r => { let n = 0; for (const c of r) { const k = c.charCodeAt(0) & 95; if (k < 65 || k > 90) break; n = n * 26 + k - 64; } return n - 1; };

export async function readXlsx(buffer) {
  try { return await read(buffer); } catch (e) { if (e instanceof RangeError || e instanceof TypeError) throw bad('it is damaged.'); throw e; }
}
async function read(buffer) {
  const get = await unzip(buffer), join = (dir, t) => { if (t.startsWith('/')) return t.slice(1); const a = dir.split('/').filter(Boolean); for (const s of t.split('/')) if (s === '..') a.pop(); else if (s !== '.') a.push(s); return a.join('/'); };
  const root = await get('_rels/.rels'), rel = root && [...els(root, 'Relationship')].find(([a]) => /\/officeDocument$/.test(attr(a, 'Type') ?? '')), main = rel ? join('', attr(rel[0], 'Target')) : 'xl/workbook.xml';
  const wb = await get(main); if (!wb || !first(wb, 'sheets')) throw bad('it is not an .xlsx workbook. In Excel, use Save As and choose "Excel Workbook (.xlsx)".');
  const dir = main.replace(/[^/]*$/, ''), rels = new Map(); for (const [a] of els(await get(`${dir}_rels/${main.slice(dir.length)}.rels`) ?? '', 'Relationship')) rels.set(attr(a, 'Id'), [attr(a, 'Type'), attr(a, 'Target')]);
  const part = async t => { const r = [...rels.values()].find(([ty]) => ty?.endsWith('/' + t)); return r ? await get(join(dir, r[1])) ?? '' : ''; };
  const strings = []; for (const [, si] of els(await part('sharedStrings'), 'si')) strings.push(plain(si));
  const st = await part('styles'), custom = new Map(); for (const [a] of els(st, 'numFmt')) custom.set(+attr(a, 'numFmtId'), attr(a, 'formatCode') ?? '');
  const kinds = [...els(first(st, 'cellXfs')?.[1] ?? '', 'xf')].map(([a]) => formatKind(+attr(a, 'numFmtId') || 0, custom)), d1904 = /^(1|true)$/.test(attr(first(wb, 'workbookPr')?.[0] ?? '', 'date1904') ?? '');
  const sheets = [];
  for (const [a] of els(first(wb, 'sheets')[1], 'sheet')) {
    const r = rels.get(attr(a, '(?:[\\w.-]+:)?id')); if (!r || !/\/worksheet$/.test(r[0])) continue; let cache;
    sheets.push({ name: attr(a, 'name'), hidden: /hidden/i.test(attr(a, 'state') ?? ''), rows: async () => cache ??= parseSheet(await get(join(dir, r[1])) ?? '', strings, kinds, d1904) });
  }
  if (!sheets.length) throw bad('it has no worksheets.'); return sheets;
}
/** Rows of text cells. Empty rows and empty leading columns are dropped. */
function parseSheet(xml, strings, kinds, d1904) {
  const rows = []; let left = Infinity;
  for (const [, inner] of els(first(xml, 'sheetData')?.[1] ?? '', 'row')) {
    const row = []; let c = -1, any = false;
    for (const [a, body] of els(inner, 'c')) {
      const ref = attr(a, 'r'), t = attr(a, 't') ?? 'n'; c = ref ? colNo(ref) : c + 1; let s = '';
      if (t === 'inlineStr') s = plain(body); else {
        const v = first(body, 'v')?.[1] ?? '';
        if (t === 's') s = strings[+v] ?? ''; else if (t === 'e') s = ''; else if (t === 'str' || t === 'd') s = unesc(v); else if (t === 'b') s = v.trim();
        else if (v !== '') { const x = Number(v), k = kinds[+attr(a, 's') || 0]; s = Number.isFinite(x) ? k && x >= 0 ? serial(x, k, d1904) : String(x) : ''; }
      }
      if (s.trim() === '') continue; while (row.length < c) row.push(''); row[c] = s; any = true; if (c < left) left = c;
    }
    if (any) rows.push(row);
  }
  return left > 0 && left < Infinity ? rows.map(r => r.slice(left)) : rows;
}
