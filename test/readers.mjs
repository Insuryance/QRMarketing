// Helper for phone_bench.py: reads raw grey frames with two JavaScript scanners.
import fs from 'node:fs';
import decodeQR from '@paulmillr/qr/decode.js';
import jsqr from 'jsqr';
const dir = process.argv[2], jsQR = jsqr.default || jsqr;
const out = JSON.parse(fs.readFileSync(`${dir}/m.json`)).map(({ i, w, h }) => {
  const g = fs.readFileSync(`${dir}/${i}.raw`), d = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) { d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = g[p]; d[p * 4 + 3] = 255; }
  let strict = null;
  try { strict = decodeQR({ width: w, height: h, data: d }); } catch { /* not found */ }
  return [jsQR(d, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null, strict];
});
fs.writeFileSync(`${dir}/o.json`, JSON.stringify(out));
