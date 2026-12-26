// Scan checks. Each one imitates something that goes wrong between print and phone.
import { resample } from './logo.js';

/** Wrap the ZXing library as decode(rgba, w, h) -> text | null. */
export function makeDecoder(Z) {
  const reader = new Z.QRCodeReader();
  const hints = new Map([[Z.DecodeHintType.TRY_HARDER, true]]);
  const read = (g, w, h) => {
    const src = new Z.RGBLuminanceSource(g, w, h);
    for (const B of [Z.HybridBinarizer, Z.GlobalHistogramBinarizer]) {
      try { return reader.decode(new Z.BinaryBitmap(new B(src)), hints).getText(); } catch { /* try the next one */ }
    }
    return null;
  };
  return (d, w, h) => {
    const g = new Uint8ClampedArray(w * h);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 306 + d[i * 4 + 1] * 601 + d[i * 4 + 2] * 117) >> 10;
    const text = read(g, w, h);
    if (text !== null) return text;
    // This port only sweeps level lines, so give a diagonal code a second look, as phone scanners do.
    const D = Math.ceil(Math.hypot(w, h) * 0.8), t = new Uint8ClampedArray(D * D).fill(255), q = Math.SQRT1_2;
    for (let y = 0; y < D; y++)
      for (let x = 0; x < D; x++) {
        const dx = (x - D / 2) * q, dy = (y - D / 2) * q, u = dx + dy + w / 2, v = dy - dx + h / 2;
        const x0 = Math.floor(u), y0 = Math.floor(v);
        if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
        const fx = u - x0, fy = v - y0, i = y0 * w + x0;
        t[y * D + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
      }
    return read(t, D, D);
  };
}

export const CHECKS = [
  { id: 'clean', label: 'Straight on', size: 560 },
  { id: 'small', label: 'Small or far away', size: 300 },
  { id: 'blur', label: 'Slightly out of focus', size: 520, blur: 0.004 },
  { id: 'tilt', label: 'Phone tilted', size: 560, tilt: 14 },
  { id: 'dim', label: 'Dim light', size: 480, dim: true },
];

/** A phone pointed at the whole logo, which fills part of the frame. No help for small codes. */
export const PHONE = [
  { id: 'near', label: 'Phone close', size: 1150, blur: 0.0010, tilt: 4 },
  { id: 'mid', label: 'Phone at arm\u2019s length', size: 800, blur: 0.0013, tilt: -7 },
  { id: 'far', label: 'Phone further back', size: 560, blur: 0.0016, tilt: 9 },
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
 * Run every check with every reader. `ok` means at least one read the exact link;
 * `reads` counts how many did, which is what the tuning maximises.
 */
export async function check(img, text, readers, checks = CHECKS, zoom = 1) {
  const out = [];
  for (const c of checks) {
    const s = scene(img, { ...c, size: Math.round(c.size * zoom), blur: (c.blur || 0) / zoom });
    let reads = 0;
    for (const read of readers) if ((await read(s.data, s.width, s.height)) ?.toLowerCase() === text.toLowerCase()) reads++;
    out.push({ id: c.id, label: c.label, ok: reads > 0, reads });
  }
  return out;
}

/** Wrap zxing-wasm (the C++ engine) in the same shape as makeDecoder. */
export const makeWasmDecoder = (readBarcodes) => async (d, w, h) => {
  const r = await readBarcodes({ data: d, width: w, height: h, colorSpace: 'srgb' }, { formats: ['QRCode'], maxNumberOfSymbols: 1 });
  return r[0]?.text ?? null;
};
