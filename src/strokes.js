// Lettering and open symbols: put the code inside the ink.
//
//   auto   the surest to scan: one code across the entire logo when its shape allows (it may be
//          stretched a little, which scanners read as well as a square), else one code in the
//          part that reads best. Several codes in one picture distract each other.
//   whole  as auto, but when no single code fits, one in every part that can hold it.
//   part   one code in the part you choose: a letter, a tile, one side of a symbol.
//
// Geometry: a grid is a matrix [a b c d e f] that takes module coordinates to logo pixels.
import { compact } from './qr.js';
import { searchSpots, fit, insideVersions } from './inside.js';
import { gray, toGray, resample, bounds } from './logo.js';

export const INK = 205; // lighter than this is paper, not ink
const WHITE = [255, 255, 255];
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const map = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const invert = ([a, b, c, d, e, f]) => {
  const k = a * d - b * c;
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k];
};

/** Everything about the artwork that does not depend on the link. */
const cache = new WeakMap();
function study(src) {
  if (cache.has(src)) return cache.get(src);
  const b = bounds(src), art = { width: b.w, height: b.h, data: new Uint8ClampedArray(b.w * b.h * 4) };
  for (let y = 0; y < b.h; y++)
    art.data.set(src.data.subarray(((y + b.y) * src.width + b.x) * 4, ((y + b.y) * src.width + b.x + b.w) * 4), y * b.w * 4);
  const ink = new Float32Array(b.w * b.h), d = art.data;
  for (let i = 0; i < ink.length; i++) ink[i] = gray(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < INK ? d[i * 4 + 3] / 255 : 0;
  // On a solid shape the main colour is the ink. Artwork in another tone is left untouched.
  const filled = ink.reduce((a, v) => a + v, 0) / ink.length > 0.6;
  if (filled) {
    const tones = new Float64Array(32), tone = (i) => gray(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    for (let i = 0; i < ink.length; i++) if (ink[i] > 0.9) tones[tone(i) >> 3]++;
    const main = tones.indexOf(Math.max(...tones)) * 8 + 4;
    for (let i = 0; i < ink.length; i++) if (ink[i] && Math.abs(tone(i) - main) > 32) ink[i] = 0;
  }
  const out = { art, ink, filled, w: b.w, h: b.h, spots: new Map(), views: new Map(), small: new Map() };
  out.sections = findSections(out);
  cache.set(src, out);
  return out;
}

const sample = (ink, w, h, x, y) => {
  x -= 0.5; y -= 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) {
    const X = Math.round(x), Y = Math.round(y);
    return X < 0 || Y < 0 || X >= w || Y >= h ? 0 : ink[Y * w + X];
  }
  const fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (ink[i] * (1 - fx) + ink[i + 1] * fx) * (1 - fy) + (ink[i + w] * (1 - fx) + ink[i + w + 1] * fx) * fy;
};

/** Separate pieces of ink, such as letters or tiles, in reading order. */
function findSections({ ink, w, h }) {
  const k = Math.max(1, Math.max(w, h) / 420), W = Math.ceil(w / k), H = Math.ceil(h / k);
  const on = new Uint8Array(W * H), id = new Int16Array(W * H).fill(-1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) on[y * W + x] = sample(ink, w, h, (x + 0.5) * k, (y + 0.5) * k) > 0.5 ? 1 : 0;
  let parts = [];
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || id[s] >= 0) continue;
    const n = parts.length, p = { ids: [n], area: 0, x0: W, y0: H, x1: 0, y1: 0 }, stack = [s];
    id[s] = n;
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i / W) | 0;
      p.area++; p.x0 = Math.min(p.x0, x); p.x1 = Math.max(p.x1, x + 1); p.y0 = Math.min(p.y0, y); p.y1 = Math.max(p.y1, y + 1);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy, j = Y * W + X;
        if (X >= 0 && Y >= 0 && X < W && Y < H && on[j] && id[j] < 0) { id[j] = n; stack.push(j); }
      }
    }
    parts.push(p);
  }
  // The dot of an i belongs to the i.
  parts.sort((a, b) => b.area - a.area);
  const main = [];
  for (const p of parts) {
    const host = main.find((q) => p.area < q.area * 0.3 && Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > (p.x1 - p.x0) * 0.6);
    if (host) { host.ids.push(...p.ids); for (const e of ['x0', 'y0']) host[e] = Math.min(host[e], p[e]); for (const e of ['x1', 'y1']) host[e] = Math.max(host[e], p[e]); }
    else main.push(p);
  }
  const total = main.reduce((n, p) => n + p.area, 0);
  parts = main.filter((p) => p.area > total * 0.03);
  const px = (p) => ({ x: p.x0 * k, y: p.y0 * k, w: (p.x1 - p.x0) * k, h: (p.y1 - p.y0) * k });
  if (parts.length < 2) {
    // One connected piece: offer its two sides.
    const wide = w >= h;
    return [0, 1].map((i) => ({ side: true, box: wide ? { x: (i * w) / 2, y: 0, w: w / 2, h } : { x: 0, y: (i * h) / 2, w, h: h / 2 } }));
  }
  const tall = Math.max(...parts.map((p) => p.y1 - p.y0));
  parts.sort((a, b) => (Math.abs((a.y0 + a.y1) - (b.y0 + b.y1)) > tall * 1.4 ? a.y0 - b.y0 : a.x0 - b.x0));
  return parts.slice(0, 14).map((p) => {
    const own = new Set(p.ids), only = new Float32Array(w * h), b = px(p);
    const y1 = Math.min(h, Math.ceil(b.y + b.h + k)), x1 = Math.min(w, Math.ceil(b.x + b.w + k));
    for (let y = Math.max(0, Math.floor(b.y - k)); y < y1; y++)
      for (let x = Math.max(0, Math.floor(b.x - k)); x < x1; x++) {
        const X = Math.min(W - 1, (x / k) | 0), Y = Math.min(H - 1, (y / k) | 0);
        let near = false;
        for (let j = -1; j <= 1 && !near; j++) for (let i = -1; i <= 1; i++) {
          const q = (Y + j) * W + X + i;
          if (X + i >= 0 && X + i < W && Y + j >= 0 && Y + j < H && own.has(id[q])) { near = true; break; }
        }
        if (near) only[y * w + x] = ink[y * w + x];
      }
    return { box: b, ink: only };
  });
}

