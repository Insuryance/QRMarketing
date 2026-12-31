import { plan, DETAIL, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink } from './compose.js';
import { check, CHECKS, PHONE, TOUGH, makeStrictDecoder, makeWasmDecoder } from './verify.js';
import { onTile, suggestTile, pairWith } from './tile.js';
export { onTile, suggestTile, plan, analyse, draw, raster, toSVG, onPaper, svgOnPaper, normaliseLink, check, CHECKS, makeStrictDecoder, makeWasmDecoder };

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

/**
 * Level Q repairs more damage than M but leaves less padding, so the artwork breaks up more.
 * Use it only when the tough photographs say this logo needs it.
 */
async function sturdier(best, image, link, opts, readers, pause) {
  const count = async (r) => (await check(raster(r.plan, draw(r.plan, r.strength), 1200), r.plan.text, readers, TOUGH)).reduce((n, c) => n + c.reads, 0);
  await pause();
  const now = await count(best);
  if (now === TOUGH.length * readers.length) return best;
  const p = plan(image, link, { ...opts, detail: best.plan.qr.version, level: 'Q' });
  if (p.qr.version > best.plan.qr.version) return best; // a long link: smaller squares would undo the gain
  await pause();
  const q = await trial(p, best.strength, readers);
  return q.reads >= best.reads && (await count(q)) > now ? q : best;
}

/** Plan, try the options, keep the best. Resolves to { plan, strength, checks }. */
export async function autoPlan(image, link, opts, readers, pause = () => {}) {
  const first = plan(image, link, opts);
  let best = null;
  if (first.mode === 'inside') {
    // Position decides more than anything, so photograph the whole logo with the code at each
    // spot. Big cells matter most to strict readers, and rank already counts that.
    let top = null;
    for (let pick = 0; pick < Math.min(5, first.choices); pick++) {
      await pause(); // lets a web page stay responsive
      const p = pick ? plan(image, link, { ...opts, pick }) : first;
      const shots = await check(raster(p, draw(p, 0.5), 1000), p.text, readers, PHONE);
      const score = shots.reduce((n, c) => n + c.reads, 0) + p.codes[0].rank * 2.5;
      if (!top || score > top.score) top = { p, score };
    }
    return trial(top.p, 0.5, readers);
  }
  for (let detail = opts.detail ?? DETAIL; detail >= 4; detail--) {
    await pause();
    const p = best ? plan(image, link, { ...opts, detail }) : first;
    if (best && p.qr.version >= best.plan.qr.version) break;
    const r = await lightest(p, readers);
    // Same score with a much lighter touch also wins: the logo reads better.
    if (!best || r.reads > best.reads || (r.reads === best.reads && r.strength < best.strength - 0.25)) best = r;
    if (best.reads >= best.full - 1 && best.strength <= 0.6) break;
  }
  return opts.level ? best : sturdier(best, image, link, opts, readers, pause);
}

/**
 * The two finished looks.
 *   full    the code covers the complete logo, inside and around the mark. A logo that is already
 *           a solid shape is used as it is; anything else sits on a tile. Easiest to scan.
 *   inside  the code lives in the ink of the mark itself, with nothing outside it.
 */
export const STYLES = ['full', 'inside'];
// Rings, frames and shapes with a mostly pale face have too little solid colour to carry a code.
// Wide or awkward shapes have the colour but leave the code so small that a phone struggles.
export const needsTile = (image) => { const a = analyse(image); return a.kind !== 'badge' || a.holes > 0.3 || a.pale > 0.35 || a.room < 0.52; };

/** Solid shapes can go without a tile. An open mark has nowhere to put a full code. */
export const canGoBare = (image) => { const a = analyse(image); return a.kind === 'badge' && a.holes <= 0.3 && a.pale <= 0.35; };

/** The artwork a style starts from. tile: { colour, mark, share } to choose, false for none. */
export function dress(image, style, tile) {
  if (style === 'inside' || (tile === false && canGoBare(image))) return image;
  if (!tile && !needsTile(image)) return image;
  return onTile(image, { ...(tile?.colour ? pairWith(image, tile.colour) : suggestTile(image)), ...tile });
}
