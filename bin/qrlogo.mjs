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
import { onTile, plan, draw, raster, toSVG, onPaper, svgOnPaper, autoPlan, runChecks, makeStrictDecoder, makeWasmDecoder } from '../src/index.js';

const wasm = fs.readFileSync(createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm'));
prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) } });
export const readers = [makeWasmDecoder(readBarcodes), makeStrictDecoder(decodeQR)];
export const readImage = (f) => {
  const buf = fs.readFileSync(f);
  return buf[0] === 0xff ? jpeg.decode(buf, { useTArray: true }) : PNG.sync.read(buf);
};
export const png = (img) => PNG.sync.write(Object.assign(new PNG({ width: img.width, height: img.height }), { data: Buffer.from(img.data.buffer) }));

export async function generate(file, link, { strength, size = 1600, tile, ...opts } = {}) {
  const image = tile ? onTile(readImage(file), tile) : readImage(file);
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
    tile: { type: 'string' }, mark: { type: 'string' }, fill: { type: 'string' } } });
  if (a.length < 2) { console.error('usage: qrlogo <logo.png|jpg> <link> [-o out.png|out.svg] [--shape auto|inside|outline|circle|square] [--level L|M|Q|H] [--detail 6-20] [--strength 0-1] [--size 1600] [--spread auto|whole] [--part 1] [--tile #0053E2] [--mark #FFFFFF] [--fill 0.62] [--paper] [--post]'); process.exit(2); }
  const opts = {};
  if (v.shape) opts.shape = v.shape;
  if (v.level) opts.level = v.level.toUpperCase();
  if (v.spread) opts.spread = v.spread;
  if (v.part) { opts.spread = 'part'; opts.section = Number(v.part) - 1; }
  if (v.tile) opts.tile = { colour: v.tile, mark: v.mark, ...(v.fill && { share: Number(v.fill) }) };
  for (const k of ['detail', 'strength', 'size']) if (v[k] !== undefined) opts[k] = Number(v[k]);
  const r = await generate(a[0], a[1], opts);
  const out = v.out || path.basename(a[0]).replace(/\.\w+$/, '') + '-qr.png';
  fs.writeFileSync(out, out.endsWith('.svg') ? (v.paper ? svgOnPaper(r.svg()) : r.svg()) : png(v.post ? onPaper(r.image, 0.07, true) : v.paper ? onPaper(r.image) : r.image));
  console.log(`${out}  opens ${r.plan.link}  code ${r.plan.mode === 'inside' ? 'inside the ink' : 'fills the shape'}  shape ${r.plan.logo.shape}  version ${r.plan.qr.version}-${r.plan.qr.level}  strength ${r.strength}`);
  for (const c of r.checks) console.log(`  ${c.ok ? 'pass' : 'FAIL'}  ${c.label}`);
  if (r.checks.some((c) => !c.ok)) process.exitCode = 1;
}
