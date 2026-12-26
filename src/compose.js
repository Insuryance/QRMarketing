// Lays the QR over the logo and draws it. All geometry is in module units.
import { encode, compact, minVersion, MAX_VERSION } from './qr.js';
import { searchSpots, fit, insideVersions } from './inside.js';
import { prepare, placeSquare, palette, cut, bounds, rotate, resample, toGray, gray } from './logo.js';

const css = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

export function normaliseLink(raw) {
  const t = String(raw).trim();
  if (!t) throw new Error('Add the link this logo should open.');
  const full = /^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[\w.-]+:\d/.test(t) ? t : `https://${t}`;
  let u;
  try { u = new URL(full); } catch { throw new Error('That link is not valid. Example: yourcompany.com/offer'); }
  if (/^https?:$/.test(u.protocol) && !u.hostname.includes('.') && u.hostname !== 'localhost')
    throw new Error('That link is not valid. Example: yourcompany.com/offer');
  return full;
}

/**
 * Upright, or tilted 45 degrees when that gives the code clearly more room (diamonds, hearts),
 * then quarter-turned so the corner without a marker falls on the busiest part of the logo.
 * Work happens in the turned frame; `frame` maps it back to the way the logo really sits.
 */
function orient(image, shape, N) {
  const upright = prepare(image, shape);
  const plain = { logo: upright, frame: null, spot: upright.square };
  if (shape === 'circle' || shape === 'square') return plain;
  const src = cut(image), { width: w, height: h } = src, box = bounds(src);
  const D = Math.ceil(Math.hypot(w, h));
  const turned = (deg) => {
    const logo = prepare(rotate(src, deg, { w: D, h: D, ax: D / 2, ay: D / 2, bx: w / 2, by: h / 2 }), 'outline');
    return { logo, frame: { deg, w: box.w, h: box.h, ax: w / 2 - box.x, ay: h / 2 - box.y,
      bx: D / 2 - logo.offset.x, by: D / 2 - logo.offset.y } };
  };
  let deg = 0, pick = upright.shape === 'outline' ? plain : null;
  const tilt = turned(45);
  const room = Math.max(pick ? upright.square.side : 0, 0.42 * Math.max(box.w, box.h));
  if (tilt.logo.roomy >= 0.42 && tilt.logo.square.side > room * 1.15) { deg = 45; pick = tilt; }
  if (!pick) return plain;
  let spot = placeSquare(pick.logo.art, pick.logo.square, N);
  if (spot.turn) {
    pick = turned(deg + spot.turn * 90);
    spot = placeSquare(pick.logo.art, pick.logo.square, N, 0);
  }
  return { ...pick, spot };
}

/**
 * First look at what the logo is, because that decides where the code can live.
 *   badge   a solid shape (circle, shield, tile): the code fills it, artwork stays on top
 *   strokes lettering or an open symbol: the code goes inside the ink itself
 *   light   pale artwork with no ink to work with: needs a dark plate
 */
export function analyse(image) {
  if (analysed.has(image)) return analysed.get(image);
  const src = cut(image), box = bounds(src), { width: w, data: d } = src;
  let solid = 0, ink = 0, tone = 0;
  for (let y = box.y; y < box.y + box.h; y++)
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 128) continue;
      solid++;
      const g = gray(d[i], d[i + 1], d[i + 2]);
      if (g < INK) { ink++; tone += g; }
    }
  const fits = orient(image, 'auto', 41);
  const kind = fits.logo.shape === 'outline' ? 'badge' : ink > solid * 0.35 ? 'strokes' : 'light';
  const out = { kind, src, box, ink: ink / (box.w * box.h), tone: tone / (ink || 1) };
  analysed.set(image, out);
  return out;
}
const analysed = new WeakMap(), spots = new WeakMap();
const INK = 205; // lighter than this is paper, not ink

