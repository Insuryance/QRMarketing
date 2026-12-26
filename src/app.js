import { onTile, draw, raster, toSVG, onPaper, svgOnPaper, runChecks, autoPlan, makeStrictDecoder, makeWasmDecoder } from './index.js';
import decodeQR from '../vendor/qr/decode.js';

const $ = (id) => document.getElementById(id);
const readers = [makeStrictDecoder(decodeQR)];
// The stronger C++ reader loads on the side; without it the page still works.
const ready = (async () => {
  try {
    const wasmBinary = await (await fetch('vendor/zxing_reader.wasm')).arrayBuffer();
    await window.ZXingWASM.prepareZXingModule({ overrides: { wasmBinary }, fireImmediately: true });
    readers.unshift(makeWasmDecoder(window.ZXingWASM.readBarcodes));
  } catch (e) { console.warn('Second reader unavailable', e); }
})();
const KIND = {
  inside: 'Lettering or an open symbol, so the code goes inside the ink. Keep a white or light background behind it.',
  outline: 'A solid shape. The code fills it and the artwork stays on top.',
  plate: 'Shown on a plate, with the code around the logo.',
};
const SAMPLES = ['wordmark', 'roastery', 'shield', 'heart', 'orbit', 'leafmark'];
const KEY = 'logo-qr';
let part = 0, original = null, image = null, name = 'logo', current = null, items = null, manual = false, run = 0;

const store = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } },
};
const choice = (n) => document.querySelector(`input[name=${n}]:checked`).value;
const nextFrame = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); });

function say(text, bad = false) { $('msg').textContent = text; $('msg').classList.toggle('bad', bad); }

