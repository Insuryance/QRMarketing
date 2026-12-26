// Regenerates samples/out from samples/logos.
import fs from 'node:fs';
import { generate, png } from './qrlogo.mjs';
fs.mkdirSync('samples/out', { recursive: true });
for (const f of fs.readdirSync('samples/logos').filter((n) => n.endsWith('.png'))) {
  const name = f.replace('.png', '');
  const link = `https://example.com/${name}`;
  const t = Date.now();
  const r = generate(`samples/logos/${f}`, link, { size: 1200 });
  fs.writeFileSync(`samples/out/${name}.png`, png(r.image));
  console.log(name.padEnd(10), r.plan.logo.shape.padEnd(8), `roomy ${r.plan.logo.roomy.toFixed(2)} v${r.plan.qr.version}${r.plan.qr.level} strength ${r.strength} agree ${(r.plan.agreement * 100).toFixed(0)}% checks ${r.checks.filter((c) => c.ok).length}/${r.checks.length} ${Date.now() - t}ms`);
}