/** Ink in one module, weighted so that its centre decides which side of the edge it is on. */
function coverage(ink, w, K, x, y) {
  let core = 0, all = 0;
  for (let j = 0; j < K; j++)
    for (let i = 0; i < K; i++) {
      const a = ink[(y * K + j) * w + x * K + i];
      all += a;
      if (i > 2 && i < 7 && j > 2 && j < 7) core += a;
    }
  core /= 16; all /= K * K;
  return core >= 0.5 ? 0.5 + all / 2 : core * 0.98;
}

function planInside(image, text, detail, pick) {
  const { src, box } = analyse(image), { width: w, height: h } = src;
  const D = Math.ceil(Math.hypot(w, h)), k = Math.min(1, 380 / Math.max(box.w, box.h));
  const turns = new Map();
  const turn = (deg) => {
    if (!turns.has(deg)) turns.set(deg, rotate(src, deg, { w: D, h: D, ax: D / 2, ay: D / 2, bx: w / 2, by: h / 2 }));
    return turns.get(deg);
  };
  const inked = (px) => {
    const out = new Float32Array(px.length / 4);
    for (let i = 0; i < out.length; i++) {
      const a = px[i * 4 + 3];
      out[i] = a > 0 && gray(px[i * 4] / a, px[i * 4 + 1] / a, px[i * 4 + 2] / a) < INK ? a : 0;
    }
    return out;
  };
  const link = compact(text);
  const key = `${text}|${detail}`;
  let list = spots.get(image);
  if (!list || list.key !== key) {
    const masks = [0, 90, 180, 270, 45, 135, 225, 315].map((deg) => {
      const r = turn(deg), b = bounds(r), mw = Math.round(b.w * k), mh = Math.round(b.h * k);
      return { deg, b, w: mw, h: mh, ink: inked(resample(r, b.x, b.y, b.w, b.h, mw, mh)) };
    });
    // Encode for real at each spot, then rank by what actually ends up outside the ink.
    const found = searchSpots(masks, link, insideVersions(link, detail), 26).map((c) => {
      const N = c.version * 4 + 17, K = 10, S = (c.mod * N) / k, r = turn(c.deg), b = c.mask.b;
      const ink = inked(resample(r, b.x + c.x / k, b.y + c.y / k, S, S, N * K, N * K));
      c.code = fit(link, c.version, (x, y) => coverage(ink, N * K, K, x, y));
      // Pale ink against white is hard for many phones, so darker parts of the logo come first.
      const area = resample(r, b.x + c.x / k, b.y + c.y / k, S, S, N, N);
      let tone = 0, n = 0;
      for (let i = 0; i < N * N; i++) if (c.code.inside[i] && area[i * 4 + 3] > 0.5) { tone += gray(area[i * 4], area[i * 4 + 1], area[i * 4 + 2]) / area[i * 4 + 3]; n++; }
      c.tone = tone / (n || 1);
      c.rank = c.value - c.code.stray.size * 0.09 - Math.max(0, c.tone - 70) / 90;
      return c;
    });
    found.sort((p, q) => q.rank - p.rank);
    list = { key, found: found.slice(0, 10) };
    spots.set(image, list);
  }
  const c = list.found[pick];
  if (!c) return null;

  const r = turn(c.deg), b = c.mask.b;
  const art = { width: b.w, height: b.h, data: new Uint8ClampedArray(b.w * b.h * 4) };
  for (let y = 0; y < b.h; y++)
    art.data.set(r.data.subarray(((y + b.y) * D + b.x) * 4, ((y + b.y) * D + b.x + b.w) * 4), y * b.w * 4);
  const mod = c.mod / k, ox = c.x / k, oy = c.y / k, N = c.version * 4 + 17;
  const cols0 = -Math.ceil(ox / mod), rows0 = -Math.ceil(oy / mod);
  const gw = Math.ceil((b.w - ox) / mod) - cols0, gh = Math.ceil((b.h - oy) / mod) - rows0;
  const K = 10, px = resample(art, ox + cols0 * mod, oy + rows0 * mod, gw * mod, gh * mod, gw * K, gh * K);
  const ink = inked(px);
  const cells = [];
  for (let cy = 0; cy < gh; cy++)
    for (let cx = 0; cx < gw; cx++) {
      let core = 0, all = 0, R = 0, G = 0, B = 0, lo = 1;
      for (let j = 0; j < K; j++)
        for (let i = 0; i < K; i++) {
          const o = (cy * K + j) * gw * K + cx * K + i, a = ink[o];
          all += a; lo = Math.min(lo, a);
          if (i > 2 && i < 7 && j > 2 && j < 7) core += a;
          if (a > 0) { R += px[o * 4]; G += px[o * 4 + 1]; B += px[o * 4 + 2]; }
        }
      const n = all || 1;
      cells.push({ x: cx + cols0, y: cy + rows0, core: core / 16, all: all / (K * K), lo, rgb: [R / n, G / n, B / n], y0: gray(R / n, G / n, B / n) });
    }
  const at = (x, y) => {
    const X = x - cols0, Y = y - rows0;
    return X < 0 || Y < 0 || X >= gw || Y >= gh ? null : cells[Y * gw + X];
  };
  const code = c.code;
  const frame = { deg: c.deg, w: box.w, h: box.h, ax: w / 2 - box.x, ay: h / 2 - box.y, bx: D / 2 - b.x, by: D / 2 - b.y };
  const inkOf = (x, y, s) => {
    let R = 0, G = 0, B = 0, n = 1e-6;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      const q = at(x + i, y + j);
      if (q) { R += q.rgb[0] * q.all; G += q.rgb[1] * q.all; B += q.rgb[2] * q.all; n += q.all; }
    }
    const rgb = [R / n, G / n, B / n];
    return gray(...rgb) > 118 ? toGray(rgb, 112) : rgb;
  };
  return { mode: 'inside', kind: 'strokes', text: link.text, link: text, logo: { art, shape: 'inside' }, frame, extent: { w: box.w, h: box.h },
    pal: { dark: inkOf(0, 0, 7), light: [255, 255, 255] }, qr: code.qr, code, spot: c, N, mod, ox, oy, cells, inkOf,
    choices: list.found.length, agreement: 1 - code.stray.size / (N * N) };
}