/** Half-size copies of the ink, so a small view does not have to read every pixel. */
function shrunk(S, ink, step) {
  let level = 0;
  while (2 ** (level + 1) <= step) level++;
  if (!S.small.has(ink)) S.small.set(ink, [{ ink, w: S.w, h: S.h }]);
  const all = S.small.get(ink);
  while (all.length <= level) {
    const p = all[all.length - 1], w = p.w >> 1, h = p.h >> 1, out = new Float32Array(w * h);
    if (w < 8 || h < 8) break;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 2 * y * p.w + 2 * x;
      out[y * w + x] = (p.ink[i] + p.ink[i + 1] + p.ink[i + p.w] + p.ink[i + p.w + 1]) / 4;
    }
    all.push({ ink: out, w, h });
  }
  return all[Math.min(level, all.length - 1)];
}

/** The ink seen along a code's own axes: turned, and stretched by `sx` across the logo. */
function view(S, ink, box, deg, sx, size) {
  const t = (deg * Math.PI) / 180, c = Math.round(Math.cos(t) * 1e9) / 1e9, s = Math.round(Math.sin(t) * 1e9) / 1e9;
  const wide = Math.sqrt(sx), m = [c * wide, s / wide, -s * wide, c / wide, 0, 0], back = invert(m);
  const pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => map(back, x, y));
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
  const bw = Math.max(...pts.map((p) => p[0])) - x0, bh = Math.max(...pts.map((p) => p[1])) - y0;
  const k = size / Math.max(bw, bh), w = Math.round(bw * k), h = Math.round(bh * k);
  const grid = mul(m, [1 / k, 0, 0, 1 / k, x0, y0]);
  const from = shrunk(S, ink, 1 / k), zx = from.w / S.w, zy = from.h / S.h;
  const out = new Float32Array(w * h), n = Math.max(1, Math.min(4, Math.round(zx / k)));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const [u, v] = map(grid, x + (i + 0.5) / n, y + (j + 0.5) / n);
        a += sample(from.ink, from.w, from.h, u * zx, v * zy);
      }
      out[y * w + x] = a / (n * n);
    }
  return { deg, grid, ink: out, w, h, sx, ref: Math.max(box.w, box.h) * k };
}

