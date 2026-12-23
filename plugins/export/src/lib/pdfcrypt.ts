// Puts a password on a PDF: the standard security handler with AES-256 (revision 6, ISO 32000-2 section 7.6.4).
// pdf-lib cannot do this, but it writes an Encrypt entry it is given. So this encrypts every string and stream in
// the document in place, just before it is saved.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, type PDFDocument, type PDFObject } from 'pdf-lib';
import { aesCbc } from './aes';
import { sha256, sha384, sha512 } from './sha2';

export type RandomBytes = (length: number) => Uint8Array;

const secureRandom: RandomBytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const NO_BYTES = new Uint8Array(0);
const ZERO_IV = new Uint8Array(16);
/** Every permission granted: whoever has the password can print, copy and edit. */
const ALL_ALLOWED = -4;

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function hex(bytes: Uint8Array): PDFHexString {
  let text = '';
  for (let i = 0; i < bytes.length; i++) text += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return PDFHexString.of(text);
}

/** UTF-8 of the normalised password. The format uses the first 127 bytes. */
export function passwordBytes(password: string): Uint8Array {
  return new TextEncoder().encode(password.normalize('NFKC')).slice(0, 127);
}

/** Algorithm 2.B: the slow hash behind passwords. `user` is the 48-byte U value when hashing for the owner. */
export function passwordHash(password: Uint8Array, salt: Uint8Array, user: Uint8Array = NO_BYTES): Uint8Array {
  let k = sha256(join(password, salt, user));
  for (let round = 1; ; round++) {
    const once = join(password, k, user);
    const many = new Uint8Array(once.length * 64);
    for (let i = 0; i < 64; i++) many.set(once, i * once.length);
    const e = aesCbc(k.slice(0, 16), k.slice(16, 32), many, false);
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += e[i];
    k = [sha256, sha384, sha512][sum % 3](e);
    if (round >= 64 && e[e.length - 1] <= round - 32) return k.slice(0, 32);
  }
}

/** The bytes of a permissions entry before encryption, algorithm 10. */
function permissionBytes(flags: number, random: Uint8Array): Uint8Array {
  const out = new Uint8Array(16).fill(0xff);
  for (let i = 0; i < 4; i++) out[i] = (flags >> (8 * i)) & 0xff;
  // "T": the metadata is encrypted too. "adb" is a fixed marker.
  out.set([0x54, 0x61, 0x64, 0x62], 8);
  out.set(random, 12);
  return out;
}

/**
 * Encrypts the document so it opens only with the password. Call it last: afterwards the document can be saved,
 * without object streams, but no longer edited or read.
 */
export async function protectPdf(doc: PDFDocument, password: string, random: RandomBytes = secureRandom): Promise<void> {
  const secret = passwordBytes(password);
  if (secret.length === 0) throw new Error('Type a password first.');
  // Fonts and pictures are written into the document only now.
  await doc.flush();
  const { context } = doc;
  const fileKey = random(32);

  const seal = (data: Uint8Array): Uint8Array => {
    const iv = random(16);
    return join(iv, aesCbc(fileKey, iv, data, true));
  };

  // Direct objects can hang off more than one parent. Each container is changed once.
  const seen = new Set<PDFObject>();
  const sealed = (value: PDFObject): PDFObject => {
    if (value instanceof PDFString || value instanceof PDFHexString) return hex(seal(value.asBytes()));
    if (seen.has(value)) return value;
    if (value instanceof PDFDict) {
      seen.add(value);
      for (const [key, entry] of value.entries()) value.set(key, sealed(entry));
    } else if (value instanceof PDFArray) {
      seen.add(value);
      for (let i = 0; i < value.size(); i++) value.set(i, sealed(value.get(i)));
    }
    return value;
  };
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (object instanceof PDFStream) {
      const contents = seal(object.getContents());
      sealed(object.dict);
      context.assign(ref, PDFRawStream.of(object.dict, contents));
    } else {
      context.assign(ref, sealed(object));
    }
  }

  const userSalts = random(16);
  const user = join(passwordHash(secret, userSalts.slice(0, 8)), userSalts);
  const userKey = aesCbc(passwordHash(secret, userSalts.slice(8)), ZERO_IV, fileKey, false);
  const ownerSalts = random(16);
  const owner = join(passwordHash(secret, ownerSalts.slice(0, 8), user), ownerSalts);
  const ownerKey = aesCbc(passwordHash(secret, ownerSalts.slice(8), user), ZERO_IV, fileKey, false);

  context.trailerInfo.Encrypt = context.register(
    context.obj({
      Filter: 'Standard',
      V: 5,
      R: 6,
      Length: 256,
      CF: { StdCF: { Type: 'CryptFilter', CFM: 'AESV3', AuthEvent: 'DocOpen', Length: 32 } },
      StmF: 'StdCF',
      StrF: 'StdCF',
      U: hex(user),
      UE: hex(userKey),
      O: hex(owner),
      OE: hex(ownerKey),
      P: ALL_ALLOWED,
      Perms: hex(aesCbc(fileKey, ZERO_IV, permissionBytes(ALL_ALLOWED, random(4)), false)),
      EncryptMetadata: true,
    }),
  );
  const id = hex(random(16));
  context.trailerInfo.ID = context.obj([id, id]);
  // The file says PDF 1.7, and this names the extension that brought revision 6 to it.
  doc.catalog.set(PDFName.of('Extensions'), context.obj({ ADBE: { BaseVersion: '1.7', ExtensionLevel: 8 } }));
}
