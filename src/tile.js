// Puts a logo on a rounded square, like an app icon, so a thin or open mark gets room for a code.
import { cut, bounds, resample } from './logo.js';

export function parseColour(text) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text).trim());
  if (!m) throw new Error(`"${text}" is not a colour. Use a hex code such as #0053E2.`);
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/**
 * colour: the tile. mark: optional single colour for the logo, such as white.
 * share: how much of the tile the logo spans. Three corners belong to the code, so keep it near 0.62.
 */
export function onTile(image, { colour, mark, share = 0.62, radius = 0.2, size = 1200 }) {
  const bg = parseColour(colour), ink = mark ? parseColour(mark) : null;
  const src = cut(image), b = bounds(src), k = (share * size) / Math.max(b.w, b.h);
  const w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k));
  const art = resample(src, b.x, b.y, b.w, b.h, w, h); // premultiplied, alpha 0..1
  const x0 = Math.round((size - w) / 2), y0 = Math.round((size - h) / 2), R = radius * size;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4, i = ((y - y0) * w + x - x0) * 4;
      const over = x >= x0 && y >= y0 && x < x0 + w && y < y0 + h, a = over ? art[i + 3] : 0;
      for (let c = 0; c < 3; c++) data[o + c] = bg[c] * (1 - a) + (ink ? ink[c] * a : over ? art[i + c] : 0);
      const qx = Math.abs(x + 0.5 - size / 2) - size / 2 + R, qy = Math.abs(y + 0.5 - size / 2) - size / 2 + R;
      const far = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - R;
      data[o + 3] = 255 * Math.max(0, Math.min(1, 0.5 - far));
    }
  return { width: size, height: size, data };
}
