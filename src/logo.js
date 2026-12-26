// Reads a logo: finds its outline, picks where the QR square sits, extracts brand colours.
// Images are plain { width, height, data: RGBA } so this runs in browsers and Node alike.

export const gray = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
const WHITE = [255, 255, 255];

/** Mark the page-coloured area around a logo that was exported without transparency. */
function cutBackground(img) {
  const { width: w, height: h, data: d } = img;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
  if (clear > w * h * 0.01) return { outside: null, bg: null };

  const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  // Only near-white counts as page. A coloured or black square is part of the logo.
  if (corners.filter((c) => Math.min(...c) > 236).length < 3) return { outside: null, bg: null };
  const outside = new Uint8Array(w * h);
  const stack = [];
  const visit = (i) => {
    if (outside[i]) return;
    if (Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 228) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }
  return { outside, bg: WHITE };
}

/** Everything the page cannot reach from the border, i.e. the outline with holes filled. */
function fillHoles(solid, w, h) {
  const out = new Uint8Array(w * h);
  const stack = [];
  const visit = (i) => { if (!solid[i] && !out[i]) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }
  for (let i = 0; i < out.length; i++) out[i] ^= 1;
  return out;
}

/** Largest axis-aligned square inside a mask; ties go to the one nearest the centre. */
export function inscribedSquare(mask, w, h) {
  const dp = new Uint16Array(w * h);
  let best = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      dp[i] = x && y ? 1 + Math.min(dp[i - 1], dp[i - w], dp[i - w - 1]) : 1;
      if (dp[i] > best) best = dp[i];
    }
  let pick = null, near = Infinity;
  const slack = Math.floor(best * 0.985);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (dp[y * w + x] < slack) continue;
      const cx = x - slack / 2, cy = y - slack / 2;
      const dist = (cx - w / 2) ** 2 + (cy - h / 2) ** 2;
      if (dist < near) { near = dist; pick = { x: x - slack + 1, y: y - slack + 1, side: slack }; }
    }
  return pick;
}

/** Area-average downscale / bilinear upscale of a float window into RGBA (premultiplied). */
export function resample(img, sx, sy, sw, sh, dw, dh) {
  const { width: w, height: h, data: d } = img;
  const out = new Float32Array(dw * dh * 4);
  const kx = sw / dw, ky = sh / dh;
  const axis = (n, k, s, lim) => Array.from({ length: n }, (_, i) => {
    const c = s + (i + 0.5) * k, r = Math.max(k, 1) / 2 + (k < 1 ? 0.5 : 0);
    const taps = [];
    let sum = 0;
    for (let p = Math.floor(c - r); p <= Math.ceil(c + r); p++) {
      const wgt = k < 1 ? Math.max(0, 1 - Math.abs(p + 0.5 - c))
        : Math.max(0, Math.min(p + 1, c + r) - Math.max(p, c - r));
      if (wgt > 0) { sum += wgt; if (p >= 0 && p < lim) taps.push(p, wgt); }
    }
    for (let t = 1; t < taps.length; t += 2) taps[t] /= sum;
    return taps;
  });
  const ax = axis(dw, kx, sx, w), ay = axis(dh, ky, sy, h);
  const tmp = new Float32Array(dw * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < dw; x++) {
      const t = ax[x], o = (y * dw + x) * 4;
      for (let q = 0; q < t.length; q += 2) {
        const i = (y * w + t[q]) * 4, a = (d[i + 3] / 255) * t[q + 1];
        tmp[o] += d[i] * a; tmp[o + 1] += d[i + 1] * a; tmp[o + 2] += d[i + 2] * a; tmp[o + 3] += a;
      }
    }
  for (let y = 0; y < dh; y++) {
    const t = ay[y];
    for (let q = 0; q < t.length; q += 2) {
      const src = t[q] * dw * 4, k = t[q + 1], o = y * dw * 4;
      for (let x = 0; x < dw * 4; x++) out[o + x] += tmp[src + x] * k;
    }
  }
  return out;
}

