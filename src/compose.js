// Lays the QR over the logo and draws it. All geometry is in module units.
import { encode, minVersion, MAX_VERSION } from './qr.js';
import { INK, layouts, drawStrokes, rasterStrokes, inkColour } from './strokes.js';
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
  // Share of the outline that is see-through: a ring or a frame is not a solid shape.
  const k = Math.max(1, Math.max(box.w, box.h) / 160), W = Math.ceil(box.w / k) + 2, H = Math.ceil(box.h / k) + 2, open = new Uint8Array(W * H), todo = [0];
  const clear = (x, y) => x < 1 || y < 1 || x > W - 2 || y > H - 2
    || (d[(Math.min(src.height - 1, box.y + Math.floor((y - 0.5) * k)) * w + Math.min(w - 1, box.x + Math.floor((x - 0.5) * k))) * 4 + 3] || 0) < 128;
  open[0] = 1;
  for (let i; (i = todo.pop()) !== undefined;) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = (i % W) + dx, y = ((i / W) | 0) + dy, j = y * W + x;
    if (x >= 0 && y >= 0 && x < W && y < H && !open[j] && clear(x, y)) { open[j] = 1; todo.push(j); }
  }
  let shape = 0, gap = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!open[y * W + x]) { shape++; if (clear(x, y)) gap++; }
  const fits = orient(image, 'auto', 41);
  const kind = fits.logo.shape === 'outline' ? 'badge' : ink > solid * 0.35 ? 'strokes' : 'light';
  const out = { kind, src, box, holes: gap / (shape || 1), pale: 1 - ink / (solid || 1), ink: ink / (box.w * box.h), tone: tone / (ink || 1),
    // How wide a code can be, as a share of the logo's longer side.
    room: fits.spot.side / Math.max(fits.frame?.w ?? fits.logo.art.width, fits.frame?.h ?? fits.logo.art.height) };
  analysed.set(image, out);
  return out;
}
const analysed = new WeakMap();

function planInside(image, text, opts) {
  const { src } = analyse(image), found = layouts(src, text, opts);
  const codes = found?.layouts[opts.pick || 0];
  if (!codes) return null;
  const S = found.study, first = codes[0];
  return { mode: 'inside', kind: 'strokes', text, link: text, study: S, sections: found.sections.map((q) => q.box), spread: found.spread, codes,
    logo: { art: S.art, shape: 'inside' }, frame: null, extent: { w: S.w, h: S.h }, pal: { dark: inkColour(S, first), light: [255, 255, 255] },
    qr: first.code.qr, N: first.N, mod: first.mod, choices: found.layouts.length, stray: codes.reduce((n, g) => n + g.code.stray.size, 0) };
}

/** Starting version of a full look. Coarser squares read better; at 4 the artwork breaks up. */
export const DETAIL = 5;

/** Work that does not depend on how strongly the QR is drawn. */
export function plan(image, link, { shape = 'auto', level = 'M', detail, pick = 0, spread = 'auto', section = 0 } = {}) {
  const text = normaliseLink(link);
  const { kind } = analyse(image);
  if (shape === 'inside' || (shape === 'auto' && kind === 'strokes')) {
    const p = planInside(image, text, { detail: detail ?? 6, pick, spread, section });
    if (p) return p;
    if (shape === 'inside') throw new Error('The strokes of this logo are too thin to hold a code. Try Auto, Circle or Square.');
  }
  const version = minVersion(text, level, Math.min(MAX_VERSION, detail ?? DETAIL));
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
  // How much of the artwork survives, 0 to 1. Cells on letters and edges count, plain areas do not.
  let kept = 0, art = 0;
  for (let i = 0; i < N * N; i++) if (!qr.kind[i]) { const f = at(i % N, (i / N) | 0).focus; art += f; if (qr.dark[i] === want[i]) kept += f; }
  return { mode: 'badge', kind, text, link: text, logo, frame, extent, pal, qr, N, mod, ox, oy, cells, bounds: { cols0, rows0, cols1, rows1, gw, gh }, inkAt,
    agreement: same / total, clarity: art ? kept / art : 1 };
}

/**
 * Drawing list for one strength. 0 = barely touches the logo, 1 = strongest QR.
 * Modules that already agree with the logo are left alone.
 */