function drawInside(p, strength) {
  const { qr, code, N, cells, inkOf } = p, items = [];
  const nearFinder = (x, y) => [[0, 0], [N - 7, 0], [0, N - 7]].some(([a, b]) => x >= a - 1 && x <= a + 7 && y >= b - 1 && y <= b + 7);
  const r = 0.38 + 0.08 * strength, half = 0.46 + 0.06 * strength, white = [255, 255, 255];
  // Draw the small alignment mark crisply when all of it sits on ink.
  const a = N - 9;
  let marked = true;
  for (let y = a; y < a + 5; y++) for (let x = a; x < a + 5; x++) if (!code.inside[y * N + x]) marked = false;
  const inMark = (x, y) => marked && x >= a && x < a + 5 && y >= a && y < a + 5;
  for (const c of cells) {
    const { x, y } = c, inQR = x >= 0 && y >= 0 && x < N && y < N;
    if (nearFinder(x, y) || inMark(x, y)) continue;
    if (!inQR) {
      // The rest of the ink carries the same texture so the logo reads as one piece.
      // A plain margin next to the code helps cameras find it.
      const gap = Math.max(-x, x - N + 1, -y, y - N + 1);
      if (gap > 1 && c.lo > 0.97 && hash(x + 91, y - 37) < 0.4) items.push({ t: 'dot', x: x + 0.5, y: y + 0.5, r: 0.33, fill: white });
      continue;
    }
    const i = y * N + x;
    if (code.inside[i]) {
      // Full cells, not dots: a camera blurs small dots into the ink around them.
      if (!qr.dark[i]) items.push({ t: 'box', x: x + 0.5 - half, y: y + 0.5 - half, s: half * 2, r: 0.3, fill: white });
      else if (c.y0 > 150) items.push({ t: 'dot', x: x + 0.5, y: y + 0.5, r: r + 0.05, fill: toGray(c.rgb, 135 - 30 * strength) });
    }
  }
  if (marked) {
    const ink = inkOf(a, a, 5);
    items.push({ t: 'box', x: a, y: a, s: 5, r: 1.2, fill: ink }, { t: 'box', x: a + 1, y: a + 1, s: 3, r: 0.7, fill: white },
      { t: 'box', x: a + 2, y: a + 2, s: 1, r: 0.35, fill: ink });
  }
  for (const i of code.stray) {
    const x = i % N, y = Math.floor(i / N);
    if (!nearFinder(x, y)) items.push({ t: 'dot', x: x + 0.5, y: y + 0.5, r: 0.36, fill: p.pal.dark, free: true });
  }
  for (const [fx, fy] of [[0, 0], [N - 7, 0], [0, N - 7]]) {
    const ink = inkOf(fx, fy, 7);
    items.push({ t: 'box', x: fx - 1, y: fy - 1, s: 9, r: 2, fill: white });
    items.push({ t: 'box', x: fx, y: fy, s: 7, r: 1.7, fill: ink, free: true });
    items.push({ t: 'box', x: fx + 1, y: fy + 1, s: 5, r: 1, fill: white, free: true });
    items.push({ t: 'box', x: fx + 2, y: fy + 2, s: 3, r: 0.8, fill: ink, free: true });
  }
  return items;
}