const roundedInside = (x, y, s, r) => {
  const dx = Math.max(r - x, x - (s - r), 0), dy = Math.max(r - y, y - (s - r), 0);
  return dx * dx + dy * dy <= r * r;
};

/** The logo on a transparent background, whatever it was exported on. */
export function cut(img) {
  const { outside } = cutBackground(img);
  if (!outside) return img;
  const data = Uint8ClampedArray.from(img.data);
  for (let i = 0; i < outside.length; i++) if (outside[i]) data[i * 4 + 3] = 0;
  return { width: img.width, height: img.height, data };
}

export function bounds(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3] >= 128) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Sample img through a rotation. (ax, ay) in the output maps to (bx, by) in the input. */
export function rotate(img, deg, { w, h, scale = 1, ax, ay, bx, by }) {
  const t = (deg * Math.PI) / 180, c = Math.cos(t) * scale, s = Math.sin(t) * scale;
  const { width: W, height: H, data: d } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - ax, dy = y + 0.5 - ay;
      const u = c * dx + s * dy + bx - 0.5, v = -s * dx + c * dy + by - 0.5;
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      if (x0 < -1 || y0 < -1 || x0 >= W || y0 >= H) continue;
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const X = x0 + i, Y = y0 + j;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const q = (Y * W + X) * 4, m = (i ? fx : 1 - fx) * (j ? fy : 1 - fy) * d[q + 3];
          r += d[q] * m; g += d[q + 1] * m; b += d[q + 2] * m; a += m;
        }
      if (a <= 0) continue;
      const o = (y * w + x) * 4;
      out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; out[o + 3] = a;
    }
  return { width: w, height: h, data: out };
}

/**
 * Turn any logo into an opaque artwork plus the outline the QR must respect.
 * shape: auto | outline | circle | square
 */
export function prepare(input, shape = 'auto') {
  const { width: w, height: h } = input;
  const { outside, bg } = cutBackground(input);
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < solid.length; i++) solid[i] = (outside ? !outside[i] : input.data[i * 4 + 3] >= 128) ? 1 : 0;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, sum = 0, n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!solid[i]) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      sum += gray(input.data[i * 4], input.data[i * 4 + 1], input.data[i * 4 + 2]); n++;
    }
  if (n < 16) throw new Error('This image looks blank. Try another logo file.');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, big = Math.max(bw, bh);

  const filled = fillHoles(solid, w, h);
  const sq = inscribedSquare(filled, w, h);
  const roomy = sq.side / big;
  let used = shape;
  if (shape === 'auto') used = roomy >= 0.42 ? 'outline' : 'square';

  // Light-on-transparent logos need a dark plate or they vanish.
  const plate = bg || (sum / n > 200 ? [18, 21, 28] : WHITE);

  if (used === 'outline') {
    const art = new Uint8ClampedArray(bw * bh * 4);
    const mask = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const s = (y + y0) * w + x + x0, o = y * bw + x;
        const a = outside ? 1 : input.data[s * 4 + 3] / 255;
        for (let c = 0; c < 3; c++) art[o * 4 + c] = input.data[s * 4 + c] * a + plate[c] * (1 - a);
        mask[o] = filled[s];
        art[o * 4 + 3] = filled[s] ? 255 : outside ? 0 : input.data[s * 4 + 3];
        if (!filled[s] && !outside && a > 0) for (let c = 0; c < 3; c++) art[o * 4 + c] = input.data[s * 4 + c];
      }
    if (outside) feather(art, mask, bw, bh);
    return { art: { width: bw, height: bh, data: art }, mask, shape: used, roomy, plate,
      offset: { x: x0, y: y0 }, square: { x: sq.x - x0, y: sq.y - y0, side: sq.side } };
  }

  // Plate: the logo is fitted whole inside a circle or rounded square.
  const corner = Math.hypot(bw, bh);
  // A logo that already has this outline fills the plate instead of floating in it.
  const fit = used === 'circle'
    ? (roomy > 0.68 && Math.abs(bw - bh) < big * 0.05 && roomy < 0.8 ? big : corner * 1.02)
    : (roomy > 0.8 ? big : big * plateRoom(solid, w, x0 + bw / 2, y0 + bh / 2, x0, y0, x1, y1, big));
  const S = 1000;
  const px = resample(input, x0 + bw / 2 - fit / 2, y0 + bh / 2 - fit / 2, fit, fit, S, S);
  const art = new Uint8ClampedArray(S * S * 4);
  const mask = new Uint8Array(S * S);
  const R = used === 'circle' ? S / 2 : S * 0.09;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x, a = px[i * 4 + 3];
      for (let c = 0; c < 3; c++) art[i * 4 + c] = px[i * 4 + c] + plate[c] * (1 - a);
      mask[i] = roundedInside(x + 0.5, y + 0.5, S, R) ? 1 : 0;
      art[i * 4 + 3] = mask[i] * 255;
    }
  feather(art, mask, S, S);
  return { art: { width: S, height: S, data: art }, mask, shape: used, roomy, plate,
    square: inscribedSquare(mask, S, S) };
}

