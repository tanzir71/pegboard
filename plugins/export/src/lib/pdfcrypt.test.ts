import { unzlibSync } from 'fflate';
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { aesCbc } from './aes';
import { passwordBytes, passwordHash, protectPdf } from './pdfcrypt';
import { sha256, sha384, sha512 } from './sha2';

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) || [], (h) => parseInt(h, 16));
const ascii = (text: string) => new TextEncoder().encode(text);
/** Bytes that look random but are the same in every run. */
const pattern = (length: number, seed = 7) => Uint8Array.from({ length }, (_, i) => (i * 73 + seed * 151 + (i >> 3)) & 255);

describe('SHA-2', () => {
  it('matches the published examples', () => {
    expect(toHex(sha256(ascii('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(toHex(sha512(ascii('abc')))).toBe(
      'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    );
  });

  it('agrees with the browser at every length around a block edge', async () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 111, 112, 119, 120, 127, 128, 129, 1000]) {
      const data = pattern(length);
      for (const [name, own] of [['SHA-256', sha256], ['SHA-384', sha384], ['SHA-512', sha512]] as const) {
        expect(toHex(own(data)), `${name} of ${length} bytes`).toBe(toHex(new Uint8Array(await crypto.subtle.digest(name, data))));
      }
    }
  });
});

describe('aesCbc', () => {
  it('matches the examples of SP 800-38A for both key lengths', () => {
    const iv = fromHex('000102030405060708090a0b0c0d0e0f');
    const text = fromHex('6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51');
    expect(toHex(aesCbc(fromHex('2b7e151628aed2a6abf7158809cf4f3c'), iv, text, false))).toBe('7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b2');
    expect(toHex(aesCbc(fromHex('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4'), iv, text, false))).toBe(
      'f58c4c04d6e5f1ba779eabfb5f7bfbd69cfc4e967edb808d679f777bc6702c7d',
    );
  });

  it('can be opened by the browser, with a whole block of padding when the data already fits', async () => {
    const key = pattern(32, 3);
    const iv = pattern(16, 5);
    const opener = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
    for (const length of [0, 1, 15, 16, 17, 4096]) {
      const sealed = aesCbc(key, iv, pattern(length), true);
      expect(sealed.length).toBe(length + 16 - (length % 16));
      expect(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, opener, sealed as BufferSource))).toEqual(pattern(length));
    }
  });

  it('refuses part of a block without padding, and odd keys', () => {
    expect(() => aesCbc(pattern(32), pattern(16), pattern(5), false)).toThrow('whole blocks');
    expect(() => aesCbc(pattern(24), pattern(16), pattern(16), false)).toThrow('16 or 32');
  });
});

describe('protectPdf', () => {
  async function sample() {
    const doc = await PDFDocument.create();
    doc.setTitle('Offer for the client');
    const page = doc.addPage([200, 100]);
    page.drawRectangle({ x: 10, y: 10, width: 50, height: 50 });
    return doc;
  }

  /** Random bytes that count up, so the file key (the first 32 asked for) is known to the test. */
  function counted() {
    let n = 0;
    return (length: number) => Uint8Array.from({ length }, () => n++ & 255);
  }
  const FILE_KEY = Uint8Array.from({ length: 32 }, (_, i) => i);

  async function open(sealed: Uint8Array): Promise<Uint8Array> {
    const key = await crypto.subtle.importKey('raw', FILE_KEY, 'AES-CBC', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: sealed.slice(0, 16) }, key, sealed.slice(16)));
  }

  it('leaves no readable title or drawing in the file, and both open with the key', async () => {
    const doc = await sample();
    await protectPdf(doc, 'letmein', counted());
    const bytes = await doc.save({ useObjectStreams: false });

    await expect(PDFDocument.load(bytes)).rejects.toThrow('encrypted');
    const back = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const info = back.context.lookup(back.context.trailerInfo.Info, PDFDict);
    const title = info.lookup(PDFName.of('Title')) as PDFHexString;
    // A title is stored as UTF-16 with a mark in front.
    expect(new TextDecoder('utf-16be').decode((await open(title.asBytes())).slice(2))).toBe('Offer for the client');

    const contents = back.getPage(0).node.Contents() as PDFArray;
    const sealed = back.context.lookup(contents.get(0)) as PDFRawStream;
    expect(sealed.dict.lookup(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
    // Opened again, it is the deflated drawing it was before: a zlib header, then pdf-lib's own operators.
    expect(new TextDecoder().decode(unzlibSync(await open(sealed.contents)))).toContain('10 10');
  });

  it('writes a revision 6 entry whose user value matches the password only', async () => {
    const doc = await sample();
    await protectPdf(doc, 'letmein');
    const entry = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
    expect((entry.lookup(PDFName.of('R')) as PDFNumber).asNumber()).toBe(6);
    const bytes = (name: string) => (entry.lookup(PDFName.of(name)) as PDFHexString).asBytes();
    const user = bytes('U');
    expect([user.length, bytes('O').length, bytes('UE').length, bytes('OE').length, bytes('Perms').length]).toEqual([48, 48, 32, 32, 16]);
    expect(passwordHash(passwordBytes('letmein'), user.slice(32, 40))).toEqual(user.slice(0, 32));
    expect(passwordHash(passwordBytes('Letmein'), user.slice(32, 40))).not.toEqual(user.slice(0, 32));
    expect(passwordHash(passwordBytes('letmein'), bytes('O').slice(32, 40), user)).toEqual(bytes('O').slice(0, 32));
  });

  it('seals a direct object that hangs off two parents once', async () => {
    const doc = await sample();
    const shared = doc.context.obj({ Note: PDFString.of('hello') });
    const a = doc.context.register(doc.context.obj({ Shared: shared }));
    doc.context.register(doc.context.obj({ Shared: shared }));
    await protectPdf(doc, 'x', counted());
    const note = (doc.context.lookup(a, PDFDict).lookup(PDFName.of('Shared')) as PDFDict).lookup(PDFName.of('Note')) as PDFHexString;
    expect(new TextDecoder().decode(await open(note.asBytes()))).toBe('hello');
  });

  it('refuses an empty password', async () => {
    await expect(protectPdf(await sample(), '')).rejects.toThrow('Type a password');
  });

  it('writes the same letters the same way however they were typed', () => {
    expect(passwordBytes('caf\u00e9')).toEqual(passwordBytes('cafe\u0301'));
    expect(passwordBytes('x'.repeat(300)).length).toBe(127);
  });
});
