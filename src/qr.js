// QR encoder that can steer its own modules towards a target picture.
//
// A QR symbol only needs part of its data capacity for the link. Everything after
// the terminator is padding that readers ignore, so those bits are free. Because
// Reed-Solomon is linear over GF(2), each free bit flips a known set of modules,
// and Gaussian elimination lets us pin the modules that matter most to the logo.
// No error correction is spent doing this: the result is a fully valid codeword.

const ECC = {
  L: [7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28],
  M: [10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26],
  Q: [13,22,18,26,18,24,18,22,20,24,28,26,24,20,30,24,28,28,26,30],
  H: [17,28,22,16,22,28,26,26,24,28,24,28,22,24,24,30,28,28,26,28],
};
const BLOCKS = {
  L: [1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8],
  M: [1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16],
  Q: [1,1,2,2,4,4,6,6,8,8,8,10,12,16,12,17,16,18,21,20],
  H: [1,1,2,4,4,4,5,6,8,8,11,11,16,16,18,16,19,21,25,25],
};
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
export const MAX_VERSION = 20;

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}

export function layout(version, level) {
  const total = Math.floor(rawModules(version) / 8);
  const ecc = ECC[level][version - 1];
  const blocks = BLOCKS[level][version - 1];
  return { total, ecc, blocks, data: total - ecc * blocks };
}

function gmul(a, b) {
  let r = 0;
  for (let i = 7; i >= 0; i--) {
    r = (r << 1) ^ ((r >>> 7) * 0x11d);
    r ^= ((b >>> i) & 1) * a;
  }
  return r & 255;
}

function divisor(degree) {
  const p = new Uint8Array(degree);
  p[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      p[j] = gmul(p[j], root);
      if (j + 1 < degree) p[j] ^= p[j + 1];
    }
    root = gmul(root, 2);
  }
  return p;
}

function remainder(data, div) {
  const r = new Uint8Array(div.length);
  for (const b of data) {
    const f = b ^ r[0];
    r.copyWithin(0, 1);
    r[r.length - 1] = 0;
    if (f) for (let i = 0; i < r.length; i++) r[i] ^= gmul(div[i], f);
  }
  return r;
}

export function alignmentPositions(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  const out = [6];
  for (let p = v * 4 + 10; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

/** Function patterns. kind: 0 data, 1 finder/separator, 2 timing, 3 alignment, 4 format/version */
function skeleton(version) {
  const size = version * 4 + 17;
  const dark = new Uint8Array(size * size);
  const kind = new Uint8Array(size * size);
  const set = (x, y, d, k) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y * size + x] = d ? 1 : 0;
    kind[y * size + x] = k;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0, 2);
    set(i, 6, i % 2 === 0, 2);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4, 1);
      }
  const al = alignmentPositions(version);
  const last = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1, 3);
  }));
  const format = (level, mask) => {
    const d = (FORMAT_BITS[level] << 3) | mask;
    let r = d;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    const bits = ((d << 10) | r) ^ 0x5412;
    const b = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i), 4);
    set(8, 7, b(6), 4);
    set(8, 8, b(7), 4);
    set(7, 8, b(8), 4);
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i), 4);
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i), 4);
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i), 4);
    set(8, size - 8, 1, 4);
  };
  format('L', 0);
  if (version >= 7) {
    let r = version;
    for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
    const bits = (version << 12) | r;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, (bits >>> i) & 1, 4);
      set(b, a, (bits >>> i) & 1, 4);
    }
  }
  return { size, dark, kind, format };
}

/** Module index for every codeword bit, in transmission order. */
function zigzag(size, kind) {
  const out = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - vert : vert;
        if (kind[y * size + x] === 0) out.push(y * size + x);
      }
  }
  return out;
}

const countBits = (v) => (v <= 9 ? 8 : 16);

