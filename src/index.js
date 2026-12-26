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

/** plan + autoStrength. If fine dots fail a check, or need a heavy hand, step down to larger ones. */
export function autoPlan(image, link, opts, decode) {
  let best = null;
  for (let detail = opts.detail ?? 6; detail >= 4; detail--) {
    const p = plan(image, link, { ...opts, detail });
    if (best && p.qr.version >= best.plan.qr.version) break;
    const r = { plan: p, ...autoStrength(p, decode) };
    // Same score with a much lighter touch also wins: the logo reads better.
    if (!best || r.passed > best.passed || (r.passed === best.passed && r.strength < best.strength - 0.25)) best = r;
    if (best.passed === best.checks.length && best.strength <= 0.6) break;
  }
  return best;
}
