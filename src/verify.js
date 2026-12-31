// Scan checks. Each one imitates something that goes wrong between print and phone.
import { resample } from './logo.js';

/**
 * A strict reader (@paulmillr/qr). Forgiving readers pass codes that real phones refuse, so
 * this one has the casting vote. decodeQR throws when it finds nothing.
 */
export const makeStrictDecoder = (decodeQR) => (d, w, h) => {
  try { return decodeQR({ width: w, height: h, data: d }); } catch { return null; }
};

export const CHECKS = [
  { id: 'clean', label: 'Straight on', size: 900 },
  { id: 'small', label: 'Small or far away', size: 480 },
  { id: 'blur', label: 'Slightly out of focus', size: 900, blur: 0.0022 },
  { id: 'tilt', label: 'Phone tilted', size: 900, tilt: 9 },
  { id: 'dim', label: 'Dim light', size: 800, dim: true },
];

/** A phone pointed at the whole logo, which fills part of the frame. No help for small codes. */
export const PHONE = [
  { id: 'mid', size: 850, blur: 0.0014, tilt: -7 },
  { id: 'far', size: 620, blur: 0.0018, tilt: 3 },
  { id: 'dim', size: 850, dim: true, tilt: -2 },
];

/**
 * Harder than CHECKS: far away, badly focused, small in the frame. Nearly every design passes
 * CHECKS, so these are what tells a sturdy code from a fragile one.
 */
export const TOUGH = [
  { id: 'mid', size: 850, blur: 0.0014, tilt: -7 },
  { id: 'far', size: 620, blur: 0.0018, tilt: 3 },
  { id: 'far500', size: 500, blur: 0.0016, tilt: 4 },
  { id: 'far420', size: 420, blur: 0.0016, tilt: -5 },
  { id: 'far360', size: 360, blur: 0.0018, tilt: 3 },
  { id: 'far300', size: 300, blur: 0.0018, tilt: -3 },
  { id: 'soft', size: 800, blur: 0.0035, tilt: 6 },
  { id: 'softer', size: 800, blur: 0.005, tilt: -4 },
];

/** Put the artwork on a page and degrade it. Returns opaque RGBA. */
export function scene(img, { size, blur = 0, tilt = 0, dim = false }, page = 255) {
  const k = size / Math.max(img.width, img.height);
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const src = resample(img, 0, 0, img.width, img.height, w, h);
  const pad = Math.round(size * 0.12);
  const D = Math.max(w, h) + pad * 2;
  let out = new Float32Array(D * D * 3).fill(page);
  const t = (tilt * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t);
  for (let y = 0; y < D; y++)
    for (let x = 0; x < D; x++) {
      const dx = x - D / 2, dy = y - D / 2;
      const u = cs * dx + sn * dy + w / 2, v = -sn * dx + cs * dy + h / 2;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
      const fx = u - x0, fy = v - y0, o = (y * D + x) * 3, i = (y0 * w + x0) * 4;
      const mix = (c) => (src[i + c] * (1 - fx) + src[i + 4 + c] * fx) * (1 - fy)
        + (src[i + w * 4 + c] * (1 - fx) + src[i + w * 4 + 4 + c] * fx) * fy;
      const a = mix(3);
      for (let c = 0; c < 3; c++) out[o + c] = mix(c) + page * (1 - a);
    }
  const r = blur ? Math.max(1, Math.round(blur * size)) : 0;
  if (r) for (let pass = 0; pass < 2; pass++) out = box(box(out, D, r, 3, D * 3), D, r, D * 3, 3);
  const data = new Uint8ClampedArray(D * D * 4);
  let seed = 7;
  for (let i = 0; i < D * D; i++) {
    let n = 0;
    if (dim) { seed = (seed * 16807) % 2147483647; n = (seed / 2147483647 - 0.5) * 22; }
    for (let c = 0; c < 3; c++) data[i * 4 + c] = dim ? 24 + out[i * 3 + c] * 0.42 + n : out[i * 3 + c];
    data[i * 4 + 3] = 255;
  }
  return { width: D, height: D, data };
}

function box(src, D, r, step, line) {
  const out = new Float32Array(src.length), n = 2 * r + 1;
  for (let l = 0; l < D; l++)
    for (let c = 0; c < 3; c++) {
      const b = l * line + c;
      let s = 0;
      for (let i = -r; i <= r; i++) s += src[b + Math.min(D - 1, Math.max(0, i)) * step];
      for (let i = 0; i < D; i++) {
        out[b + i * step] = s / n;
        s += src[b + Math.min(D - 1, i + r + 1) * step] - src[b + Math.max(0, i - r) * step];
      }
    }
  return out;
}

/**
 * Run every check with every reader. `ok` means they all read the exact link, because one
 * forgiving reader says little about a real phone. `reads` counts how many did.
 */
export async function check(img, text, readers, checks = CHECKS) {
  const out = [];
  for (const c of checks) {
    const s = scene(img, c);
    let reads = 0;
    for (const read of readers) if ((await read(s.data, s.width, s.height)) ?.toLowerCase() === text.toLowerCase()) reads++;
    out.push({ id: c.id, label: c.label, ok: reads === readers.length, reads });
  }
  return out;
}

/** Wrap zxing-wasm (the C++ engine) in the same shape. */
export const makeWasmDecoder = (readBarcodes) => async (d, w, h) => {
  const r = await readBarcodes({ data: d, width: w, height: h, colorSpace: 'srgb' }, { formats: ['QRCode'], maxNumberOfSymbols: 1 });
  return r[0]?.text ?? null;
};
