import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import jpeg from 'jpeg-js';
import * as ZXing from '@zxing/library';
import { encode, minVersion, layout, MAX_VERSION } from '../src/qr.js';
import { plan, normaliseLink } from '../src/index.js';
import { generate, readImage } from '../bin/qrlogo.mjs';

// Read the module grid directly: this tests the encoding, not picture detection.
const Z = ZXing.QRCodeReader ? ZXing : ZXing.default;
const scan = (q) => {
  const bits = new Z.BitMatrix(q.size);
  q.dark.forEach((d, i) => { if (d) bits.set(i % q.size, Math.floor(i / q.size)); });
  return new Z.QRCodeReader().getDecoder().decodeBitMatrix(bits, null).getText();
};

test('steered and plain codes decode to the exact link at every version and level', () => {
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const level of ['L', 'M', 'Q', 'H'])
    for (let v = 3; v <= MAX_VERSION; v += v < 8 ? 1 : 3) {
      const text = `https://a.co/${v}`;
      if (layout(v, level).data < text.length + 4) continue;
      const N = v * 4 + 17;
      const want = Uint8Array.from({ length: N * N }, () => (rnd() < 0.5 ? 1 : 0));
      const weight = Float64Array.from({ length: N * N }, rnd);
      assert.equal(scan(encode(text, { version: v, level })), text, `plain ${v}${level}`);
      const q = encode(text, { version: v, level, want, weight });
      assert.equal(scan(q), text, `steered ${v}${level}`);
      if (v >= 6 && level === 'M') {
        let same = 0, n = 0;
        q.kind.forEach((k, i) => { if (!k) { n++; same += q.dark[i] === want[i]; } });
        assert.ok(same / n > 0.7, `only ${same / n} of modules follow the logo`);
      }
    }
});

test('version grows with the link and refuses what cannot fit', () => {
  assert.ok(minVersion('https://a.co/' + 'x'.repeat(200), 'M') > minVersion('https://a.co', 'M'));
  assert.throws(() => minVersion('x'.repeat(5000), 'M'), /too long/);
});

test('links are cleaned up or refused', () => {
  assert.equal(normaliseLink(' acme.com/x '), 'https://acme.com/x');
  assert.equal(normaliseLink('mailto:a@b.co'), 'mailto:a@b.co');
  assert.equal(normaliseLink('acme.com:8080/x'), 'https://acme.com:8080/x');
  for (const bad of ['', 'hello', 'two words']) assert.throws(() => normaliseLink(bad));
});

test('both readers read every sample logo straight on, and all but at most one check agrees', async () => {
  for (const f of fs.readdirSync('samples/logos')) {
    const r = await generate(`samples/logos/${f}`, 'example.com/menu', { size: 400 });
    assert.ok(r.checks[0].ok, `${f} straight on`);
    assert.ok(r.checks.filter((c) => !c.ok).length <= 1, `${f} ${r.checks.map((c) => c.reads)}`);
  }
});

test('a round logo saved as a white-background JPEG keeps its round outline', () => {
  const src = readImage('samples/logos/roastery.png');
  const S = 1000, d = Buffer.alloc(S * S * 4, 255);
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++) {
      const i = (y * src.width + x) * 4, o = ((y + 50) * S + x + 50) * 4, a = src.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) d[o + c] = src.data[i + c] * a + 255 * (1 - a);
    }
  const p = plan(jpeg.decode(jpeg.encode({ width: S, height: S, data: d }, 85).data, { useTArray: true }), 'example.com');
  assert.equal(p.logo.shape, 'outline');
  assert.equal(p.logo.art.data[3], 0, 'corner stays transparent');
});

test('a wordmark carries the code inside its letters, with almost nothing outside', async () => {
  const r = await generate('samples/logos/wordmark.png', 'example.com/menu', { size: 900 });
  assert.equal(r.plan.mode, 'inside');
  assert.ok(r.plan.stray <= 6, `${r.plan.stray} dots outside`);
  assert.ok(r.checks.filter((c) => c.ok).length >= r.checks.length - 1);
  const { cut, bounds, resample } = await import('../src/logo.js');
  const { extent } = r.plan, src = readImage('samples/logos/wordmark.png');
  let added = 0, ink = 0;
  const b = bounds(cut(src)), was = resample(src, b.x, b.y, b.w, b.h, r.image.width, r.image.height);
  assert.equal(extent.w, b.w);
  for (let i = 0; i < r.image.width * r.image.height; i++) {
    if (was[i * 4 + 3] > 0.5) ink++; else if (was[i * 4 + 3] < 0.05 && r.image.data[i * 4 + 3] > 128) added++;
  }
  assert.ok(added / ink < 0.03, `${((added / ink) * 100).toFixed(1)}% extra ink`);
});