function feather(art, mask, w, h) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h) s += mask[Y * w + X];
        }
      // Keep the hard edge inside the outline so no page-colour fringe shows.
      art[(y * w + x) * 4 + 3] = mask[y * w + x] ? Math.min(255, Math.max(0, (s - 3) * 51)) : 0;
    }
}

/** How much bigger than the logo a square plate should be so corner markers miss the artwork. */
function plateRoom(solid, w, cx, cy, x0, y0, x1, y1, big) {
  let best = 1.12, low = Infinity;
  for (let room = 1.12; room <= 1.5; room += 0.04) {
    const S = big * room, L = cx - S / 2, T = cy - S / 2, m = S * 0.23;
    let hit = 0, all = 0;
    for (let y = y0; y <= y1; y += 3)
      for (let x = x0; x <= x1; x += 3) {
        if (!solid[y * w + x]) continue;
        all++;
        const u = x - L, v = y - T;
        if ((u < m && v < m) || (u > S - m && v < m) || (u < m && v > S - m)) hit++;
      }
    const cost = (hit / all) * 5 + (room - 1.12) * 0.4;
    if (cost < low) { low = cost; best = room; }
  }
  return best;
}

/**
 * Choose where the QR square sits inside the roomiest square. Shrinking it a little can
 * keep the corner markers off lettering. Trades marker damage against module size.
 */
export function placeSquare(art, max, N, only = null) {
  const { width: W, height: H } = art;
  const k = Math.min(1, 240 / Math.max(W, H));
  const w = Math.round(W * k), h = Math.round(H * k);
  const px = resample(art, 0, 0, W, H, w, h);
  const y = new Float32Array(w * h);
  for (let i = 0; i < y.length; i++) y[i] = gray(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) + 255 * (1 - px[i * 4 + 3]);
  // Summed-area table of edge strength, i.e. where the drawing and lettering are.
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const o = j * w + i;
      const solid = px[o * 4 + 3] > 0.99 && i + 1 < w && j + 1 < h && px[(o + 1) * 4 + 3] > 0.99 && px[(o + w) * 4 + 3] > 0.99;
      const e = solid ? Math.hypot(y[o + 1] - y[o], y[o + w] - y[o]) : 0;
      sat[(j + 1) * (w + 1) + i + 1] = e + sat[j * (w + 1) + i + 1] + sat[(j + 1) * (w + 1) + i] - sat[j * (w + 1) + i];
    }
  const total = sat[sat.length - 1] || 1;
  const box = (x, z, s) => {
    const c = (v, m) => Math.max(0, Math.min(m, Math.round(v * k)));
    const a = c(x, w), b = c(z, h), e = c(x + s, w), f = c(z + s, h);
    return sat[f * (w + 1) + e] - sat[b * (w + 1) + e] - sat[f * (w + 1) + a] + sat[b * (w + 1) + a];
  };
  let best = { ...max, turn: 0 }, low = Infinity;
  for (let q = 1; q >= 0.7; q -= 0.03) {
    const side = max.side * q, spare = max.side - side, m = (side / (N + 2)) * 9;
    for (const fx of [0.5, 0.25, 0.75, 0, 1])
      for (const fy of [0.5, 0.25, 0.75, 0, 1]) {
        const x = max.x + spare * fx, z = max.y + spare * fy;
        // Markers use three corners. `turn` is the quarter turns that leave the busiest one free.
        const at = [box(x + side - m, z + side - m, m), box(x + side - m, z, m), box(x, z, m), box(x, z + side - m, m)];
        const all = at[0] + at[1] + at[2] + at[3];
        for (let turn = 0; turn < 4; turn++) {
          if (only !== null && turn !== only) continue;
          const cost = (all - at[turn]) / total + (1 - q) * 0.25 + (turn ? 0.008 : 0)
            + (Math.abs(fx - 0.5) + Math.abs(fy - 0.5)) * 0.01;
          if (cost < low - 1e-9) { low = cost; best = { x, y: z, side, turn }; }
        }
      }
  }
  return best;
}