/** Encode a code at a spot and note how the logo sits under every module. */
function settle(S, ink, c, link) {
  const N = c.version * 4 + 17, grid = mul(c.mask.grid, [c.mod, 0, 0, c.mod, c.x, c.y]), K = 8;
  const code = fit(link, c.version, (x, y) => {
    let core = 0, all = 0;
    for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
      const [u, v] = map(grid, x + (i + 0.5) / K, y + (j + 0.5) / K), a = sample(ink, S.w, S.h, u, v);
      all += a;
      if (i > 1 && i < 6 && j > 1 && j < 6) core += a;
    }
    core /= 16; all /= K * K;
    return core >= 0.5 ? 0.5 + all / 2 : core * 0.98;
  });
  const out = { N, grid, code, version: c.version, deg: c.deg, marked: true };
  if (c.version > 1) for (let y = N - 9; y < N - 4; y++) for (let x = N - 9; x < N - 4; x++) if (!code.inside[y * N + x]) out.marked = false;
  // Cells of the timing lines that would have to be left out because there is no ink for them.
  out.gaps = 0;
  for (let i = 8; i < N - 8; i++) for (const q of [6 * N + i, i * N + 6]) if (code.qr.dark[q] && !code.inside[q]) out.gaps++;
  out.mod = Math.min(Math.hypot(grid[0], grid[1]), Math.hypot(grid[2], grid[3]));
  let tone = 0, n = 0, spread = 0;
  for (let y = 0; y < N; y += 2) for (let x = 0; x < N; x += 2) if (code.inside[y * N + x]) { const g = gray(...colour(S, out, x, y, 1)); tone += g; spread += g * g; n++; }
  out.tone = tone / (n || 1);
  // A code laid over light and dark ink at once has no single threshold that suits it.
  out.mixed = Math.sqrt(Math.max(0, spread / (n || 1) - out.tone ** 2));
  // Big cells matter most to strict readers, so size counts for the most.
  out.rank = Math.log(out.mod / Math.max(S.w, S.h)) * 2.4 - code.stray.size * 0.05 - c.stray * 2.5 - (out.marked ? 0 : 1) - out.gaps * 0.8 - Math.max(0, out.mixed - 12) / 16 - Math.max(0, out.tone - 70) / 90 - (c.deg % 90 ? 0.1 : 0) - (c.deg ? 0.12 : 0)
    // Upright and close to square reads best.
    - Math.abs(Math.log(Math.hypot(grid[0], grid[1]) / Math.hypot(grid[2], grid[3]))) * 0.9;
  return out;
}

/** Average ink colour over s x s modules. */
function colour(S, g, x, y, s) {
  let r = 0, gr = 0, b = 0, n = 0;
  const d = S.art.data;
  for (let j = 0; j < s * 3; j++) for (let i = 0; i < s * 3; i++) {
    const [u, v] = map(g.grid, x + (i + 0.5) / 3, y + (j + 0.5) / 3), X = u | 0, Y = v | 0;
    if (u < 0 || v < 0 || X >= S.w || Y >= S.h) continue;
    const q = Y * S.w + X;
    if (S.ink[q] < 0.5) continue;
    r += d[q * 4]; gr += d[q * 4 + 1]; b += d[q * 4 + 2]; n++;
  }
  return n ? [r / n, gr / n, b / n] : [0, 0, 0];
}

const QUARTERS = [0, 90, 180, 270], DIAGONALS = [45, 135, 225, 315];

