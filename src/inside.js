// Puts the code inside the ink of a logo: in the strokes of its letters or symbol.
//
// Every module that falls outside the ink must come out light, so nothing shows there.
// Spare capacity (see qr.js) is spent on exactly that. The three corner markers cannot be
// steered, so the search looks for a spot where they land on solid ink.
import { encode, layout, linkBits, MAX_VERSION } from './qr.js';

/** Ink coverage tables for an opaque-where-inked mask (Float 0..1). */
function table(ink, w, h) {
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += ink[y * w + x];
      sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row;
    }
  }
  const at = (x, y) => {
    x = Math.max(0, Math.min(w, x)); y = Math.max(0, Math.min(h, y));
    const x0 = Math.min(w - 1, Math.floor(x)), y0 = Math.min(h - 1, Math.floor(y)), fx = x - x0, fy = y - y0;
    const i = y0 * (w + 1) + x0;
    return (sat[i] * (1 - fx) + sat[i + 1] * fx) * (1 - fy) + (sat[i + w + 1] * (1 - fx) + sat[i + w + 2] * fx) * fy;
  };
  const exact = (x, y, s, t = s) => at(x + s, y + t) - at(x, y + t) - at(x + s, y) + at(x, y);
  // To the nearest pixel: good enough to throw out hopeless spots, and many times faster.
  const W = w + 1;
  exact.rough = (x, y, s) => {
    const x0 = (x + 0.5) | 0, y0 = ((y + 0.5) | 0) * W, x1 = Math.min(w, (x + s + 0.5) | 0), y1 = Math.min(h, (y + s + 0.5) | 0) * W;
    return sat[y1 + x1] - sat[y1 + x0] - sat[y0 + x1] + sat[y0 + x0];
  };
  return exact;
}

/**
 * Candidate spots over several orientations, best first.
 * masks: [{ deg, ink: Float32Array, w, h, ref }] where ref is one logo-wide length in mask pixels,
 * so sizes compare fairly across orientations. floor: smallest code, as a share of the mask. most: largest.
 */
export function searchSpots(masks, { text, head }, { from, to }, keep = 6, floor = 0, most = 1) {
  const markWeight = 1.4;
  
  let pool = [], bar = -Infinity;
  const add = (c) => {
    pool.push(c);
    if (pool.length > 1500) {
      pool = pool.sort((p, q) => q.value - p.value).slice(0, 500);
      bar = pool[pool.length - 1].value;
    }
  };
  const scorer = (mask, v) => {
    const box = mask.box, L = mask.ref, N = v * 4 + 17, lay = layout(v, 'L');
    const fixed = linkBits(text, v, head).length + 4;
    const spare = lay.data * 8 - fixed, dataModules = lay.total * 8;
    if (spare < 0) return null;
    // The link itself fills columns from the right edge, below the corner marker.
    const strip = Math.ceil(fixed / 1 / (2 * (N - 9))) * 2, soak = Math.floor((lay.ecc / 2) * 0.34) * 2.2;
    // Tilted codes are fine but look less tidy, so they must earn it.
    const lean = mask.deg % 90 ? 0.12 : 0;
    return (x, y, mod) => {
      const S = mod * N, f = mod * 7, area = f * f, least = area * 0.66, rough = box.rough;
      if (rough(x, y, f) < least || rough(x + S - f, y, f) < least || rough(x, y + S - f, f) < least) return null;
      const a = box(x, y, f) / area;
      if (a < 0.72) return null;
      const b = box(x + S - f, y, f) / area;
      if (b < 0.72) return null;
      const c = box(x, y + S - f, f) / area;
      if (c < 0.72) return null;
      const stray = 3 - a - b - c, empty = 1 - box(x, y, S) / (S * S);
      // Readers use the small fourth mark to correct for tilt, so it is worth having on ink.
      const mark = v === 1 ? 1 : box(x + (N - 9) * mod, y + (N - 9) * mod, 5 * mod) / (25 * mod * mod);
      const slack = (spare - empty * dataModules) / dataModules;
      // The dotted timing lines join the markers. Strict readers count cells along them, so a code
      // whose timing lines fall off the ink is one that many phones will never read.
      const run = (N - 14) * mod, line = run * mod;
      const timing = (2 - box(x + f, y + 6 * mod, run, mod) / line - box(x + 6 * mod, y + f, mod, run) / line) / 2;
      const value = Math.log(mod / L) - stray * 1.1 + mark * markWeight + Math.min(0, slack - 0.05) * 9 - lean - timing * 5
        - 0.03 * Math.max(0, 0.5 * strip * (N - 9) * (1 - box(x + S - strip * mod, y + 9 * mod, strip * mod, S - 9 * mod) / (strip * mod * (S - 9 * mod))) - soak);
      return { x, y, mod, version: v, deg: mask.deg, mask, value, stray, slack };
    };
  };
  for (const mask of masks) {
    mask.box ||= table(mask.ink, mask.w, mask.h);
    for (let v = from; v <= to; v++) {
      const score = scorer(mask, v), N = v * 4 + 17;
      if (!score) continue;
      const least = Math.max(mask.ref * 0.0035, (floor * Math.min(mask.w, mask.h)) / N);
      for (let mod = (most * Math.min(mask.w, mask.h)) / N; mod > least && Math.log(mod / mask.ref) + markWeight > bar; mod *= floor ? 0.97 : 0.93) {
        const S = mod * N, step = Math.max(1, mod * 0.8);
        for (let y = 0; y + S <= mask.h + 0.01; y += step)
          for (let x = 0; x + S <= mask.w + 0.01; x += step) {
            const c = score(x, y, mod);
            if (c && c.value > bar) add(c);
          }
      }
    }
  }
  pool.sort((p, q) => q.value - p.value);
  const out = [];
  for (let c of pool) {
    if (out.length >= keep) break;
    if (out.some((o) => o.version === c.version && o.deg === c.deg && Math.hypot(o.x - c.x, o.y - c.y) < c.mod * (floor ? 1.5 : 8) && o.mask === c.mask)) continue;
    // Settle into the best nearby position.
    const score = scorer(c.mask, c.version), N = c.version * 4 + 17;
    for (let r = c.mod * 0.5; r > c.mod * 0.05; r /= 1.7)
      for (const [dx, dy, dm] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [-1, -1, 1]]) {
        const mod = c.mod + (dm * r) / N, x = Math.max(0, c.x + dx * r), y = Math.max(0, c.y + dy * r);
        if (x + mod * N > c.mask.w || y + mod * N > c.mask.h) continue;
        const t = score(x, y, mod);
        if (t && t.value > c.value) c = t;
      }
    out.push(c);
  }
  return out;
}

