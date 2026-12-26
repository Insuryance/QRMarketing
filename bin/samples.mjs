// Regenerates samples/out from samples/logos.
import fs from 'node:fs';
import { STYLES } from '../src/index.js';
import { generate, png } from './qrlogo.mjs';
const links = {};
fs.mkdirSync('samples/out', { recursive: true });
for (const f of fs.readdirSync('samples/logos').filter((n) => n.endsWith('.png'))) {
  const name = f.replace('.png', '');
  for (const style of STYLES) {
  const link = `https://example.com/${name}`;
  const t = Date.now();
  const r = await generate(`samples/logos/${f}`, link, { size: 1000, style });
  fs.writeFileSync(`samples/out/${name}-${style}.png`, png(r.image));
  links[`${name}-${style}`] = [r.plan.text, Math.max(r.plan.extent.w, r.plan.extent.h) / r.plan.mod];
  console.log(name.padEnd(10), style.padEnd(7), `v${r.plan.qr.version}${r.plan.qr.level} checks ${r.checks.filter((c) => c.ok).length}/${r.checks.length} ${Date.now() - t}ms`);
  }
}
fs.writeFileSync('samples/links.json', JSON.stringify(links, null, 1));