/** Good spots for one code: anywhere in `ink`, or across the whole of `box`. */
function spotsFor(S, ink, box, link, detail, { span = false, side = null } = {}) {
  // A quarter turn swaps the axes, so stretch is given along the logo's width either way.
  const seen = `${span}|${box.x},${box.y},${box.w},${box.h}`;
  if (!S.views.has(ink)) S.views.set(ink, new Map());
  const known = S.views.get(ink).get(seen), views = known || [];
  if (!known) for (const sx of span ? [1, 1.2, 1.35, 1.5, 1 / 1.2, 1 / 1.35] : [1, 1.25, 1.5, 0.8, 0.67]) for (const deg of QUARTERS) views.push(view(S, ink, box, deg, sx, 300));
  if (!known) for (const deg of DIAGONALS) views.push(view(S, ink, box, deg, 1, 300));
  S.views.get(ink).set(seen, views);
  const range = insideVersions(link, detail, span);
  let found = side && S.wide?.key === seen + link.text ? S.wide.found
    : searchSpots(views, link, range, span ? 400 : side ? 160 : 16, span ? 0.8 : 0, S.filled ? 0.5 : 1);
  if (side) S.wide = { key: seen + link.text, found }; // the same for every part
  const middle = (c) => map(mul(c.mask.grid, [c.mod, 0, 0, c.mod, c.x, c.y]), (c.version * 4 + 17) / 2, (c.version * 4 + 17) / 2);
  if (side) found = found.filter((c) => { const [x, y] = middle(c); return x >= side.x && x <= side.x + side.w && y >= side.y && y <= side.y + side.h; });
  if (span) found = found.filter((c) => {
    const n = c.version * 4 + 17, g = mul(c.mask.grid, [c.mod, 0, 0, c.mod, c.x, c.y]);
    const p = [[0, 0], [n, 0], [0, n], [n, n]].map(([x, y]) => map(g, x, y));
    const cover = (i, len) => (Math.max(...p.map((q) => q[i])) - Math.min(...p.map((q) => q[i]))) / len;
    return cover(0, box.w) > 0.72 && cover(1, box.h) > 0.72;
  });
  return found.slice(0, span ? 40 : 24).map((c) => settle(S, S.ink, c, link)).sort((a, b) => b.rank - a.rank);
}

/**
 * All the layouts worth trying, best guess first. Each layout is a list of codes.
 * Returns { study, sections, layouts, spread } or null when nothing fits.
 */
export function layouts(src, text, { detail = 6, spread = 'auto', section = 0 } = {}) {
  const S = study(src), key = JSON.stringify([text, detail, spread, spread === 'part' ? section : 0]);
  if (S.spots.has(key)) return S.spots.get(key);
  const all = { x: 0, y: 0, w: S.w, h: S.h };
  const inPart = (i, link) => {
    const p = S.sections[i];
    if (p.side) return spotsFor(S, S.ink, all, link, detail, { side: p.box });
    // Prefer the part's own ink, but a code may lean into a neighbour if that makes it bigger.
    const own = spotsFor(S, p.ink, p.box, link, detail), near = spotsFor(S, S.ink, all, link, detail, { side: p.box }).filter((c) => belongs(S, p, c));
    return [...own, ...near.filter((c) => !own.length || c.mod > own[0].mod * 1.08)].sort((a, b) => b.rank - a.rank);
  };
  let list = [];
  if (spread === 'part') {
    list = inPart(Math.min(section, S.sections.length - 1), compact(text)).slice(0, 12).map((c) => [c]);
  } else {
    // One code across the entire logo suits open marks. On a solid shape it would run over the artwork.
    for (const link of S.filled ? [] : [{ text, head: 0 }, compact(text)]) {
      const fits = spotsFor(S, S.ink, all, link, detail, { span: true }).filter((c) => c.marked && !c.gaps && c.code.stray.size <= 8), per = {};
      // Which corner goes without a marker changes how well it reads, so try every orientation.
      list = fits.filter((c) => (per[c.deg] = (per[c.deg] || 0) + 1) <= 3).slice(0, 12).map((c) => [c]);
      if (list.length) break;
    }
    const link = compact(text), per = list.length ? [] : S.sections.map((_, i) => inPart(i, link).slice(0, 8));
    if (!list.length) {
      if (spread === 'auto') {
        const pool = per.flatMap((l) => l.slice(0, 3)).filter((c) => c.code.stray.size <= 4 && c.gaps < 2).sort((a, b) => b.rank - a.rank);
        list = pool.slice(0, 9).map((c) => [c]);
      }
    }
    if (!list.length) {
      const best = Math.max(...per.map((l) => l[0]?.mod || 0));
      const chosen = [];
      for (const l of per) {
        // Skip parts where a code would be far too small to help.
        const c = l.find((q) => q.mod > best * 0.45 && q.code.stray.size <= 4 && !chosen.some((o) => overlap(o, q)));
        if (c) chosen.push(c);
      }
      chosen.sort((a, b) => b.rank - a.rank);
      if (chosen.length) list = [chosen];
    }
  }
  const out = list.length ? { study: S, sections: S.sections, layouts: list, spread } : null;
  S.spots.set(key, out);
  return out;
}