export function draw(p, strength) {
  if (p.mode === 'inside') return drawStrokes(p, strength);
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
      // Keep a clear border round the code, with the texture outside it.
      const edge = c.x >= -2 && c.y >= -2 && c.x <= N + 1 && c.y <= N + 1;
      const off = !edge && c.focus < 0.4 && hash(c.x + 91, c.y - 37) < 0.36;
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
    if (!inQR) { items.push({ t: 'dot', x: c.x + 0.5, y: c.y + 0.5, r: 0.36 + 0.08 * strength, fill }); continue; }
    // Readers sample cells, not dots: fill them on plain areas, ease off a touch over the artwork.
    const full = 0.9 + 0.1 * strength, over = 0.9;
    const s = forced ? Math.max(0.92, full) : full + (over - full) * Math.min(1, c.focus * 1.5);
    items.push({ t: 'box', x: c.x + 0.5 - s / 2, y: c.y + 0.5 - s / 2, s, r: 0.1, fill });
  }
  // A clear border, one cell wide, and square corner markers. Strict readers need both.
  for (let y = -1; y <= N; y++) for (let x = -1; x <= N; x++) if (x < 0 || y < 0 || x === N || y === N)
    items.push({ t: 'box', x: x - 0.02, y: y - 0.02, s: 1.04, r: 0, fill: pal.light });
  if (qr.version > 1) {
    // The one alignment mark readers use to correct for a tilted phone.
    const a = N - 9, ink = p.inkAt(a + 2, a + 2);
    items.push({ t: 'box', x: a, y: a, s: 5, r: 0.18, fill: ink });
    items.push({ t: 'box', x: a + 1, y: a + 1, s: 3, r: 0.1, fill: pal.light });
    items.push({ t: 'box', x: a + 2, y: a + 2, s: 1, r: 0.35, fill: ink });
  }
  for (const [fx, fy] of [[0, 0], [N - 7, 0], [0, N - 7]]) {
    const ink = p.inkAt(fx + 3, fy + 3);
    items.push({ t: 'box', x: fx - 1, y: fy - 1, s: 9, r: 0.34, fill: pal.light });
    items.push({ t: 'box', x: fx, y: fy, s: 7, r: 0.26, fill: ink });
    items.push({ t: 'box', x: fx + 1, y: fy + 1, s: 5, r: 0.15, fill: pal.light });
    items.push({ t: 'box', x: fx + 2, y: fy + 2, s: 3, r: 0.12, fill: ink });
  }
  return items;
}

/** Rasterise to RGBA. `size` is the longer side in pixels. */
export function raster(p, items, size = 1600) {
  const k = size / Math.max(p.extent.w, p.extent.h);
  if (p.mode === 'inside') return rasterStrokes(p, items, k);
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

/** Put a finished picture on white with a clear margin, so it scans on any page. */
export function onPaper(img, share = 0.07, square = false) {
  const m = Math.round(Math.max(img.width, img.height) * share), side = Math.max(img.width, img.height) + m * 2;
  const w = square ? side : img.width + m * 2, h = square ? side : img.height + m * 2;
  const mx = Math.round((w - img.width) / 2), my = Math.round((h - img.height) / 2);
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4, o = ((y + my) * w + x + mx) * 4, a = img.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) data[o + c] = img.data[i + c] * a + 255 * (1 - a);
    }
  return { width: w, height: h, data };
}
export function svgOnPaper(svg, share = 0.07) {
  const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg).map(Number), m = Math.max(w, h) * share;
  const W = +(w + 2 * m).toFixed(2), H = +(h + 2 * m).toFixed(2);
  return svg.replace(/<svg [^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m.toFixed(2)} ${-m.toFixed(2)} ${W} ${H}" width="${W}" height="${H}"><rect x="${-m.toFixed(2)}" y="${-m.toFixed(2)}" width="${W}" height="${H}" fill="#fff"/>`);
}

/** Vector marks over the logo artwork. `href` is the prepared artwork as a data URL. */
export function toSVG(p, items, href) {
  const { width: W, height: H } = p.logo.art;
  if (p.mode === 'inside') {
    const n = (v) => +v.toFixed(3), groups = new Map();
    for (const i of items) {
      const mark = i.t === 'dot' ? `<circle cx="${n(i.x)}" cy="${n(i.y)}" r="${n(i.r)}" fill="${css(i.fill)}"/>`
        : `<rect x="${n(i.x)}" y="${n(i.y)}" width="${n(i.s)}" height="${n(i.s)}" rx="${n(i.r)}" fill="${css(i.fill)}"/>`;
      const key = i.free ? 'over' : 'in', g = groups.get(i.grid) || [];
      if (!g.length || g[g.length - 1].key !== key) g.push({ key, body: '' });
      g[g.length - 1].body += mark;
      groups.set(i.grid, g);
    }
    // Marks stay inside the ink by using the logo itself as a mask.
    const layers = [...groups].map(([g, runs]) => runs.map((r) =>
      `<g${r.key === 'in' ? ' mask="url(#ink)"' : ''}><g transform="matrix(${g.map((v) => +v.toFixed(5)).join(' ')})">${r.body}</g></g>`).join('')).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><mask id="ink" style="mask-type:alpha"><image href="${href}" width="${W}" height="${H}"/></mask></defs><image href="${href}" width="${W}" height="${H}"/>${layers}</svg>`;
  }
  const f = (v) => +v.toFixed(2);
  const X = (v) => f(v * p.mod + p.ox), Y = (v) => f(v * p.mod + p.oy), S = (v) => f(v * p.mod);
  const body = items.map((i) => i.t === 'dot'
    ? `<circle cx="${X(i.x)}" cy="${Y(i.y)}" r="${S(i.r)}" fill="${css(i.fill)}"/>`
    : `<rect x="${X(i.x)}" y="${Y(i.y)}" width="${S(i.s)}" height="${S(i.s)}" rx="${S(i.r)}" fill="${css(i.fill)}"/>`).join('');
  const t = p.frame, { w, h } = p.extent;
  const turn = t ? ` transform="translate(${f(t.ax)} ${f(t.ay)}) rotate(${-t.deg}) translate(${f(-t.bx)} ${f(-t.by)})"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><g${turn}><image href="${href}" width="${W}" height="${H}"/>${body}</g></svg>`;
}
