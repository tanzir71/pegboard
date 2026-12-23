// AES encryption (FIPS 197) in CBC mode with 128- or 256-bit keys. Only the encrypting half: this suite writes
// protected files and never opens them. See sha2.ts for why crypto.subtle is not used.

const SBOX = new Uint8Array(256);
/** SubBytes, ShiftRows and MixColumns for one byte, as a table per position in the column. */
const T = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];

const double = (x: number) => ((x << 1) ^ (x & 0x80 ? 0x11b : 0)) & 0xff;

(function buildTables() {
  // Walk every non-zero byte as a power of 3, with its inverse beside it.
  let p = 1;
  let q = 1;
  do {
    p = p ^ double(p);
    q ^= q << 1;
    q ^= q << 2;
    q ^= q << 4;
    q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    const turned = q ^ (q << 1) ^ (q << 2) ^ (q << 3) ^ (q << 4);
    SBOX[p] = ((turned ^ (turned >>> 8)) & 0xff) ^ 0x63;
  } while (p !== 1);
  SBOX[0] = 0x63;
  for (let i = 0; i < 256; i++) {
    const s = SBOX[i];
    const s2 = double(s);
    const word = (s2 << 24) | (s << 16) | (s << 8) | (s ^ s2);
    for (let t = 0; t < 4; t++) T[t][i] = t === 0 ? word : (word >>> (8 * t)) | (word << (32 - 8 * t));
  }
})();

const subWord = (w: number) => (SBOX[w >>> 24] << 24) | (SBOX[(w >>> 16) & 255] << 16) | (SBOX[(w >>> 8) & 255] << 8) | SBOX[w & 255];

function expandKey(key: Uint8Array): Int32Array {
  const nk = key.length / 4;
  if (nk !== 4 && nk !== 8) throw new Error('An AES key has 16 or 32 bytes.');
  const words = new Int32Array(4 * (nk + 7));
  for (let i = 0; i < nk; i++) words[i] = (key[i * 4] << 24) | (key[i * 4 + 1] << 16) | (key[i * 4 + 2] << 8) | key[i * 4 + 3];
  let rcon = 1;
  for (let i = nk; i < words.length; i++) {
    let w = words[i - 1];
    if (i % nk === 0) {
      w = subWord((w << 8) | (w >>> 24)) ^ (rcon << 24);
      rcon = double(rcon);
    } else if (nk === 8 && i % nk === 4) {
      w = subWord(w);
    }
    words[i] = words[i - nk] ^ w;
  }
  return words;
}

/**
 * CBC encryption. With `pad`, the data is filled up to whole blocks the PKCS#7 way, so 1 to 16 bytes are added.
 * Without it, the data must already be whole blocks.
 */
export function aesCbc(key: Uint8Array, iv: Uint8Array, data: Uint8Array, pad: boolean): Uint8Array {
  const fill = pad ? 16 - (data.length % 16) : 0;
  const out = new Uint8Array(data.length + fill);
  if (out.length % 16 !== 0) throw new Error('AES without padding needs whole blocks of 16 bytes.');
  out.set(data);
  if (fill) out.fill(fill, data.length);

  const k = expandKey(key);
  const last = k.length - 4;
  const [t0, t1, t2, t3] = T;
  const word = (from: Uint8Array, at: number) => (from[at] << 24) | (from[at + 1] << 16) | (from[at + 2] << 8) | from[at + 3];
  let a = word(iv, 0);
  let b = word(iv, 4);
  let c = word(iv, 8);
  let d = word(iv, 12);
  for (let at = 0; at < out.length; at += 16) {
    a ^= word(out, at) ^ k[0];
    b ^= word(out, at + 4) ^ k[1];
    c ^= word(out, at + 8) ^ k[2];
    d ^= word(out, at + 12) ^ k[3];
    for (let r = 4; r < last; r += 4) {
      const na = t0[a >>> 24] ^ t1[(b >>> 16) & 255] ^ t2[(c >>> 8) & 255] ^ t3[d & 255] ^ k[r];
      const nb = t0[b >>> 24] ^ t1[(c >>> 16) & 255] ^ t2[(d >>> 8) & 255] ^ t3[a & 255] ^ k[r + 1];
      const nc = t0[c >>> 24] ^ t1[(d >>> 16) & 255] ^ t2[(a >>> 8) & 255] ^ t3[b & 255] ^ k[r + 2];
      const nd = t0[d >>> 24] ^ t1[(a >>> 16) & 255] ^ t2[(b >>> 8) & 255] ^ t3[c & 255] ^ k[r + 3];
      a = na;
      b = nb;
      c = nc;
      d = nd;
    }
    const mix = (p: number, q: number, r: number, s: number) => (SBOX[p >>> 24] << 24) | (SBOX[(q >>> 16) & 255] << 16) | (SBOX[(r >>> 8) & 255] << 8) | SBOX[s & 255];
    const ea = mix(a, b, c, d) ^ k[last];
    const eb = mix(b, c, d, a) ^ k[last + 1];
    const ec = mix(c, d, a, b) ^ k[last + 2];
    const ed = mix(d, a, b, c) ^ k[last + 3];
    a = ea;
    b = eb;
    c = ec;
    d = ed;
    for (let i = 0; i < 4; i++) {
      const w = i === 0 ? a : i === 1 ? b : i === 2 ? c : d;
      out[at + i * 4] = w >>> 24;
      out[at + i * 4 + 1] = w >>> 16;
      out[at + i * 4 + 2] = w >>> 8;
      out[at + i * 4 + 3] = w;
    }
  }
  return out;
}
