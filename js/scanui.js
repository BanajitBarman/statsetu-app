// The "Scan a table" window: take or choose a photo, mark the table, check what was read, import it.
import { toGray, findTable, warp, layout, readTable } from './scan.js';
import { openReader } from './ocr.js';
const GROUPED = /^[-+]?\d{1,3}(,\d{2,3})+(\.\d+)?%?$/, MAX = 2600;

/** h builds elements. use(rows, header) imports the rows, csv(rows, header) saves them; both may throw an Error to show. */
export function scanWindow({ h, file, use, csv, replaces }) {
  let photo = null, corners = null, reader = null, closed = false, wide = matchMedia('(pointer:fine)').matches;
  const err = h('span', { className: 'err', role: 'alert' }), title = h('h2', {}), body = h('div', { className: 'body' }), foot = h('div', { className: 'foot' });
  const d = h('dialog', { className: 'scan', 'aria-label': 'Scan a table' }, h('form', { method: 'dialog', onsubmit: e => e.preventDefault() }, title, body, foot));
  const cancel = () => h('button', { type: 'button', className: 'btn', onclick: () => d.close() }, 'Cancel'), btn = (t, on, pri) => h('button', { type: 'button', className: 'btn' + (pri ? ' pri' : ''), onclick: on }, t);
  const step = (t, content, ...buttons) => { title.textContent = t; body.replaceChildren(...content); err.textContent = ''; foot.replaceChildren(err, ...buttons); body.scrollTop = 0; };
  const guard = fn => async (...a) => { err.textContent = ''; try { await fn(...a); } catch (e) { console.error(e); if (!closed) err.textContent = e.message; } };
  d.addEventListener('close', () => { closed = true; reader?.close(); d.remove(); }); document.body.append(d); d.showModal();

  /* 1. the photo */
  const picker = cam => h('input', { type: 'file', accept: 'image/*', capture: cam ? 'environment' : null, hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f); } });
  function choose() {
    const cam = picker(true), pick = picker(false); step('Scan a table', [cam, pick, h('p', { className: 'para' }, 'Take a photo of a printed table, or choose a picture. StatSetu turns it into data that you can check before you use it.'),
      h('ul', { className: 'tips' }, ['Hold the phone flat above the page and fill the picture with the table.', 'Use bright, even light, and keep your shadow off the page.', 'Printed English letters and numbers work best. Handwriting is not read reliably.'].map(t => h('li', {}, t))),
      h('p', { className: 'hint' }, 'The photo is read on this device and is not sent anywhere. The first scan downloads the text reader (7 MB).')], cancel(), btn('Choose a picture', () => pick.click(), wide), ...(wide ? [] : [btn('Take a photo', () => cam.click(), true)]));
  }
  const load = guard(async f => {
    const u = URL.createObjectURL(f), i = new Image(); i.src = u;
    try { await i.decode(); } catch { throw new Error('This picture could not be opened. Use a JPEG or PNG picture.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
    const s = Math.min(1, MAX / Math.max(i.naturalWidth, i.naturalHeight)); photo = h('canvas', { width: Math.round(i.naturalWidth * s), height: Math.round(i.naturalHeight * s) }); photo.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, photo.width, photo.height); crop();
  });

  /* 2. the corners */
  const grey = () => toGray(photo.getContext('2d').getImageData(0, 0, photo.width, photo.height));
  function crop() {
    const W = photo.width, H = photo.height; let found = null; try { found = findTable(grey()); } catch (e) { console.error(e); } corners = found ?? [[.04, .04], [.96, .04], [.96, .96], [.04, .96]].map(([x, y]) => [x * W, y * H]);
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), poly = document.createElementNS(NS, 'path'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); poly.setAttribute('class', 'area'); svg.append(poly);
    const box = h('div', { className: 'cropbox' }, photo, svg), dots = corners.map((_, i) => h('button', { type: 'button', className: 'corner', 'aria-label': ['Top left', 'Top right', 'Bottom right', 'Bottom left'][i] + ' corner. Drag it, or move it with the arrow keys.' }));
    const draw = () => { poly.setAttribute('d', `M0 0H${W}V${H}H0ZM${corners.map(p => p.join(' ')).join('L')}Z`); dots.forEach((b, i) => { b.style.left = corners[i][0] / W * 100 + '%'; b.style.top = corners[i][1] / H * 100 + '%'; }); };
    const put = (i, x, y) => { corners[i] = [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))]; draw(); };
    dots.forEach((b, i) => { let off = null;
      b.addEventListener('pointerdown', e => { e.preventDefault(); b.focus(); b.setPointerCapture(e.pointerId); const r = box.getBoundingClientRect(); off = [corners[i][0] - (e.clientX - r.left) / r.width * W, corners[i][1] - (e.clientY - r.top) / r.height * H]; });
      b.addEventListener('pointermove', e => { if (!off) return; const r = box.getBoundingClientRect(); put(i, (e.clientX - r.left) / r.width * W + off[0], (e.clientY - r.top) / r.height * H + off[1]); });
      for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { off = null; });
      b.addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (k) { e.preventDefault(); const s = (e.shiftKey ? .03 : .005) * W; put(i, corners[i][0] + k[0] * s, corners[i][1] + k[1] * s); } });
    });
    box.append(...dots); draw();
    const turn = () => { const c = h('canvas', { width: H, height: W }), x = c.getContext('2d', { willReadFrequently: true }); x.translate(H, 0); x.rotate(Math.PI / 2); x.drawImage(photo, 0, 0); photo = c; crop(); };
    step('Mark the table', [h('p', { className: 'para' }, (found ? 'The table was found. Check that the corners sit on it, and drag any that do not.' : 'Drag the corners onto the corners of the table.') + ' Leave out titles and notes. The text must be upright.'), h('div', { className: 'cropwrap' }, box)], cancel(), btn('Another photo', choose), btn('Turn', turn), btn('Read the table', read, true));
  }

  /* 3. reading */
  const read = guard(async () => {
    const P = corners, area = P.reduce((s, [a, b], i) => { const [c, d] = P[(i + 1) % 4]; return s + a * d - c * b; }, 0); if (area <= 0) throw new Error('The corners are crossed. Put each one back on its own corner of the table.');
    const L = layout(warp(grey(), P)), n = L.rows.length * L.cols.length; if (n > 3000) throw new Error('This table is too large for one photo. Scan it in parts.');
    const bar = h('progress', { max: 1, value: 0 }), msg = h('p', { className: 'para', role: 'status' }, 'Getting the text reader ready…'); step('Reading the table', [msg, bar], cancel());
    try {
      reader = await openReader(p => { bar.value = p * .3; }); if (closed) { reader.close(); return; } msg.textContent = `Reading ${L.rows.length} rows and ${L.cols.length} columns…`;
      const T = await readTable(L, (b, m) => reader.read(L, b, m), p => { bar.value = .3 + p * .7; }); if (!closed) check(L, T);
    } catch (e) { if (closed) return; crop(); throw e; } finally { reader?.close(); reader = null; }
  });

  /* 4. checking */
  function check(L, { cells, num }) {
    const all = document.createElement('canvas'); all.width = L.view.w; all.height = L.view.h; { const v = L.view, im = new ImageData(v.w, v.h); for (let i = 0; i < v.g.length; i++) { im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = v.g[i]; im.data[4 * i + 3] = 255; } all.getContext('2d').putImageData(im, 0, 0); }
    let rows = cells.map((r, i) => ({ at: i, c: r })), cols = L.cols.map((_, i) => i), now = null;
    const head = h('input', { type: 'checkbox', onchange: () => draw() }); head.checked = rows.length > 1 && cells[0].filter(x => x.text).length >= cols.length / 2 && !cells[0].some((x, c) => num[c] && /^[\d.,%-]+$/.test(x.text));
    const left = h('span', { role: 'status' }), pic = h('canvas', { className: 'peek' }), grid = h('div', { className: 'prev sheet' }), next = btn('Next to check', () => go());
    const doubts = () => rows.flatMap(r => cols.map(c => r.c[c]).filter(x => x.doubt)), count = () => { const n = doubts().length; left.textContent = n ? `${n} ${n === 1 ? 'value needs' : 'values need'} checking` : 'No values are marked. Still compare the table with the photo.'; left.className = n ? 'due' : ''; next.disabled = !n; };
    const peek = x => { // the part of the photo around the chosen value
      now = x; const R = rows.find(r => r.c.includes(x)); if (!R) return; const [y0, y1] = L.rows[R.at], [x0, x1] = L.cols[R.c.indexOf(x)], w = pic.clientWidth || 300, hh = pic.clientHeight || 90, q = Math.min(3, devicePixelRatio || 1), s = Math.min(26 / L.H, w * .8 / (x1 - x0), hh * .8 / (y1 - y0)), g = pic.getContext('2d');
      pic.width = w * q; pic.height = hh * q; g.setTransform(q, 0, 0, q, 0, 0); g.fillStyle = '#888'; g.fillRect(0, 0, w, hh); g.imageSmoothingQuality = 'high'; const ox = w / 2 - (x0 + x1) / 2 * s, oy = hh / 2 - (y0 + y1) / 2 * s; g.drawImage(all, ox, oy, all.width * s, all.height * s); g.strokeStyle = '#0f8a9b'; g.lineWidth = 3; g.strokeRect(ox + x0 * s, oy + y0 * s, (x1 - x0) * s, (y1 - y0) * s);
    };
    const seen = (x, el) => { if (x.doubt) { x.doubt = false; el.classList.remove('due'); count(); } };
    const go = () => { const a = now && [...grid.querySelectorAll('input')].find(i => i.cell === now); if (a) seen(now, a); const list = [...grid.querySelectorAll('input')], k = a ? list.indexOf(a) : -1, t = [...list.slice(k + 1), ...list.slice(0, k + 1)].find(i => i.cell.doubt); if (t) { t.focus(); t.select(); peek(t.cell); t.scrollIntoView({ block: 'nearest', inline: 'center' }); } };
    const draw = () => {
      const bin = (label, on) => h('button', { type: 'button', className: 'bin', title: label, 'aria-label': label, onclick: on }, '×');
      grid.replaceChildren(h('table', {}, h('tr', {}, h('td', {}), cols.map((c, i) => h('td', { className: 'l' }, cols.length > 1 ? bin(`Remove column ${i + 1}`, () => { cols = cols.filter(x => x !== c); draw(); }) : null))),
        rows.map((r, i) => h('tr', { className: head.checked && !i ? 'hd' : '' }, h('td', {}, rows.length > 1 ? bin(`Remove row ${i + 1}`, () => { rows = rows.filter(x => x !== r); draw(); }) : null), cols.map((c, j) => { const x = r.c[c];
          const e = h('input', { value: x.text, className: x.doubt ? 'due' : '', style: `min-width:calc(${Math.min(40, Math.max(4, ...rows.map(q => q.c[c].text.length))) + 2}ch + 18px)`, 'aria-label': `Row ${i + 1}, column ${j + 1}`, autocomplete: 'off', spellcheck: false, onfocus: () => peek(x), oninput: () => { x.text = e.value; seen(x, e); }, onkeydown: k => { if (k.key === 'Enter') { k.preventDefault(); seen(x, e); go(); } } }); e.cell = x; return h('td', {}, e); })))));
      count();
    };
    const out = () => rows.map((r, i) => cols.map(c => { const t = r.c[c].text.trim(); return GROUPED.test(t) && (i || !head.checked) ? t.replace(/,/g, '') : t; }));
    const act = fn => () => { try { if (rows.length < (head.checked ? 2 : 1)) throw new Error('There are no rows of data.'); fn(out(), head.checked); return true; } catch (e) { console.error(e); err.textContent = e.message; } };
    step('Check the table', [h('div', { className: 'checkbar' }, left, next), pic, grid, h('div', { className: 'opts' }, h('label', {}, head, 'First row holds variable names')), h('p', { className: 'hint' }, 'The value in the box above is the one to compare. Correct it if you need to, then use Next to check, or press Enter. Yellow values are the doubtful ones, but any value can be wrong.' + (L.left ? ` ${L.left === 1 ? 'One line' : L.left + ' lines'} above or below the table ${L.left === 1 ? 'was' : 'were'} left out.` : '') + (replaces ? ` Importing replaces the open data, "${replaces}".` : ''))],
      cancel(), btn('Back', crop), btn('Save as CSV', act(csv)), btn('Import', () => { if (act(use)()) d.close(); }, true));
    draw(); const f = [...grid.querySelectorAll('input')]; peek((f.find(i => i.cell.doubt) ?? f[0]).cell);
  }
  choose(); if (file) load(file);
}