const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
/**
 * Host names ignore case, so https://acme.com/x can travel as HTTPS://ACME.COM/x. The capital
 * part packs into 5.5 bits a character instead of 8, leaving more of the code free.
 */
export function compact(link) {
  const m = /^(https?:\/\/[a-z0-9.:-]+)(.*)$/i.exec(link);
  return m ? { text: m[1].toUpperCase() + m[2], head: m[1].length } : { text: link, head: 0 };
}

/** Bits that spell the link. The first `head` characters use the compact capital alphabet. */
export function linkBits(text, version, head = 0) {
  const out = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) out.push((val >>> i) & 1); };
  if (head) {
    push(2, 4);
    push(head, version <= 9 ? 9 : 11);
    for (let i = 0; i < head; i += 2) {
      const a = ALNUM.indexOf(text[i]);
      if (i + 1 < head) push(a * 45 + ALNUM.indexOf(text[i + 1]), 11); else push(a, 6);
    }
  }
  const bytes = new TextEncoder().encode(text.slice(head));
  if (bytes.length || !head) {
    push(4, 4);
    push(bytes.length, countBits(version));
    for (const b of bytes) push(b, 8);
  }
  return out;
}

export function minVersion(text, level, from = 1) {
  const need = new TextEncoder().encode(text).length * 8;
  for (let v = from; v <= MAX_VERSION; v++)
    if (need + 4 + countBits(v) + 4 <= layout(v, level).data * 8) return v;
  throw new Error('That link is too long to fit. Use a shorter link.');
}

/**
 * @param text    link to encode
 * @param opts    { version, level, want, weight }
 *   want[i]   1 = logo is dark at module i, 0 = light
 *   weight[i] how much module i matters to the logo
 * Omit `want` for a standard QR code.
 */
