import { dress, needsTile, canGoBare, suggestTile, draw, raster, toSVG, onPaper, svgOnPaper, runChecks, autoPlan, makeStrictDecoder, makeWasmDecoder } from './index.js';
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
const SAMPLES = ['monogram', 'roastery', 'shield', 'heart', 'orbit', 'leafmark', 'wordmark'];
const KEY = 'logo-qr-2';
// tile: null suggested, false none, or a colour. part: -1 best, or a letter or tile.
let image = null, name = 'logo', tile = null, part = -1;
/** One finished result per look: { plan, items, strength, checks, manual } or { error }. */
const looks = { full: {}, inside: {} };

const store = {
  get() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private window */ } },
};
const choice = (n) => document.querySelector(`input[name=${n}]:checked`).value;
const chosen = () => choice('look');
const nextFrame = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); });
const canvasOf = (img) => { const c = document.createElement('canvas'); paint(c, img); return c; };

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
  image = g.getImageData(0, 0, c.width, c.height);
  name = label.replace(/\.\w+$/, '').replace(/[^\w-]+/g, '-') || 'logo';
  $('thumb').src = c.toDataURL();
  $('fname').textContent = label;
  tile = null; part = -1;
  document.querySelector('input[name=mark][value=auto]').checked = true;
}

function paint(canvas, img) {
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
}

/** What the tile controls add up to, in the engine's terms. */
function tileOptions() {
  const mark = choice('mark');
  if (tile === false) return false;
  const colour = tile || (mark === 'auto' ? undefined : suggestTile(image).colour);
  if (!colour && !needsTile(image)) return undefined;
  if (!colour) return undefined;
  return { colour, ...(mark === 'own' ? { mark: null } : mark === 'auto' ? {} : { mark }) };
}

const runs = { full: 0, inside: 0 };

/** Make one look from scratch. */
async function make(style) {
  const id = ++runs[style], card = $(`look-${style}`), old = looks[style];
  if (!image) return;
  card.classList.add('busy'); card.classList.remove('none');
  if (style === chosen()) refresh();
  await nextFrame();
  await ready;
  if (id !== runs[style]) return;
  let next;
  try {
    const link = $('link').value, detail = Number(choice('detail')) || undefined;
    const opts = style === 'full' ? { detail } : { shape: 'inside', detail, ...(part >= 0 && { spread: 'part', section: part }) };
    const best = await autoPlan(dress(image, style, tileOptions()), link, opts, readers, nextFrame);
    if (id !== runs[style]) return;
    next = { plan: best.plan, strength: best.strength, checks: best.checks, items: draw(best.plan, best.strength) };
    store.set({ link, detail: choice('detail'), look: chosen() });
  } catch (e) { next = { error: e.message }; }
  if (id !== runs[style]) return;
  looks[style] = next;
  show(style);
  card.classList.remove('busy');
  if (old !== next) refresh();
}

function show(style) {
  const r = looks[style], card = $(`look-${style}`);
  card.classList.toggle('none', !!r.error);
  card.querySelector('.wait').textContent = r.error || 'Drawing';
  if (r.error) return;
  const px = style === 'inside' ? 1800 : 1200;
  paint(card.querySelector('.out'), raster(r.plan, r.items, px));
  paint(card.querySelector('.orig'), raster(r.plan, [], px));
}

const across = (p) => Math.max(p.extent.w, p.extent.h) / p.mod;