/** Encode for one spot. `cover(x, y)` gives ink coverage of a module, 0..1, centre-weighted. */
export function fit({ text, head }, version, cover) {
  const N = version * 4 + 17;
  const want = new Uint8Array(N * N), weight = new Float64Array(N * N), inside = new Uint8Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x, c = cover(x, y);
      inside[i] = c >= 0.5 ? 1 : 0;
      want[i] = inside[i];
      // First keep the outside empty, then keep the edges of strokes solid, then the rest.
      weight[i] = inside[i] ? (c < 0.98 ? 1.5 : 0.2) : 60 + (1 - c) * 20;
    }
  const qr = encode(text, { version, level: 'L', want, weight, head });
  // Dark modules left outside the ink. Error correction absorbs a few so they need no dot.
  const groups = new Map();
  const stray = [];
  // Format and version bits are stored twice and readers need one good copy, so only the copy
  // with fewer dots outside is kept whole. One missing bit in it is within its own correction.
  const copies = [[], [], [], []];
  const copyOf = (x, y) => {
    if (x === 8 && y === N - 8) return -1; // fixed dark module, ignored by readers
    if (x === 8 || y === 8) return x <= 8 && y <= 8 ? 0 : 1;
    return y < 6 ? 2 : 3;
  };
  for (let i = 0; i < N * N; i++) {
    if (inside[i] || !qr.dark[i]) continue;
    if (qr.kind[i] === 0 && qr.codeword[i] >= 0) {
      const k = qr.codeword[i];
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(i);
    } else if (qr.kind[i] === 4) { const c = copyOf(i % N, Math.floor(i / N)); if (c >= 0) copies[c].push(i); }
  }
  for (const [a, b] of [[0, 1], [2, 3]]) stray.push(...(copies[a].length <= copies[b].length ? copies[a] : copies[b]).slice(1));
  // Fewest dots outside wins, so spend the budget on the worst codewords.
  const budget = Math.floor((qr.ecc / 2) * 0.34), used = {};
  for (const [k, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
    const block = k >> 12;
    if ((used[block] || 0) < budget) used[block] = (used[block] || 0) + 1;
    else stray.push(...list);
  }
  return { qr, inside, stray: new Set(stray), absorbed: Object.values(used).reduce((a, b) => a + b, 0) };
}

export const insideVersions = ({ text, head }, detail = 6, span = false) => {
  let from = 1;
  while (from <= MAX_VERSION && linkBits(text, from, head).length + 4 > layout(from, 'L').data * 8 * (from === 1 ? 0.92 : 0.7)) from++;
  if (from > MAX_VERSION) throw new Error('That link is too long to fit. Use a shorter link.');
  // Large grids need more alignment marks and smaller cells, so stay low unless one code spans it all.
  return { from, to: Math.min(MAX_VERSION, Math.max(from + 1, Math.min(6, detail) + (span ? 2 : 0))) };
};