/** Does most of the ink under this code come from that part? */
function belongs(S, part, g) {
  let own = 0, any = 0;
  for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) {
    const [u, v] = map(g.grid, ((i + 0.5) / 12) * g.N, ((j + 0.5) / 12) * g.N);
    own += sample(part.ink, S.w, S.h, u, v); any += sample(S.ink, S.w, S.h, u, v);
  }
  return own > any * 0.6;
}

function overlap(a, b) {
  const back = invert(a.grid);
  for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) {
    const [u, v] = map(b.grid, (i / 8) * b.N, (j / 8) * b.N), [x, y] = map(back, u, v);
    if (x > -0.8 && y > -0.8 && x < a.N + 0.8 && y < a.N + 0.8) return true;
  }
  return false;
}

/** Drawing list. Every item carries the grid it is measured in. */
export function drawStrokes(p, strength) {
  const S = p.study, items = [];
  for (const g of p.codes) {
    const { N, code, grid } = g, qr = code.qr;
    const put = (t) => items.push({ ...t, grid });
    const box = (x, y, s, r, fill, free = false) => put({ t: 'box', x, y, s, r, fill, free });
    const inkOf = (x, y, s) => { const c = colour(S, g, x, y, s); return gray(...c) > 118 ? toGray(c, 112) : c; };
    const filled = (x, y) => {
      let n = 0;
      for (let v = 0; v < 6; v++) for (let u = 0; u < 6; u++) {
        const [e, f] = map(grid, x + (u + 0.5) / 6, y + (v + 0.5) / 6);
        n += sample(S.ink, S.w, S.h, e, f);
      }
      return n / 36;
    };
    // A camera reads one brightness per cell, so a cell cut in two by the logo's edge is a coin
    // toss. Shallow cuts are harmless and keep the logo's edge smooth; deeper ones are squared off.
    // A clear border, one cell wide, all the way round.
    for (let y = -1; y <= N; y++) for (let x = -1; x <= N; x++) if (x < 0 || y < 0 || x === N || y === N) box(x - 0.02, y - 0.02, 1.04, 0, WHITE);
    const slack = 0.4, cell = 1.03, inset = (1 - cell) / 2;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (qr.kind[i] === 1) continue;
        const has = filled(x, y);
        if (!qr.dark[i] || !(code.inside[i] || code.stray.has(i))) {
          if (has > slack || code.inside[i]) box(x + inset, y + inset, cell, 0.02, WHITE);
          continue;
        }
        const c = code.inside[i] ? colour(S, g, x, y, 1) : colour(S, g, x - 2, y - 2, 5), tone = gray(...c);
        // Pale ink is deepened, and never left much lighter than the rest of the code.
        const most = Math.min(125, g.tone + 45), pale = tone > most;
        if (pale || has < 1 - slack) box(x + inset, y + inset, cell, 0.02, pale ? toGray(c, Math.min(118 - 30 * strength, most)) : c, true);
      }
    // Strict readers look for square markers, so their corners are barely rounded.
    for (const [fx, fy] of [[0, 0], [N - 7, 0], [0, N - 7]]) {
      const k = inkOf(fx, fy, 7);
      box(fx - 1, fy - 1, 9, 0.12, WHITE); box(fx, fy, 7, 0.1, k, true); box(fx + 1, fy + 1, 5, 0.08, WHITE, true); box(fx + 2, fy + 2, 3, 0.06, k, true);
    }
  }
  // Weave the same cells through the rest of the ink, on the same grid, so the logo reads as one
  // piece of QR. A rim of solid ink keeps its outline crisp, and thin strokes stay solid.
  const one = p.codes.length === 1 && p.codes[0], mod = p.codes[0].mod, rim = 0.4;
  const grid = one ? one.grid : [mod, 0, 0, mod, (S.w % mod) / 2, (S.h % mod) / 2], back = invert(grid);
  const c = [[0, 0], [S.w, 0], [0, S.h], [S.w, S.h]].map(([x, y]) => map(back, x, y));
  const lo = (i) => Math.floor(Math.min(...c.map((q) => q[i]))), hi = (i) => Math.ceil(Math.max(...c.map((q) => q[i])));
  const away = p.codes.map((g) => ({ m: invert(g.grid), N: g.N }));
  const steps = [0, 0.5, 1].flatMap((i) => [0, 0.5, 1].map((j) => [i + (i - 0.5) * 2 * rim, j + (j - 0.5) * 2 * rim]));
  for (let y = lo(1); y < hi(1); y++)
    for (let x = lo(0); x < hi(0); x++) {
      if (hash(x + 91, y - 37) >= 0.5) continue;
      const [u, v] = map(grid, x + 0.5, y + 0.5);
      if (away.some(({ m, N }) => { const [q, w] = map(m, u, v); return q > -1.6 && w > -1.6 && q < N + 1.6 && w < N + 1.6; })) continue;
      if (steps.every(([i, j]) => sample(S.ink, S.w, S.h, ...map(grid, x + i, y + j)) >= 0.95))
        items.push({ t: 'box', x: x - 0.015, y: y - 0.015, s: 1.03, r: 0.02, fill: WHITE, grid });
    }
  return items;
}