/** Work that does not depend on how strongly the QR is drawn. */
export function plan(image, link, { shape = 'auto', level = 'M', detail = 6, pick = 0 } = {}) {
  const text = normaliseLink(link);
  const { kind } = analyse(image);
  if (shape === 'inside' || (shape === 'auto' && kind === 'strokes')) {
    const p = planInside(image, text, detail, pick);
    if (p) return p;
    if (shape === 'inside') throw new Error('The strokes of this logo are too thin to hold a code. Try Auto, Circle or Square.');
  }
  const version = minVersion(text, level, Math.min(MAX_VERSION, detail));
  const N = version * 4 + 17;
  const { logo, frame, spot } = orient(image, shape, N);
  const pal = palette(logo.art, logo.mask);
  const { width: W, height: H } = logo.art;
  // One clear module around the symbol stays inside the outline.
  const mod = spot.side / (N + 2);
  const ox = spot.x + mod, oy = spot.y + mod;
  const cols0 = -Math.ceil(ox / mod), rows0 = -Math.ceil(oy / mod);
  const cols1 = Math.ceil((W - ox) / mod), rows1 = Math.ceil((H - oy) / mod);
  const gw = cols1 - cols0, gh = rows1 - rows0;

  // What the logo looks like at every module centre.
  const K = 8;
  const px = resample(logo.art, ox + cols0 * mod, oy + rows0 * mod, gw * mod, gh * mod, gw * K, gh * K);
  const cells = [];
  const at = (cx, cy) => cells[(cy - rows0) * gw + cx - cols0];
  for (let cy = rows0; cy < rows1; cy++)
    for (let cx = cols0; cx < cols1; cx++) {
      let r = 0, g = 0, b = 0, a = 0, minA = 1, n = 0, s = 0, s2 = 0;
      for (let j = 0; j < K; j++)
        for (let i = 0; i < K; i++) {
          const o = (((cy - rows0) * K + j) * gw * K + (cx - cols0) * K + i) * 4;
          minA = Math.min(minA, px[o + 3]);
          const y = gray(px[o], px[o + 1], px[o + 2]);
          s += y; s2 += y * y;
          if (i > 1 && i < K - 2 && j > 1 && j < K - 2) { r += px[o]; g += px[o + 1]; b += px[o + 2]; a += px[o + 3]; n++; }
        }
      const k = a || 1;
      const rgb = [r / k, g / k, b / k], T = K * K;
      cells.push({ x: cx, y: cy, rgb, y0: gray(...rgb), inside: minA > 0.97, sd: Math.sqrt(Math.max(0, s2 / T - (s / T) ** 2)) });
    }

  // Which tone is the artwork and which is the backdrop? The backdrop hugs the outline.
  let edgeDark = 0, edgeAll = 0;
  for (const c of cells) {
    if (!c.inside) continue;
    const ring = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const X = c.x + dx, Y = c.y + dy;
      return X < cols0 || Y < rows0 || X >= cols1 || Y >= rows1 || !at(X, Y).inside;
    });
    if (ring) { edgeAll++; if (c.y0 < pal.split) edgeDark++; }
  }
  const backdropDark = edgeDark > edgeAll / 2;

  for (const c of cells) {
    // Contrast across the 3x3 neighbourhood: high near letters and edges.
    let lo = 255, hi = 0, sd = c.sd;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const X = c.x + dx, Y = c.y + dy;
        if (X < cols0 || Y < rows0 || X >= cols1 || Y >= rows1) continue;
        const q = at(X, Y);
        if (!q.inside) continue;
        lo = Math.min(lo, q.y0); hi = Math.max(hi, q.y0); sd = Math.max(sd, q.sd);
      }
    const figure = (c.y0 < pal.split) !== backdropDark;
    c.busy = Math.min(1, Math.max(hi - lo, sd * 1.6) / 110);
    c.focus = Math.min(1, c.busy + (figure ? 0.8 : 0));
  }

  // Give every module the dark colour of the nearest solid part of the logo.
  const queue = [];
  for (const c of cells) {
    if (!c.inside || c.y0 >= pal.split || c.sd > 25) continue;
    const far = (d) => Math.hypot(d[0] - c.rgb[0], d[1] - c.rgb[1], d[2] - c.rgb[2]);
    c.ink = pal.darks.reduce((a, b) => (far(b) < far(a) ? b : a));
    queue.push(c);
  }
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = c.x + dx, Y = c.y + dy;
      if (X < cols0 || Y < rows0 || X >= cols1 || Y >= rows1) continue;
      const q = at(X, Y);
      if (!q.ink) { q.ink = c.ink; queue.push(q); }
    }
  }
  const inkAt = (x, y) => at(x, y).ink || pal.dark;

  const want = new Uint8Array(N * N), weight = new Float64Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const c = at(x, y), i = y * N + x;
      want[i] = c.y0 < pal.split ? 1 : 0;
      weight[i] = Math.min(1, 0.25 + Math.abs(c.y0 - pal.split) / 70) * (0.12 + c.focus) + hash(x, y) * 0.004;
    }
  const qr = encode(text, { version, level, want, weight });
  let same = 0, total = 0;
  for (let i = 0; i < N * N; i++) if (!qr.kind[i]) { total++; if (qr.dark[i] === want[i]) same++; }
  const extent = frame ? { w: frame.w, h: frame.h } : { w: W, h: H };
  return { mode: 'badge', kind, text, link: text, logo, frame, extent, pal, qr, N, mod, ox, oy, cells, bounds: { cols0, rows0, cols1, rows1, gw, gh }, inkAt,
    agreement: same / total };
}