export function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = -1, lo = 128, hi = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sB += t * hist[t];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best * 1.000001) { best = v; lo = hi = t; } else if (v >= best * 0.999999) hi = t;
  }
  return (lo + hi) / 2;
}

/** Shift a colour to a target grey level while holding its hue. */
export function toGray([r, g, b], target) {
  const y = gray(r, g, b);
  if (y > target) { const k = target / y; return [r * k, g * k, b * k].map(Math.round); }
  const k = (target - y) / (255 - y || 1);
  return [r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k].map(Math.round);
}

/** Tonal split point plus the logo's own dark and light colours. */
export function palette(art, mask) {
  const hist = new Float64Array(256);
  const bins = new Map();
  let total = 0;
  const step = Math.max(1, Math.floor((art.width * art.height) / 60000));
  for (let i = 0; i < mask.length; i += step) {
    if (!mask[i]) continue;
    const r = art.data[i * 4], g = art.data[i * 4 + 1], b = art.data[i * 4 + 2];
    hist[Math.round(gray(r, g, b))]++;
    total++;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = bins.get(key) || [0, 0, 0, 0];
    e[0] += r; e[1] += g; e[2] += b; e[3]++;
    bins.set(key, e);
  }
  const split = Math.min(165, Math.max(105, otsu(hist, total)));
  const colours = [...bins.values()].filter((e) => e[3] > total * 0.004)
    .map(([r, g, b, n]) => ({ rgb: [r / n, g / n, b / n], n, y: gray(r / n, g / n, b / n) }));
  const chroma = (c) => Math.max(...c.rgb) - Math.min(...c.rgb);
  const top = (list, score) => list.sort((a, b) => score(b) - score(a))[0];
  const darkPick = top(colours.filter((c) => c.y < split - 55), (c) => c.n * (1 + chroma(c) / 90))
    || top(colours.slice(), (c) => c.n * (0.05 + chroma(c) / 255));
  const lightPick = top(colours.filter((c) => c.y > 205), (c) => c.n);
  const dark = darkPick ? (darkPick.y > 96 ? toGray(darkPick.rgb, 96) : darkPick.rgb.map(Math.round)) : [20, 20, 24];
  const light = lightPick ? (lightPick.y < 232 ? toGray(lightPick.rgb, 236) : lightPick.rgb.map(Math.round)) : WHITE.slice();
  // Every solid dark colour in the logo, so dots can match the part they sit on.
  const darks = [];
  for (const c of colours.filter((e) => e.y < split && e.n > total * 0.02).sort((a, b) => b.n - a.n)) {
    const rgb = c.y > 96 ? toGray(c.rgb, 96) : c.rgb.map(Math.round);
    if (darks.every((d) => Math.hypot(d[0] - rgb[0], d[1] - rgb[1], d[2] - rgb[2]) > 60)) darks.push(rgb);
  }
  return { split, dark, light, darks: darks.length ? darks : [dark] };
}