export function encode(text, { version, level = 'M', want = null, weight = null, mask: forced = null, head = 0 }) {
  const L = layout(version, level);
  const capacity = L.data * 8;
  const fixed = linkBits(text, version, head);
  if (fixed.length > capacity) throw new Error('Link does not fit this version.');
  for (let i = 0; i < 4 && fixed.length < capacity; i++) fixed.push(0);
  while (fixed.length % 8) fixed.push(0);

  const data = new Uint8Array(L.data);
  fixed.forEach((b, i) => { data[i >> 3] |= b << (7 - (i & 7)); });
  for (let i = fixed.length / 8, pad = 0xec; i < L.data; i++, pad ^= 0xec ^ 0x11) data[i] = pad;

  // Split into blocks and record where each codeword lands after interleaving.
  const div = divisor(L.ecc);
  const shortLen = Math.floor(L.total / L.blocks);
  const numShort = L.blocks - (L.total % L.blocks);
  const blocks = [];
  for (let b = 0, off = 0; b < L.blocks; b++) {
    const k = shortLen - L.ecc + (b < numShort ? 0 : 1);
    const d = data.slice(off, off + k);
    blocks.push({ k, off, cw: Uint8Array.from([...d, ...remainder(d, div)]), pos: [] });
    off += k;
  }
  let at = 0;
  const maxK = shortLen - L.ecc + (numShort < L.blocks ? 1 : 0);
  for (let i = 0; i < maxK; i++) for (const b of blocks) if (i < b.k) b.pos[i] = at++;
  for (let i = 0; i < L.ecc; i++) for (const b of blocks) b.pos[b.k + i] = at++;

  const sk = skeleton(version);
  const { size, kind } = sk;
  const path = zigzag(size, kind);

  const blank = sk.dark.slice();
  const build = (mask) => {
    const out = blank.slice();
    const flip = (m) => (MASKS[mask](m % size, Math.floor(m / size)) ? 1 : 0);
    // remainder bits (no codeword behind them) are zero before masking
    for (let i = L.total * 8; i < path.length; i++) out[path[i]] = flip(path[i]);
    let score = 0;
    let steered = 0;
    for (const blk of blocks) {
      const n = blk.cw.length * 8;
      const bits = new Uint8Array(n);
      for (let i = 0; i < n; i++) bits[i] = (blk.cw[i >> 3] >> (7 - (i & 7))) & 1;
      const modOf = (i) => path[blk.pos[i >> 3] * 8 + (i & 7)];
      if (want) {
        const words = (n + 31) >> 5;
        const rows = [];
        for (let i = Math.max(0, fixed.length - blk.off * 8); i < blk.k * 8; i++) {
          rows.push(basisRow(blk.k, i, div, words));
        }
        const order = Array.from({ length: n }, (_, i) => i)
          .sort((a, b) => weight[modOf(b)] - weight[modOf(a)]);
        let free = rows.length;
        for (const p of order) {
          if (!free) break;
          const w = p >> 5, m = 1 << (p & 31);
          let r = 0;
          while (r < free && !(rows[r][w] & m)) r++;
          if (r === free) continue;
          const pivot = rows[r];
          rows[r] = rows[--free];
          for (let q = 0; q < free; q++)
            if (rows[q][w] & m) for (let z = 0; z < words; z++) rows[q][z] ^= pivot[z];
          const mod = modOf(p);
          if ((bits[p] ^ flip(mod)) !== want[mod])
            for (let z = 0; z < n; z++) if (pivot[z >> 5] & (1 << (z & 31))) bits[z] ^= 1;
          steered++;
        }
      }
      for (let i = 0; i < n; i++) {
        const mod = modOf(i);
        out[mod] = bits[i] ^ flip(mod);
        if (want && out[mod] === want[mod]) score += weight[mod];
      }
    }
    if (want) {
      sk.dark.set(out);
      sk.format(level, mask);
      for (let i = 0; i < out.length; i++) if (kind[i] === 4 && sk.dark[i] === want[i]) score += weight[i];
    }
    return { dark: out, mask, score: want ? score : -penalty(out, size), steered };
  };

  let best = null;
  for (let m = 0; m < 8; m++) {
    if (forced !== null && m !== forced) continue;
    const r = build(m);
    if (!best || r.score > best.score) best = r;
  }
  // Format bits depend on the chosen mask.
  sk.dark.set(best.dark);
  sk.format(level, best.mask);
  // Which codeword each data module belongs to: block * 4096 + index (-1 = none).
  const codeword = new Int32Array(size * size).fill(-1);
  blocks.forEach((b, bi) => b.pos.forEach((pos, ci) => {
    for (let t = 0; t < 8; t++) codeword[path[pos * 8 + t]] = bi * 4096 + ci;
  }));
  return { codeword, ecc: L.ecc, size, version, level, mask: best.mask, dark: sk.dark, kind, steered: best.steered };
}

const rowCache = new Map();
function basisRow(k, i, div, words) {
  const key = `${k}:${div.length}:${i}`;
  let row = rowCache.get(key);
  if (!row) {
    const unit = new Uint8Array(k);
    unit[i >> 3] = 1 << (7 - (i & 7));
    const ec = remainder(unit, div);
    row = new Int32Array(words);
    row[i >> 5] |= 1 << (i & 31);
    ec.forEach((b, j) => {
      for (let t = 0; t < 8; t++)
        if ((b >> (7 - t)) & 1) { const p = (k + j) * 8 + t; row[p >> 5] |= 1 << (p & 31); }
    });
    rowCache.set(key, row);
  }
  return row.slice();
}

// Simple mask score for the plain (non-logo) mode: penalise 2x2 blocks and imbalance.
function penalty(d, size) {
  let p = 0, darkCount = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = d[y * size + x];
      darkCount += v;
      if (x + 1 < size && y + 1 < size && v === d[y * size + x + 1] &&
          v === d[(y + 1) * size + x] && v === d[(y + 1) * size + x + 1]) p += 3;
    }
  return p + Math.abs(darkCount / (size * size) - 0.5) * 200;
}
