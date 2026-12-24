// The text reader: Tesseract, run in this browser from StatSetu's own copy. Pictures are never sent anywhere.
const DIR = new URL('../vendor/tesseract/', import.meta.url).href;
export async function openReader(onStep = () => {}) {
  if (typeof WebAssembly !== 'object') throw new Error('This browser is too old to read photos. Update it and try again.');
  let W, fail; const broke = new Promise((_, no) => { fail = no; }); broke.catch(() => {});
  try {
    const T = (await import(DIR + 'tesseract.esm.min.js')).default, part = { 'loading tesseract core': [0, .55], 'loading language traineddata': [.55, .4], 'initializing api': [.95, .05] };
    W = await Promise.race([broke, T.createWorker('eng', 1, { workerPath: DIR + 'worker.min.js', corePath: DIR + 'tesseract-core-simd-lstm.wasm.js', langPath: DIR.slice(0, -1), workerBlobURL: false, cacheMethod: 'none', logger: m => { const p = part[m.status]; if (p) onStep(p[0] + p[1] * m.progress); }, errorHandler: e => fail(new Error(String(e))) })]);
  } catch (e) { console.error(e); throw new Error('The text reader could not be loaded. Check your internet connection and try again. It is only needed the first time.'); }
  let mode = ''; const k = document.createElement('canvas'), x = k.getContext('2d', { willReadFrequently: true });
  return {
    async read(L, b, m) {
      if (m !== mode) { await W.setParameters({ tessedit_pageseg_mode: m === 'block' ? '6' : m === 'digit' ? '10' : m === 'bold' ? '8' : '7', tessedit_char_whitelist: m !== 'line' && m !== 'block' ? '0123456789.,-%' : '' }); mode = m; }
      const strong = m === 'bold' || m === 'digit', { g, w, h } = L.im, p = 2, x0 = Math.max(0, b.x0 - p), y0 = Math.max(0, b.y0 - p), x1 = Math.min(w, b.x1 + p + 1), y1 = Math.min(h, b.y1 + p + 1), W0 = x1 - x0, H0 = y1 - y0, s = Math.min(4, Math.max(.4, (strong ? 42 : 32) / L.H)), pad = 16;
      const d = new ImageData(W0, H0); for (let y = 0; y < H0; y++) for (let i = 0; i < W0; i++) { const j = (y * W0 + i) * 4, u = g[(y0 + y) * w + x0 + i], v = strong ? Math.max(0, 255 - (255 - u) * 1.7) : u; d.data[j] = d.data[j + 1] = d.data[j + 2] = v; d.data[j + 3] = 255; }
      const t = document.createElement('canvas'); t.width = W0; t.height = H0; t.getContext('2d').putImageData(d, 0, 0);
      k.width = Math.round(W0 * s) + 2 * pad; k.height = Math.round(H0 * s) + 2 * pad; x.fillStyle = '#fff'; x.fillRect(0, 0, k.width, k.height); x.imageSmoothingQuality = 'high'; x.drawImage(t, pad, pad, k.width - 2 * pad, k.height - 2 * pad);
      const r = await Promise.race([broke, W.recognize(k)]); return { text: r.data.text.trim(), conf: r.data.confidence };
    },
    close: () => W.terminate(),
  };
}