test('one part or the whole wordmark can carry the code', async () => {
  const whole = await generate('samples/logos/wordmark.png', 'example.com/menu', { size: 600, spread: 'whole' });
  assert.ok(whole.plan.codes.length >= 3, 'several letters carry a code');
  assert.ok(whole.plan.sections.length >= 5);
  const one = await generate('samples/logos/wordmark.png', 'example.com/menu', { size: 600, spread: 'part', section: 2 });
  assert.equal(one.plan.codes.length, 1);
  const g = one.plan.codes[0], b = one.plan.sections[2], c = g.N / 2;
  const x = g.grid[0] * c + g.grid[2] * c + g.grid[4];
  assert.ok(x > b.x && x < b.x + b.w, 'the code sits in the chosen letter');
});

test('every logo gets a full look, on a tile only when it is not already a solid shape', async () => {
  const { needsTile, suggestTile, dress } = await import('../src/index.js');
  const load = (n) => readImage(`samples/logos/${n}.png`);
  assert.equal(needsTile(load('monogram')), true);
  assert.equal(needsTile(load('roastery')), false);
  // A dark frame with a white face looks solid but is not.
  const S = 400, framed = { width: S, height: S, data: new Uint8ClampedArray(S * S * 4).fill(255) };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
    if (Math.min(x, y, S - 1 - x, S - 1 - y) < 60) framed.data.fill(20, (y * S + x) * 4, (y * S + x) * 4 + 3);
  assert.equal(needsTile(framed), true);
  // Solid, but so wide that the code would span only half of it.
  const wide = { width: 900, height: 480, data: new Uint8ClampedArray(900 * 480 * 4) };
  for (let y = 0; y < 480; y++) for (let x = 0; x < 900; x++)
    if (((x - 450) / 440) ** 2 + ((y - 240) / 230) ** 2 < 1) wide.data.set([20, 60, 160, 255], (y * 900 + x) * 4);
  assert.equal(needsTile(wide), true);
  assert.equal(needsTile(load('heart')), false);
  // ok(), not equal(): a failed equal() prints both pictures and runs out of memory.
  assert.ok(dress(wide, 'full', false) === wide, 'a solid shape may go without');
  assert.equal(needsTile(dress(load('monogram'), 'full', false)), false, 'an open mark still gets a tile');
  assert.deepEqual(suggestTile(load('monogram')), { colour: '#0B6B4F', mark: '#FFFFFF', brand: '#0B6B4F' });
  const r = await generate('samples/logos/monogram.png', 'example.com/menu', { size: 600, style: 'full' });
  assert.equal(r.plan.mode, 'badge');
  assert.ok(r.checks.filter((c) => c.ok).length >= r.checks.length - 1);
});

test('stronger error correction is used only when a logo needs it, and never by overruling a choice', async () => {
  const full = (n, o) => generate(`samples/logos/${n}.png`, 'example.com/menu', { size: 400, style: 'full', ...o });
  const easy = await full('wordmark');
  assert.equal(easy.plan.qr.level, 'M');
  assert.equal(easy.plan.qr.version, 5);
  assert.ok(easy.plan.clarity > 0.85, `artwork kept: ${easy.plan.clarity}`);
  assert.equal((await full('heart')).plan.qr.level, 'Q');
  assert.equal((await full('heart', { level: 'M' })).plan.qr.level, 'M');
  // A link that would need smaller squares at Q stays at M.
  const long = await generate('samples/logos/heart.png', 'example.com/' + 'x'.repeat(66), { size: 400, style: 'full' });
  assert.equal(long.plan.qr.level, 'M');
});

test('the inside look adds nothing outside the mark and keeps every timing cell', async () => {
  const r = await generate('samples/logos/monogram.png', 'example.com/menu', { size: 1000, style: 'inside' });
  assert.equal(r.plan.mode, 'inside');
  assert.equal(r.plan.codes.length, 1);
  assert.equal(r.plan.codes[0].gaps, 0);
  const src = readImage('samples/logos/monogram.png'), { cut, bounds, resample } = await import('../src/logo.js');
  const b = bounds(cut(src)), was = resample(src, b.x, b.y, b.w, b.h, r.image.width, r.image.height);
  let added = 0, ink = 0;
  for (let i = 3; i < was.length; i += 4) { if (was[i] > 0.5) ink++; else if (r.image.data[i] > 128 && was[i] < 0.02) added++; }
  assert.ok(added < ink * 0.01, `${added} of ${ink}`);
});
