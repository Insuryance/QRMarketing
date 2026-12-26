import { plan, draw, raster, toSVG, normaliseLink } from './compose.js';
import { check, CHECKS, makeDecoder } from './verify.js';
export { plan, draw, raster, toSVG, normaliseLink, check, CHECKS, makeDecoder };

// Starts above zero on purpose: a print run needs headroom beyond the bare minimum.
export const STEPS = [0.3, 0.45, 0.6, 0.8, 1];

/** Lightest treatment that passes every scan check, else the one that passes most. */
export function autoStrength(p, decode) {
  let best = null;
  for (const s of STEPS) {
    const checks = check(raster(p, draw(p, s), 800), p.text, decode);
    const passed = checks.filter((c) => c.ok).length;
    if (!best || passed > best.passed) best = { strength: s, checks, passed };
    if (passed === checks.length) break;
  }
  return best;
}