/**
 * Drawing list for one strength. 0 = barely touches the logo, 1 = strongest QR.
 * Modules that already agree with the logo are left alone.
 */
export function draw(p, strength) {
  if (p.mode === 'inside') return drawInside(p, strength);
  const { qr, N, pal, cells } = p;
  const items = [];
  const dMax = pal.split - (22 + 34 * strength);
  const lMin = pal.split + (30 + 34 * strength);
  const nearFinder = (x, y) => {
    const f = (fx, fy) => x >= fx - 1 && x <= fx + 7 && y >= fy - 1 && y <= fy + 7;
    return f(0, 0) || f(N - 7, 0) || f(0, N - 7)
      || (qr.version > 1 && x >= N - 9 && x <= N - 5 && y >= N - 9 && y <= N - 5);
  };
  for (const c of cells) {
    if (!c.inside || nearFinder(c.x, c.y)) continue;
    const inQR = c.x >= 0 && c.y >= 0 && c.x < N && c.y < N;
    let dark, forced = false;
    if (inQR) {
      dark = qr.dark[c.y * N + c.x] === 1;
      forced = qr.kind[c.y * N + c.x] !== 0;
    } else {
      // Outside the symbol: same texture, purely decorative, and only on quiet areas.
      const off = c.focus < 0.4 && hash(c.x + 91, c.y - 37) < 0.36;
      if (!off) continue;
      dark = c.y0 >= pal.split;
    }
    if (dark ? c.y0 <= dMax : c.y0 >= lMin) {
      // Agrees already, unless a letter edge crosses the module centre.
      if (c.sd < 40 || !inQR) continue;
    }
    const gap = dark ? c.y0 - dMax : lMin - c.y0;
    // Soft in-between tones get a nudge; anything on an edge uses the logo's own colours.
    const mild = gap < 45 && c.sd < 14;
    const fill = mild ? toGray(c.rgb, dark ? Math.max(0, dMax - 12) : Math.min(255, lMin + 12)) : dark ? c.ink || pal.dark : pal.light;
    // Full QR texture on empty areas, small dots over the artwork.
    const calm = 0.36 + 0.08 * strength, tight = 0.23 + 0.17 * strength;
    let r = calm + (tight - calm) * Math.min(1, c.focus * 1.5);
    if (forced) r = Math.max(r, 0.3 + 0.12 * strength);
    items.push({ t: 'dot', x: c.x + 0.5, y: c.y + 0.5, r, fill });
  }
  if (qr.version > 1) {
    // The one alignment mark readers use to correct for a tilted phone.
    const a = N - 9, ink = p.inkAt(a + 2, a + 2);
    items.push({ t: 'box', x: a, y: a, s: 5, r: 1.2, fill: ink });
    items.push({ t: 'box', x: a + 1, y: a + 1, s: 3, r: 0.7, fill: pal.light });
    items.push({ t: 'box', x: a + 2, y: a + 2, s: 1, r: 0.35, fill: ink });
  }
  for (const [fx, fy] of [[0, 0], [N - 7, 0], [0, N - 7]]) {
    const ink = p.inkAt(fx + 3, fy + 3);
    items.push({ t: 'box', x: fx - 1, y: fy - 1, s: 9, r: 2.3, fill: pal.light });
    items.push({ t: 'box', x: fx, y: fy, s: 7, r: 1.7, fill: ink });
    items.push({ t: 'box', x: fx + 1, y: fy + 1, s: 5, r: 1, fill: pal.light });
    items.push({ t: 'box', x: fx + 2, y: fy + 2, s: 3, r: 0.8, fill: ink });
  }
  return items;
}

