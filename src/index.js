import { closeUp, plan, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink } from './compose.js';
import { check, CHECKS, PHONE, makeDecoder, makeWasmDecoder } from './verify.js';
export { plan, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink, check, CHECKS, makeDecoder, makeWasmDecoder };

// Starts above zero on purpose: a print run needs headroom beyond the bare minimum.
export const STEPS = [0.3, 0.45, 0.6, 0.8, 1];

/**
 * Codes inside lettering use smaller modules, so people hold the phone closer. Checks compare
 * like with like: the same number of pixels per module as a code that fills its logo.
 */
export const runChecks = async (p, items, readers) => {
  if (p.mode !== 'inside') return check(raster(p, items, 800), p.text, readers);
  const across = Math.max(p.extent.w, p.extent.h) / p.mod;
  const near = closeUp(p, raster(p, items, Math.round(across * 9)));
  return check(near, p.text, readers, CHECKS, Math.max(near.width, near.height) / 9 / 62);
};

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
    if (r.reads === r.full) break;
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
      const score = shots.reduce((n, c) => n + c.reads, 0) + p.codes[0].rank * 2.5;
      if (!top || score > top.score) top = { p, score };
    }
    const light = await trial(top.p, 0.5, readers);
    if (light.reads === light.full) return light;
    const strong = await trial(top.p, 1, readers);
    return strong.reads > light.reads ? strong : light;
  }
  for (let detail = opts.detail ?? 6; detail >= 4; detail--) {
    const p = best ? plan(image, link, { ...opts, detail }) : first;
    if (best && p.qr.version >= best.plan.qr.version) break;
    const r = await lightest(p, readers);
    // Same score with a much lighter touch also wins: the logo reads better.
    if (!best || r.reads > best.reads || (r.reads === best.reads && r.strength < best.strength - 0.25)) best = r;
    if (best.reads === best.full && best.strength <= 0.6) break;
  }
  return best;
}