async function loadImage(url, label) {
  const el = new Image();
  el.src = url;
  try { await el.decode(); } catch { throw new Error('That file could not be opened as an image. Use PNG, SVG or JPG.'); }
  // SVGs may report no size; big photos are capped to keep this quick.
  const w = el.naturalWidth || 1000, h = el.naturalHeight || 1000;
  const svg = /svg/.test(url.slice(0, 40)) || /\.svg$/i.test(label);
  const k = svg ? 1200 / Math.max(w, h) : Math.min(1, 1200 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(el, 0, 0, c.width, c.height);
  original = g.getImageData(0, 0, c.width, c.height);
  dress();
  name = label.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-') || 'logo';
  $('thumb').src = c.toDataURL();
  $('fname').textContent = label;
}

/** The logo as given, or on a tile when that is switched on. */
function dress() {
  $('tiles').hidden = !$('tile').checked;
  if (original) image = $('tile').checked ? onTile(original, { colour: $('tcolour').value, mark: $('white').checked ? '#fff' : null }) : original;
}

function paint(canvas, img) {
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
}

function report(checks) {
  const ok = checks.filter((c) => c.ok).length, all = checks.length;
  $('verdict').textContent = ok === all ? 'Scans in every test' : ok ? `Scans in ${ok} of ${all} tests` : 'Hard to scan';
  $('checks').replaceChildren(...checks.map((c) => {
    const li = document.createElement('li');
    li.className = c.ok ? '' : 'no';
    li.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="${c.ok ? 'M2.5 8.5l3.6 3.7 7.4-8.2' : 'M3.5 3.5l9 9M12.5 3.5l-9 9'}"/></svg>`;
    li.append(`${c.label}${c.ok ? '' : ' (fails)'}`);
    return li;
  }));
  say(ok === all ? '' : manual ? 'Move Balance towards easier scan, or press Reset to automatic.' : 'Show it larger, use a shorter link, or pick Outline, Circle or Square for an easier scan.', ok !== all);
}

async function update() {
  const id = ++run;
  if (!image) return;
  $('art').classList.add('busy');
  $('png').disabled = $('svg').disabled = true;
  await nextFrame();
  if (id !== run) return;
  try {
    const link = $('link').value, shape = choice('shape'), detail = Number(choice('detail')), spread = choice('spread');
    const key = [link, shape, detail, spread, part].join('|');
    let checks = null;
    const stale = !current || current.key !== key || current.image !== image;
    if (!manual || stale) {
      await ready;
      const best = await autoPlan(image, link, { shape, detail, spread, section: part }, readers);
      if (id !== run) return;
      current = Object.assign(best.plan, { key, image });
      if (!manual) { $('strength').value = best.strength; checks = best.checks; }
    }
    const p = current;
    $('kind').textContent = KIND[p.mode === 'inside' ? 'inside' : p.logo.shape === 'outline' ? 'outline' : 'plate'];
    showParts(p, spread);
    const s = Number($('strength').value);
    items = draw(p, s);
    const px = p.mode === 'inside' ? 2000 : 1200;
    $('art').classList.toggle('sheet', p.mode === 'inside');
    paint($('out'), raster(p, items, px));
    paint($('orig'), raster(p, [], px));
    const st = document.documentElement.style;
    st.setProperty('--stage', `rgb(${p.pal.dark.join(' ')})`);
    $('auto').disabled = !manual;
    $('auto').textContent = manual ? 'Reset to automatic' : 'Chosen for you';
    await nextFrame();
    if (id !== run) return;
    checks ||= await runChecks(p, items, readers);
    if (id !== run) return;
    report(checks);
    const across = Math.max(p.extent.w, p.extent.h) / p.mod;
    $('size').textContent = `Print it at least ${Math.max(20, Math.ceil((across * 0.4) / 5) * 5)} mm across, and try it on real phones first. Always opens ${p.link}. The link is stored in the picture itself, so the code has no expiry.`;
    $('png').disabled = $('svg').disabled = !checks.some((c) => c.reads);
    store.set({ link, shape, detail });
  } catch (e) {
    current = null;
    $('verdict').textContent = 'Nothing to scan yet';
    $('checks').replaceChildren();
    $('size').textContent = '';
    $('kind').textContent = '';
    say(e.message, true);
  } finally {
    if (id === run) $('art').classList.remove('busy');
  }
}

/** One button per letter, tile or side, drawn from the logo itself. */
function showParts(p, spread) {
  $('cover').hidden = p.mode !== 'inside';
  if (p.mode !== 'inside') return;
  $('parts').hidden = spread !== 'part';
  $('several').hidden = p.codes.length < 2;
  const art = canvasOf(p.logo.art);
  $('parts').replaceChildren(...p.sections.map((b, i) => {
    const btn = document.createElement('button'), c = document.createElement('canvas'), k = 64 / Math.max(b.w, b.h);
    c.width = Math.ceil(b.w * k); c.height = Math.ceil(b.h * k);
    c.getContext('2d').drawImage(art, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
    btn.type = 'button'; btn.append(c);
    btn.setAttribute('aria-label', `Part ${i + 1} of ${p.sections.length}`);
    btn.setAttribute('aria-pressed', i === part);
    btn.onclick = () => { part = i; manual = false; update(); };
    return btn;
  }));
}

let timer;
const later = (ms = 250) => { clearTimeout(timer); timer = setTimeout(update, ms); };

async function useFile(f) {
  if (!f) return;
  const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  try { await loadImage(url, f.name); part = 0; mark(null); manual = false; update(); } catch (e) { say(e.message, true); }
}
const mark = (n) => document.querySelectorAll('#samples button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.n === n));

$('samples').append(...SAMPLES.map((n) => {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.n = n; b.setAttribute('aria-label', `Use the ${n} sample`);
  const i = new Image(); i.src = `samples/logos/${n}.png`; i.alt = '';
  b.append(i);
  b.onclick = async () => { await loadImage(i.src, `${n}.png`); mark(n); part = 0; manual = false; update(); };
  return b;
}));

$('panel').addEventListener('submit', (e) => { e.preventDefault(); update(); });
$('file').addEventListener('change', (e) => { useFile(e.target.files[0]); e.target.value = ''; });
$('link').addEventListener('input', () => later(450));
$('shape').addEventListener('change', () => { manual = false; later(0); });
for (const n of ['tile', 'tcolour', 'white']) $(n).addEventListener('change', () => { part = 0; manual = false; dress(); later(0); });
$('spread').addEventListener('change', () => { manual = false; later(0); });
$('detail').addEventListener('change', () => { manual = false; later(0); });
$('strength').addEventListener('input', () => { manual = true; later(120); });
$('auto').addEventListener('click', () => { manual = false; update(); });
addEventListener('dragover', (e) => { e.preventDefault(); $('logoset').classList.add('over'); });
addEventListener('dragleave', () => $('logoset').classList.remove('over'));
addEventListener('drop', (e) => { e.preventDefault(); $('logoset').classList.remove('over'); useFile(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { const f = [...e.clipboardData.files][0]; if (f) useFile(f); });

const peek = (on) => { $('art').classList.toggle('peek', on); $('peek').setAttribute('aria-pressed', on); };
$('peek').addEventListener('pointerdown', () => peek(true));
for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) $('peek').addEventListener(ev, () => peek(false));
$('peek').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); peek(true); } });
$('peek').addEventListener('keyup', () => peek(false));

async function save(blob, filename) {
  try {
    // Inside a Claude artifact plain downloads are blocked, so use its own route.
    if (window.claude?.use) {
      const d = await window.claude.use('downloads');
      if (d) { await d.save({ filename, data: blob }); return; }
      say('Saving is not available in this view. Right-click or long-press the image instead.', true);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) {
    console.warn(e);
    say('The file was not saved.', true);
  }
}
const canvasOf = (img) => { const c = document.createElement('canvas'); paint(c, img); return c; };
const paper = () => $('paper').checked;
$('png').addEventListener('click', () => {
  const img = raster(current, items, current.mode === 'inside' ? 3000 : 2400);
  canvasOf(paper() ? onPaper(img) : img).toBlob((b) => save(b, `${name}-qr.png`), 'image/png');
});
$('svg').addEventListener('click', () => {
  const svg = toSVG(current, items, canvasOf(current.logo.art).toDataURL());
  save(new Blob([paper() ? svgOnPaper(svg) : svg], { type: 'image/svg+xml' }), `${name}-qr.svg`);
});

const old = store.get();
$('link').value = old.link || 'example.com/menu';
for (const n of ['shape', 'detail']) { const el = document.querySelector(`input[name=${n}][value="${old[n]}"]`); if (el) el.checked = true; }
loadImage(`samples/logos/${SAMPLES[0]}.png`, `${SAMPLES[0]}.png`).then(() => { mark(SAMPLES[0]); update(); }).catch((e) => say(e.message, true));