/** Rasterise to RGBA. `size` is the longer side in pixels. */
export function raster(p, items, size = 1600) {
  const k = size / Math.max(p.extent.w, p.extent.h);
  const img = flat(p, items, k), f = p.frame;
  if (!f) return img;
  return rotate(img, -f.deg, { w: Math.round(f.w * k), h: Math.round(f.h * k),
    ax: f.ax * k, ay: f.ay * k, bx: f.bx * k, by: f.by * k });
}

function flat(p, items, k) {
  const { width: W, height: H } = p.logo.art;
  const w = Math.round(W * k), h = Math.round(H * k);
  const base = resample(p.logo.art, 0, 0, W, H, w, h);
  const m = p.mod * k, ox = p.ox * k, oy = p.oy * k;
  const over = (i, fill, a, free) => {
    const q = i * 4;
    if (free) {
      for (let c = 0; c < 3; c++) base[q + c] = fill[c] * a + base[q + c] * (1 - a);
      base[q + 3] = a + base[q + 3] * (1 - a);
      return;
    }
    // Marks are clipped by the logo outline.
    const A = a * base[q + 3];
    for (let c = 0; c < 3; c++) base[q + c] = fill[c] * A + base[q + c] * (1 - a);
  };
  for (const it of items) {
    const half = it.t === 'dot' ? it.r : it.s / 2;
    const cx = (it.t === 'dot' ? it.x : it.x + half) * m + ox;
    const cy = (it.t === 'dot' ? it.y : it.y + half) * m + oy;
    const R = half * m, rr = it.r * m;
    for (let y = Math.max(0, Math.floor(cy - R - 1)); y < Math.min(h, cy + R + 1); y++)
      for (let x = Math.max(0, Math.floor(cx - R - 1)); x < Math.min(w, cx + R + 1); x++) {
        const dx = Math.abs(x + 0.5 - cx), dy = Math.abs(y + 0.5 - cy);
        let dist;
        if (it.t === 'dot') dist = Math.hypot(dx, dy) - R;
        else {
          const qx = dx - R + rr, qy = dy - R + rr;
          dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
        }
        const a = 0.5 - dist;
        if (a > 0) over(y * w + x, it.fill, Math.min(1, a), it.free);
      }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = base[i * 4 + 3];
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = base[i * 4 + c] / a;
    out[i * 4 + 3] = a * 255;
  }
  return { width: w, height: h, data: out };
}

