import { plan, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink } from './compose.js';
import { check, CHECKS, PHONE, makeStrictDecoder, makeWasmDecoder } from './verify.js';
import { onTile } from './tile.js';
export { onTile, plan, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink, check, CHECKS, makeStrictDecoder, makeWasmDecoder };

// Starts above zero on purpose: a print run needs headroom beyond the bare minimum.
export const STEPS = [0.3, 0.45, 0.6, 0.8, 1];

export const runChecks = (p, items, readers) => check(raster(p, items, 1200), p.text, readers);

const trial = async (p, strength, readers) => {
  const checks = await runChecks(p, draw(p, strength), readers);
  return { plan: p, strength, checks, reads: checks.reduce((n, c) => n + c.reads, 0), full: checks.length * readers.length };
};

/** Lightest treatment that every reader passes, else the one read most often. */
async function lightest(p, readers, steps = STEPS) {
  let best = null;
  for (const s of steps) {
    const r = await trial(p, s, readers);
    if (!best || r.reads > best.reads) best = r;
    if (r.reads >= r.full - 1) break;
  }
  return best;
}

/** Plan, try the options, keep the best. Resolves to { plan, strength, checks }. */
export async function autoPlan(image, link, opts, readers) {
  const first = plan(image, link, opts);
  let best = null;
  if (first.mode === 'inside') {
    // Position decides more than anything, so photograph the whole logo with the code at each
    // spot. Every dot outside the ink costs a little, to keep the logo clean.
    let top = null;
    for (let pick = 0; pick < first.choices; pick++) {
      const p = pick ? plan(image, link, { ...opts, pick }) : first;
      const shots = await check(raster(p, draw(p, 0.5), 1200), p.text, readers, PHONE);
      const score = shots.reduce((n, c) => n + c.reads, 0) + p.codes[0].rank * 1.5;
      if (!top || score > top.score) top = { p, score };
    }
    return trial(top.p, 0.5, readers);
  }
  for (let detail = opts.detail ?? 6; detail >= 4; detail--) {
    const p = best ? plan(image, link, { ...opts, detail }) : first;
    if (best && p.qr.version >= best.plan.qr.version) break;
    const r = await lightest(p, readers);
    // Same score with a much lighter touch also wins: the logo reads better.
    if (!best || r.reads > best.reads || (r.reads === best.reads && r.strength < best.strength - 0.25)) best = r;
    if (best.reads >= best.full - 1 && best.strength <= 0.6) break;
  }
  return best;
}