/** Draw items onto the artwork at scale k. */
export function rasterStrokes(p, items, k) {
  const { art } = p.study, w = Math.round(art.width * k), h = Math.round(art.height * k);
  const base = resample(art, 0, 0, art.width, art.height, w, h), known = new Map();
  for (const it of items) {
    let g = known.get(it.grid);
    if (!g) {
      const m = it.grid.map((v) => v * k);
      known.set(it.grid, g = { m, back: invert(m), px: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) });
    }
    const R = it.t === 'dot' ? it.r : it.s / 2, cx = it.t === 'dot' ? it.x : it.x + R, cy = it.t === 'dot' ? it.y : it.y + R;
    const [ox, oy] = map(g.m, cx, cy);
    const ex = (Math.abs(g.m[0]) + Math.abs(g.m[2])) * R + 1, ey = (Math.abs(g.m[1]) + Math.abs(g.m[3])) * R + 1;
    for (let y = Math.max(0, Math.floor(oy - ey)); y < Math.min(h, oy + ey); y++)
      for (let x = Math.max(0, Math.floor(ox - ex)); x < Math.min(w, ox + ex); x++) {
        const u = x + 0.5, v = y + 0.5, b = g.back;
        const dx = Math.abs(b[0] * u + b[2] * v + b[4] - cx), dy = Math.abs(b[1] * u + b[3] * v + b[5] - cy);
        let far;
        if (it.t === 'dot') far = Math.hypot(dx, dy) - R;
        else { const qx = dx - R + it.r, qy = dy - R + it.r; far = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - it.r; }
        const a = Math.min(1, 0.5 - far * g.px), q = (y * w + x) * 4;
        if (a <= 0) continue;
        if (it.free) { for (let c = 0; c < 3; c++) base[q + c] = it.fill[c] * a + base[q + c] * (1 - a); base[q + 3] = a + base[q + 3] * (1 - a); }
        else { const A = a * base[q + 3]; for (let c = 0; c < 3; c++) base[q + c] = it.fill[c] * A + base[q + c] * (1 - a); }
      }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const a = base[i * 4 + 3];
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = base[i * 4 + c] / a;
    out[i * 4 + 3] = a * 255;
  }
  return { width: w, height: h, data: out };
}

export const inkColour = (S, g) => { const c = colour(S, g, 0, 0, 7); return gray(...c) > 118 ? toGray(c, 112) : c; };
