// SHA-256, SHA-384 and SHA-512 (FIPS 180-4), which PDF passwords need. Written here because crypto.subtle is missing
// in windows a browser does not count as secure, and a plugin window cannot be sure that it is one.

type Words = Int32Array | Uint32Array;

const PRIMES: number[] = [];
for (let n = 2; PRIMES.length < 80; n++) if (PRIMES.every((p) => n % p !== 0)) PRIMES.push(n);

/** The first 64 bits after the point of the square (n = 2) or cube (n = 3) root of p, as two 32-bit halves. */
function rootBits(p: number, n: 2 | 3): [number, number] {
  const big = BigInt;
  const target = big(p) << big(64 * n);
  let low = big(0);
  let high = big(1) << big(70);
  while (high - low > big(1)) {
    const mid = (low + high) >> big(1);
    if (mid ** big(n) <= target) low = mid;
    else high = mid;
  }
  return [Number((low >> big(32)) & big(0xffffffff)), Number(low & big(0xffffffff))];
}

const CUBES = PRIMES.map((p) => rootBits(p, 3));
const SQUARES = PRIMES.slice(0, 16).map((p) => rootBits(p, 2));

// SHA-256 uses the upper halves of the same constants.
const K256 = Int32Array.from(CUBES.slice(0, 64), (c) => c[0]);
const START256 = SQUARES.slice(0, 8).map((s) => s[0]);
const K512 = Int32Array.from(CUBES.reduce<number[]>((all, c) => all.concat(c), []));
const START512 = SQUARES.slice(0, 8).reduce<number[]>((all, s) => all.concat(s), []);
const START384 = SQUARES.slice(8, 16).reduce<number[]>((all, s) => all.concat(s), []);

/** The message with its 1 bit, zeros and length in bits, filled up to whole blocks. */
function padded(data: Uint8Array, block: 64 | 128): DataView {
  const total = Math.ceil((data.length + 1 + block / 8) / block) * block;
  const out = new Uint8Array(total);
  out.set(data);
  out[data.length] = 0x80;
  const view = new DataView(out.buffer);
  view.setUint32(total - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(total - 4, (data.length << 3) >>> 0);
  return view;
}

function bytesOf(words: Words, length: number): Uint8Array {
  const out = new Uint8Array(words.length * 4);
  const view = new DataView(out.buffer);
  words.forEach((w, i) => view.setInt32(i * 4, w));
  return out.slice(0, length);
}

export function sha256(data: Uint8Array): Uint8Array {
  const view = padded(data, 64);
  const h = Int32Array.from(START256);
  const w = new Int32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < view.byteLength; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, k] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, k].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  return bytesOf(h, 32);
}

/** SHA-512 on 32-bit halves: BigInt would be far too slow for the hundreds of rounds one PDF password takes. */
function sha512With(start: ReadonlyArray<number>, data: Uint8Array, length: number): Uint8Array {
  const view = padded(data, 128);
  const h = Int32Array.from(start);
  const w = new Int32Array(160);
  // Eight 64-bit working values, a to h, as high and low halves.
  const v = new Int32Array(16);
  for (let at = 0; at < view.byteLength; at += 128) {
    for (let i = 0; i < 32; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 32; i < 160; i += 2) {
      const ah = w[i - 30];
      const al = w[i - 29];
      const bh = w[i - 4];
      const bl = w[i - 3];
      const s0h = ((ah >>> 1) | (al << 31)) ^ ((ah >>> 8) | (al << 24)) ^ (ah >>> 7);
      const s0l = ((al >>> 1) | (ah << 31)) ^ ((al >>> 8) | (ah << 24)) ^ ((al >>> 7) | (ah << 25));
      const s1h = ((bh >>> 19) | (bl << 13)) ^ ((bl >>> 29) | (bh << 3)) ^ (bh >>> 6);
      const s1l = ((bl >>> 19) | (bh << 13)) ^ ((bh >>> 29) | (bl << 3)) ^ ((bl >>> 6) | (bh << 26));
      const low = (w[i - 31] >>> 0) + (s0l >>> 0) + (w[i - 13] >>> 0) + (s1l >>> 0);
      w[i + 1] = low | 0;
      w[i] = (w[i - 32] + s0h + w[i - 14] + s1h + Math.floor(low / 0x100000000)) | 0;
    }
    v.set(h);
    for (let i = 0; i < 160; i += 2) {
      const eh = v[8];
      const el = v[9];
      const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & v[10]) ^ (~eh & v[12]);
      const chl = (el & v[11]) ^ (~el & v[13]);
      const low1 = (v[15] >>> 0) + (s1l >>> 0) + (chl >>> 0) + (K512[i + 1] >>> 0) + (w[i + 1] >>> 0);
      const t1h = (v[14] + s1h + chh + K512[i] + w[i] + Math.floor(low1 / 0x100000000)) | 0;
      const t1l = low1 | 0;
      const ah = v[0];
      const al = v[1];
      const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const majh = (ah & v[2]) ^ (ah & v[4]) ^ (v[2] & v[4]);
      const majl = (al & v[3]) ^ (al & v[5]) ^ (v[3] & v[5]);
      const low2 = (s0l >>> 0) + (majl >>> 0) + (t1l >>> 0);
      const nextH = (s0h + majh + t1h + Math.floor(low2 / 0x100000000)) | 0;
      const lowD = (v[7] >>> 0) + (t1l >>> 0);
      const nextE = (v[6] + t1h + Math.floor(lowD / 0x100000000)) | 0;
      v.copyWithin(2, 0, 14);
      v[0] = nextH;
      v[1] = low2 | 0;
      v[8] = nextE;
      v[9] = lowD | 0;
    }
    for (let i = 0; i < 16; i += 2) {
      const low = (h[i + 1] >>> 0) + (v[i + 1] >>> 0);
      h[i + 1] = low | 0;
      h[i] = (h[i] + v[i] + Math.floor(low / 0x100000000)) | 0;
    }
  }
  return bytesOf(h, length);
}

export const sha384 = (data: Uint8Array): Uint8Array => sha512With(START384, data, 48);
export const sha512 = (data: Uint8Array): Uint8Array => sha512With(START512, data, 64);
