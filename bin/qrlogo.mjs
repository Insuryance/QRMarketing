#!/usr/bin/env node
// qrlogo <logo.png|jpg> <link> [-o out.png] [options]. Run it without arguments to list them.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import decodeQR from '@paulmillr/qr/decode.js';
import { readBarcodes, prepareZXingModule } from 'zxing-wasm/reader';
import { createRequire } from 'node:module';
import { dress, STYLES, plan, draw, raster, toSVG, onPaper, svgOnPaper, autoPlan, runChecks, makeStrictDecoder, makeWasmDecoder } from '../src/index.js';

const wasm = fs.readFileSync(createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm'));
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) } });
export const readers = [makeWasmDecoder(readBarcodes), makeStrictDecoder(decodeQR)];
export const readImage = (f) => {
  const buf = fs.readFileSync(f);
  return buf[0] === 0xff ? jpeg.decode(buf, { useTArray: true }) : PNG.sync.read(buf);
};
export const png = (img) => PNG.sync.write(Object.assign(new PNG({ width: img.width, height: img.height }), { data: Buffer.from(img.data.buffer) }));

export async function generate(file, link, { strength, size = 1600, style, tile, ...opts } = {}) {
  let image = readImage(file);
  if (style || tile) image = dress(image, style || 'full', tile);
  if (style === 'inside') opts.shape = 'inside';
  let picked;
  if (strength === undefined) picked = await autoPlan(image, link, opts, readers);
  else {
    const p = plan(image, link, opts);
    picked = { plan: p, strength, checks: await runChecks(p, draw(p, strength), readers) };
  }
  const p = picked.plan;
  const items = draw(p, picked.strength);
  const art = 'data:image/png;base64,' + png(p.logo.art).toString('base64');
  return { ...picked, image: raster(p, items, size), svg: () => toSVG(p, items, art) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const { values: v, positionals: a } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string', short: 'o' }, shape: { type: 'string' }, level: { type: 'string' },
    detail: { type: 'string' }, strength: { type: 'string' }, size: { type: 'string' }, spread: { type: 'string' }, part: { type: 'string' }, paper: { type: 'boolean' }, post: { type: 'boolean' },
    tile: { type: 'string' }, mark: { type: 'string' }, fill: { type: 'string' }, style: { type: 'string' } } });
  const usage = `Turn a logo into a QR code.

  qrlogo <logo.png|jpg> <link> [options]

  --style full      the code covers the complete logo, inside and around the mark. Easiest to scan
  --style inside    the code lives inside the mark itself, with nothing outside it
  --style both      makes one of each (default)
  -o, --out FILE    where to save, .png or .svg

Full:    --tile "#0053E2"  tile colour    --mark "#FFFFFF"  redraw the logo in one colour
         --tile none       use the logo's own shape, even when a tile would scan better
         --fill 0.62       how much of the tile the logo spans
Inside:  --part 1          use this letter or tile, in reading order
Both:    --post            white square, ready for X or Instagram
         --paper           white margin, same shape as the logo
         --size 1600       longer side in pixels
Expert:  --detail 4-20  --strength 0-1  --level L|M|Q|H  --shape auto|inside|outline|circle|square  --spread auto|whole`;
  if (a.length < 2) { console.error(usage); process.exit(2); }
  const opts = {};
  if (v.shape) opts.shape = v.shape;
  if (v.level) opts.level = v.level.toUpperCase();
  if (v.spread) opts.spread = v.spread;
  if (v.part) { opts.spread = 'part'; opts.section = Number(v.part) - 1; }
  for (const k of ['detail', 'strength', 'size']) if (v[k] !== undefined) opts[k] = Number(v[k]);
  const tile = v.tile === 'none' ? false : v.tile || v.mark || v.fill ? { ...(v.tile && { colour: v.tile }), ...(v.mark && { mark: v.mark }), ...(v.fill && { share: Number(v.fill) }) } : undefined;
  // --shape is the expert route and skips the two ready-made styles.
  const style = v.style || (v.shape ? null : v.tile || v.mark || v.fill ? 'full' : v.part ? 'inside' : 'both');
  if (style && style !== 'both' && !STYLES.includes(style)) { console.error(`--style must be full, inside or both, not "${style}"`); process.exit(2); }
  const out = v.out || path.basename(a[0]).replace(/\.\w+$/, '') + '-qr.png';
  let made = 0;
  for (const s of style === 'both' ? STYLES : [style]) {
    let r;
    try { r = await generate(a[0], a[1], { ...opts, style: s, tile: s === 'inside' ? undefined : tile }); }
    catch (e) { console.error(`${s ?? 'code'}: ${e.message}`); process.exitCode = 1; continue; }
    const file = style === 'both' ? out.replace(/(\.\w+)$/, `-${s}$1`) : out;
    fs.writeFileSync(file, file.endsWith('.svg') ? (v.paper || v.post ? svgOnPaper(r.svg()) : r.svg()) : png(v.post ? onPaper(r.image, 0.07, true) : v.paper ? onPaper(r.image) : r.image));
    const ok = r.checks.filter((c) => c.ok).length;
    console.log(`${file}  opens ${r.plan.link}  ${ok} of ${r.checks.length} scan checks passed${ok < r.checks.length ? ` (missed: ${r.checks.filter((c) => !c.ok).map((c) => c.label.toLowerCase()).join(', ')})` : ''}`);
    made++;
  }
  if (!made) process.exitCode = 1;
}
