// Lays the QR over the logo and draws it. All geometry is in module units.
import { encode, minVersion, MAX_VERSION } from './qr.js';
import { prepare, placeSquare, palette, resample, toGray, gray } from './logo.js';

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

/** Work that does not depend on how strongly the QR is drawn. */
export function plan(image, link, { shape = 'auto', level = 'M', detail = 6 } = {}) {
  const text = normaliseLink(link);
  const logo = prepare(image, shape);
  const pal = palette(logo.art, logo.mask);
  const version = minVersion(text, level, Math.min(MAX_VERSION, detail));
  const N = version * 4 + 17;
  const { width: W, height: H } = logo.art;
  // One clear module around the symbol stays inside the outline.
  const spot = logo.shape === 'outline' ? placeSquare(logo.art, logo.square, N) : logo.square;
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
  return { text, logo, pal, qr, N, mod, ox, oy, cells, bounds: { cols0, rows0, cols1, rows1, gw, gh },
    agreement: same / total };
}

/**
 * Drawing list for one strength. 0 = barely touches the logo, 1 = strongest QR.
 * Modules that already agree with the logo are left alone.
 */
export function draw(p, strength) {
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
    const fill = mild ? toGray(c.rgb, dark ? Math.max(0, dMax - 12) : Math.min(255, lMin + 12)) : dark ? pal.dark : pal.light;
    // Full QR texture on empty areas, small dots over the artwork.
    const calm = 0.36 + 0.08 * strength, tight = 0.23 + 0.17 * strength;
    let r = calm + (tight - calm) * Math.min(1, c.focus * 1.5);
    if (forced) r = Math.max(r, 0.3 + 0.12 * strength);
    items.push({ t: 'dot', x: c.x + 0.5, y: c.y + 0.5, r, fill });
  }
  if (qr.version > 1) {
    // The one alignment mark readers use to correct for a tilted phone.
    const a = N - 9;
    items.push({ t: 'box', x: a, y: a, s: 5, r: 1.2, fill: pal.dark });
    items.push({ t: 'box', x: a + 1, y: a + 1, s: 3, r: 0.7, fill: pal.light });
    items.push({ t: 'box', x: a + 2, y: a + 2, s: 1, r: 0.35, fill: pal.dark });
  }
  for (const [fx, fy] of [[0, 0], [N - 7, 0], [0, N - 7]]) {
    items.push({ t: 'box', x: fx - 1, y: fy - 1, s: 9, r: 2.3, fill: pal.light });
    items.push({ t: 'box', x: fx, y: fy, s: 7, r: 1.7, fill: pal.dark });
    items.push({ t: 'box', x: fx + 1, y: fy + 1, s: 5, r: 1, fill: pal.light });
    items.push({ t: 'box', x: fx + 2, y: fy + 2, s: 3, r: 0.8, fill: pal.dark });
  }
  return items;
}

/** Rasterise to RGBA. `size` is the longer side in pixels. */
export function raster(p, items, size = 1600) {
  const { width: W, height: H } = p.logo.art;
  const k = size / Math.max(W, H);
  const w = Math.round(W * k), h = Math.round(H * k);
  const base = resample(p.logo.art, 0, 0, W, H, w, h);
  const m = p.mod * k, ox = p.ox * k, oy = p.oy * k;
  const over = (i, fill, a) => {
    const q = i * 4;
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
        if (a > 0) over(y * w + x, it.fill, Math.min(1, a));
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

/** Vector marks over the logo artwork. `href` is the prepared artwork as a data URL. */
export function toSVG(p, items, href) {
  const { width: W, height: H } = p.logo.art;
  const f = (v) => +v.toFixed(2);
  const X = (v) => f(v * p.mod + p.ox), Y = (v) => f(v * p.mod + p.oy), S = (v) => f(v * p.mod);
  const body = items.map((i) => i.t === 'dot'
    ? `<circle cx="${X(i.x)}" cy="${Y(i.y)}" r="${S(i.r)}" fill="${css(i.fill)}"/>`
    : `<rect x="${X(i.x)}" y="${Y(i.y)}" width="${S(i.s)}" height="${S(i.s)}" rx="${S(i.r)}" fill="${css(i.fill)}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><image href="${href}" width="${W}" height="${H}"/>${body}</svg>`;
}