/** The part of a finished picture around the code itself, as a phone held close would see it. */
export function closeUp(p, img) {
  const k = img.width / p.extent.w, f = p.frame, half = (p.N * p.mod) / 2;
  let x = p.ox + half, y = p.oy + half;
  if (f) {
    const t = (f.deg * Math.PI) / 180, u = x - f.bx, v = y - f.by;
    x = Math.cos(t) * u + Math.sin(t) * v + f.ax; y = -Math.sin(t) * u + Math.cos(t) * v + f.ay;
  }
  const r = half * (f && f.deg % 90 ? 1.9 : 1.45) * k;
  const x0 = Math.max(0, Math.round(x * k - r)), y0 = Math.max(0, Math.round(y * k - r));
  const w = Math.min(img.width, Math.round(x * k + r)) - x0, h = Math.min(img.height, Math.round(y * k + r)) - y0;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) data.set(img.data.subarray(((j + y0) * img.width + x0) * 4, ((j + y0) * img.width + x0 + w) * 4), j * w * 4);
  return { width: w, height: h, data };
}

/** Vector marks over the logo artwork. `href` is the prepared artwork as a data URL. */
export function toSVG(p, items, href) {
  const { width: W, height: H } = p.logo.art;
  const f = (v) => +v.toFixed(2);
  const X = (v) => f(v * p.mod + p.ox), Y = (v) => f(v * p.mod + p.oy), S = (v) => f(v * p.mod);
  const body = items.map((i) => i.t === 'dot'
    ? `<circle cx="${X(i.x)}" cy="${Y(i.y)}" r="${S(i.r)}" fill="${css(i.fill)}"/>`
    : `<rect x="${X(i.x)}" y="${Y(i.y)}" width="${S(i.s)}" height="${S(i.s)}" rx="${S(i.r)}" fill="${css(i.fill)}"/>`).join('');
  const t = p.frame, { w, h } = p.extent;
  const turn = t ? ` transform="translate(${f(t.ax)} ${f(t.ay)}) rotate(${-t.deg}) translate(${f(-t.bx)} ${f(-t.by)})"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g${turn}><image href="${href}" width="${W}" height="${H}"/>${body}</g></svg>`;
}