/** Everything on the page that depends on the chosen look. */
function refresh() {
  const style = chosen(), r = looks[style], busy = $(`look-${style}`).classList.contains('busy'), p = r.plan;
  $('forfull').hidden = style !== 'full';
  $('forinside').hidden = style !== 'inside';
  if (image) showTiles();
  if (looks.inside.plan) showParts(looks.inside.plan);
  $('png').disabled = $('svg').disabled = busy || !r.checks?.some((c) => c.reads);
  $('auto').disabled = !r.manual;
  $('auto').textContent = r.manual ? 'Reset to automatic' : 'Chosen for you';
  if (r.strength !== undefined && !r.manual) $('strength').value = r.strength;
  if (busy || !r.checks) {
    $('verdict').textContent = busy ? 'Drawing and test-scanning' : r.error ? 'No code for this look yet' : 'Loading';
    $('checks').replaceChildren(); $('size').textContent = '';
    say(r.error && !busy ? r.error : '', true);
    return;
  }
  const stage = (looks.full.plan || p).pal.dark, light = stage[0] * 0.3 + stage[1] * 0.59 + stage[2] * 0.11 > 150;
  document.documentElement.style.setProperty('--stage', `rgb(${stage.join(' ')})`);
  document.documentElement.style.setProperty('--stage-ink', light ? '#0a0a0a' : '#fff');
  const ok = r.checks.filter((c) => c.ok).length, all = r.checks.length, wide = across(p), tiny = style === 'inside' && wide > 140;
  $('verdict').textContent = ok === all ? 'Scans in every test' : ok ? `Scans in ${ok} of ${all} tests` : 'Hard to scan';
  $('checks').replaceChildren(...r.checks.map((c) => {
    const li = document.createElement('li');
    li.className = c.ok ? '' : 'no';
    li.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="${c.ok ? 'M2.5 8.5l3.6 3.7 7.4-8.2' : 'M3.5 3.5l9 9M12.5 3.5l-9 9'}"/></svg>`;
    li.append(`${c.label}${c.ok ? '' : ' (fails)'}`);
    return li;
  }));
  $('size').textContent = `Print it at least ${Math.max(20, Math.ceil((wide * 0.4) / 5) * 5)} mm across and scan it with a real phone first. It opens ${p.link} and never expires, because the link is stored in the picture.`;
  say(tiny ? 'This logo only has room for a very small code. Full logo will scan far better.'
    : ok === all ? '' : style === 'inside' ? 'For an easier scan, show it larger or choose Full logo.' : 'For an easier scan, move Balance to the right or use a shorter link.', ok !== all || tiny);
}

/** The slider: same layout, different strength. */
async function restrength(manual) {
  const style = chosen(), r = looks[style], id = runs[style];
  if (!r.plan) return;
  if (!manual) return make(style);
  r.manual = true; r.strength = Number($('strength').value); r.items = draw(r.plan, r.strength);
  show(style);
  await nextFrame();
  const checks = await runChecks(r.plan, r.items, readers);
  if (id === runs[style] && looks[style] === r) { r.checks = checks; refresh(); }
}

const press = (b, on) => b.setAttribute('aria-pressed', on);
function showTiles() {
  const s = suggestTile(image), solid = !needsTile(image), list = [];
  const add = (label, value, colour) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (colour) { b.style.background = colour; b.setAttribute('aria-label', label); b.title = label; } else { b.className = 'word'; b.textContent = label; }
    press(b, tile === value);
    b.onclick = () => { tile = value; make('full'); };
    list.push(b);
  };
  add(solid ? 'Logo as it is' : 'Suggested', null);
  if (!solid && canGoBare(image)) add('Logo as it is', false);
  for (const [label, c] of [['Brand colour', s.brand], ['White', '#FFFFFF'], ['Pale', '#F0EEE6'], ['Black', '#141414']]) add(label, c, c);
  const own = document.createElement('label'), pick = document.createElement('input');
  const custom = tile && !list.some((b) => b.getAttribute('aria-pressed') === 'true');
  own.className = 'own' + (custom ? ' on' : ''); own.title = 'Any colour';
  pick.type = 'color'; pick.value = (tile || s.brand).toLowerCase(); pick.setAttribute('aria-label', 'Any colour');
  pick.onchange = () => { tile = pick.value.toUpperCase(); make('full'); };
  own.append(pick);
  if (document.activeElement?.type === 'color') return; // the picker is open
  $('tiles').replaceChildren(...list, own);
  $('marks').hidden = tile === false || (solid && tile === null);
}

/** One button per letter, tile or side, drawn from the logo itself. */
function showParts(p) {
  const art = canvasOf(p.logo.art);
  const button = (i) => {
    const b = document.createElement('button');
    b.type = 'button'; press(b, i === part);
    b.onclick = () => { part = i; make('inside'); };
    return b;
  };
  const best = button(-1);
  best.className = 'word'; best.textContent = 'Best spot';
  $('parts').replaceChildren(best, ...p.sections.map((s, i) => {
    const b = button(i), c = document.createElement('canvas'), k = 64 / Math.max(s.w, s.h);
    c.width = Math.ceil(s.w * k); c.height = Math.ceil(s.h * k);
    c.getContext('2d').drawImage(art, s.x, s.y, s.w, s.h, 0, 0, c.width, c.height);
    b.append(c); b.setAttribute('aria-label', `Part ${i + 1} of ${p.sections.length}`);
    return b;
  }));
}

/** Full first, because it is quick; the inside look follows. */
async function makeAll() { looks.full.manual = looks.inside.manual = false; $('look-inside').classList.add('busy'); runs.inside++; await make('full'); await make('inside'); }

let timer;
const later = (fn, ms = 250) => { clearTimeout(timer); timer = setTimeout(fn, ms); };

const mark = (n) => document.querySelectorAll('#samples button').forEach((b) => press(b, b.dataset.n === n));
async function useFile(f) {
  if (!f) return;
  const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
  try { await loadImage(url, f.name); mark(null); makeAll(); } catch (e) { say(e.message, true); }
}
$('samples').append(...SAMPLES.map((n) => {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.n = n; b.setAttribute('aria-label', `Use the ${n} sample`);
  const i = new Image(); i.src = `samples/logos/${n}.png`; i.alt = '';
  b.append(i);
  b.onclick = async () => { await loadImage(i.src, `${n}.png`); mark(n); makeAll(); };
  return b;
}));

$('panel').addEventListener('submit', (e) => { e.preventDefault(); makeAll(); });
$('file').addEventListener('change', (e) => { useFile(e.target.files[0]); e.target.value = ''; });
$('link').addEventListener('input', () => later(makeAll, 500));
$('looks').addEventListener('change', () => { store.set({ link: $('link').value, detail: choice('detail'), look: chosen() }); refresh(); });
$('detail').addEventListener('change', makeAll);
$('marks').addEventListener('change', () => make('full'));
$('strength').addEventListener('input', () => later(() => restrength(true), 120));
$('auto').addEventListener('click', () => restrength(false));
addEventListener('dragover', (e) => { e.preventDefault(); $('logoset').classList.add('over'); });
addEventListener('dragleave', () => $('logoset').classList.remove('over'));
addEventListener('drop', (e) => { e.preventDefault(); $('logoset').classList.remove('over'); useFile(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { const f = [...e.clipboardData.files][0]; if (f) useFile(f); });

const peek = (on) => { $('looks').classList.toggle('peek', on); press($('peek'), on); };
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
const paper = () => $('paper').checked;
$('png').addEventListener('click', () => {
  const style = chosen(), r = looks[style], img = raster(r.plan, r.items, style === 'inside' ? 3000 : 2400);
  canvasOf(paper() ? onPaper(img) : img).toBlob((b) => save(b, `${name}-qr-${style}.png`), 'image/png');
});
$('svg').addEventListener('click', () => {
  const style = chosen(), r = looks[style], svg = toSVG(r.plan, r.items, canvasOf(r.plan.logo.art).toDataURL());
  save(new Blob([paper() ? svgOnPaper(svg) : svg], { type: 'image/svg+xml' }), `${name}-qr-${style}.svg`);
});

const old = store.get();
$('link').value = old.link || 'example.com/menu';
for (const n of ['detail', 'look']) { const el = document.querySelector(`input[name=${n}][value="${old[n]}"]`); if (el) el.checked = true; }
loadImage(`samples/logos/${SAMPLES[0]}.png`, `${SAMPLES[0]}.png`).then(() => { mark(SAMPLES[0]); makeAll(); }).catch((e) => say(e.message, true));
