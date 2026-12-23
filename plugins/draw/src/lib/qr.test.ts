import { describe, expect, it } from 'vitest';
import { BYTE_CAPACITY, countRuns, emailPayload, encodeQr, escapeVcard, escapeWifi, modulesPath, qrSvg, utf8Bytes, vcardPayload, wifiPayload } from './qr';

describe('wifiPayload', () => {
  it('writes the standard string', () => {
    expect(wifiPayload({ ssid: 'Studio', password: 'hunter2', security: 'WPA', hidden: false })).toBe('WIFI:T:WPA;S:Studio;P:hunter2;;');
  });
  it('escapes backslash, semicolon, comma, colon and double quote', () => {
    expect(escapeWifi('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f');
    expect(wifiPayload({ ssid: 'Café; 5G', password: 'p:a"ss,1', security: 'WPA', hidden: false })).toBe('WIFI:T:WPA;S:Café\\; 5G;P:p\\:a\\"ss\\,1;;');
  });
  it('leaves the password out of an open network', () => {
    expect(wifiPayload({ ssid: 'Guest', password: 'ignored', security: 'nopass', hidden: false })).toBe('WIFI:T:nopass;S:Guest;;');
    expect(wifiPayload({ ssid: 'Guest', password: '', security: 'WPA', hidden: false })).toBe('WIFI:T:nopass;S:Guest;;');
  });
  it('marks hidden networks and supports WEP', () => {
    expect(wifiPayload({ ssid: 'Back room', password: 'abc', security: 'WEP', hidden: true })).toBe('WIFI:T:WEP;S:Back room;P:abc;H:true;;');
  });
});

describe('vcardPayload', () => {
  it('writes a vCard 3.0 contact with CRLF line ends', () => {
    const card = vcardPayload({ firstName: 'Ada', lastName: 'Lovelace', organisation: 'Analytical Engines', title: 'Engineer', phone: '+44 20 7946 0000', email: 'ada@example.com', website: 'https://example.com' });
    expect(card).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'N:Lovelace;Ada;;;',
        'FN:Ada Lovelace',
        'ORG:Analytical Engines',
        'TITLE:Engineer',
        'TEL;TYPE=CELL:+44 20 7946 0000',
        'EMAIL;TYPE=INTERNET:ada@example.com',
        'URL:https://example.com',
        'END:VCARD',
      ].join('\r\n'),
    );
  });
  it('leaves out empty fields and escapes text', () => {
    const card = vcardPayload({ firstName: 'Ada', lastName: '', organisation: 'Smith, Jones; Co', title: '', phone: '', email: '', website: '' });
    expect(card.split('\r\n')).toEqual(['BEGIN:VCARD', 'VERSION:3.0', 'N:;Ada;;;', 'FN:Ada', 'ORG:Smith\\, Jones\\; Co', 'END:VCARD']);
    expect(escapeVcard('a\\b\nc')).toBe('a\\\\b\\nc');
  });
  it('falls back to the organisation for the display name', () => {
    expect(vcardPayload({ firstName: '', lastName: '', organisation: 'Acme', title: '', phone: '', email: '', website: '' }).includes('FN:Acme')).toBe(true);
  });
});

describe('emailPayload', () => {
  it('writes a mailto link with an encoded subject and body', () => {
    expect(emailPayload({ to: 'hi@example.com', subject: 'Hello there', body: 'Line 1\nLine 2 & more' })).toBe('mailto:hi@example.com?subject=Hello%20there&body=Line%201%0ALine%202%20%26%20more');
  });
  it('leaves out the query when there is nothing in it', () => {
    expect(emailPayload({ to: ' hi@example.com ', subject: '', body: '' })).toBe('mailto:hi@example.com');
  });
});

describe('utf8Bytes', () => {
  it('encodes one to four byte characters', () => {
    expect(utf8Bytes('A')).toEqual([0x41]);
    expect(utf8Bytes('é')).toEqual([0xc3, 0xa9]);
    expect(utf8Bytes('€')).toEqual([0xe2, 0x82, 0xac]);
    expect(utf8Bytes('😀')).toEqual([0xf0, 0x9f, 0x98, 0x80]);
    expect(utf8Bytes('aé€😀')).toHaveLength(10);
    expect(utf8Bytes('')).toEqual([]);
  });
});

describe('encodeQr', () => {
  /** A finder pattern: a 7 by 7 dark ring, a light ring, and a dark 3 by 3 centre. */
  const finder = (modules: boolean[][], row: number, col: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const ring = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        expect(modules[row + r][col + c]).toBe(ring || core);
      }
    }
  };

  it('picks the smallest version that fits', () => {
    const short = encodeQr('HELLO', 'M');
    expect(short.error).toBe('');
    expect(short.version).toBe(1);
    expect(short.count).toBe(21);
    expect(short.bytes).toBe(5);
    const url = encodeQr('https://example.com', 'M');
    expect(url.version).toBe(2);
    expect(url.count).toBe(25);
    expect(url.modules).toHaveLength(25);
    expect(url.modules[0]).toHaveLength(25);
    // Higher correction needs a bigger code for the same text.
    expect(encodeQr('https://example.com', 'H').version).toBe(3);
  });

  it('draws the three finder patterns and the timing lines of a real code', () => {
    const qr = encodeQr('https://example.com/a/much/longer/path?with=query', 'Q');
    const n = qr.count;
    finder(qr.modules, 0, 0);
    finder(qr.modules, 0, n - 7);
    finder(qr.modules, n - 7, 0);
    for (let i = 8; i < n - 8; i++) {
      expect(qr.modules[6][i]).toBe(i % 2 === 0);
      expect(qr.modules[i][6]).toBe(i % 2 === 0);
    }
    // The fixed dark module beside the bottom-left finder.
    expect(qr.modules[n - 8][8]).toBe(true);
  });

  it('counts bytes, not characters', () => {
    expect(encodeQr('héllo €', 'L').bytes).toBe(10);
  });

  it('explains when the content is too long for the level', () => {
    const text = 'a'.repeat(1300);
    const high = encodeQr(text, 'H');
    expect(high.modules).toEqual([]);
    expect(high.error).toBe('This content is 1300 bytes. Level H holds at most 1273. Shorten it or pick a lower error correction level.');
    const low = encodeQr(text, 'L');
    expect(low.error).toBe('');
    expect(low.count).toBeGreaterThan(100);
  });

  it('fills the largest code right up to its limit', () => {
    for (const level of ['L', 'M', 'Q', 'H'] as const) {
      const full = encodeQr('x'.repeat(BYTE_CAPACITY[level]), level);
      expect(full.error).toBe('');
      expect(full.version).toBe(40);
      expect(full.count).toBe(177);
      expect(encodeQr('x'.repeat(BYTE_CAPACITY[level] + 1), level).error).not.toBe('');
    }
  });

  it('asks for content when there is none', () => {
    expect(encodeQr('', 'M').error).toBe('Type something to encode.');
  });
});

describe('modulesPath', () => {
  const grid = [
    [true, true, false],
    [false, true, true],
    [true, false, true],
  ];

  it('merges each row of squares into runs', () => {
    expect(modulesPath(grid, 10, 0, 'square')).toBe('M0 0H20V10H0zM10 10H30V20H10zM0 20H10V30H0zM20 20H30V30H20z');
    expect(countRuns(grid)).toBe(4);
  });

  it('offsets by the quiet zone', () => {
    expect(modulesPath([[true]], 5, 20, 'square')).toBe('M20 20H25V25H20z');
  });

  it('shares exact edges between rows at fractional sizes, so no hairlines open', () => {
    const size = 256 / 33;
    const d = modulesPath([[true], [true], [true]], size, 0, 'square');
    const parts = d.split('z').filter(Boolean);
    const bottom = (p: string) => /V([\d.]+)/.exec(p)![1];
    const top = (p: string) => /^M[\d.]+ ([\d.]+)/.exec(p)![1];
    expect(bottom(parts[0])).toBe(top(parts[1]));
    expect(bottom(parts[1])).toBe(top(parts[2]));
  });

  it('draws one circle per module for dots', () => {
    const d = modulesPath(grid, 10, 0, 'dot');
    expect(d.split('z').length - 1).toBe(6);
    expect(d.startsWith('M0.5 5a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0z')).toBe(true);
  });

  it('writes a real code as far fewer runs than modules', () => {
    const qr = encodeQr('https://example.com', 'M');
    const dark = qr.modules.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
    const runs = countRuns(qr.modules);
    expect(modulesPath(qr.modules, 1, 0, 'square').split('z').length - 1).toBe(runs);
    expect(runs).toBeLessThan(dark * 0.7);
    expect(modulesPath(qr.modules, 1, 0, 'dot').split('z').length - 1).toBe(dark);
  });
});

describe('qrSvg', () => {
  const qr = encodeQr('https://example.com', 'M');

  it('writes one path for the whole code, at the asked size', () => {
    const svg = qrSvg(qr, { size: 330, quiet: 4, shape: 'square', fg: '#12181F', bg: '#FFFFFF' });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="330" height="330" viewBox="0 0 330 330"><rect width="330" height="330" fill="#FFFFFF"/><path d="M40 40H110V50H40z')).toBe(true);
    expect(svg.split('<path').length - 1).toBe(1);
    expect(svg.endsWith('" fill="#12181F"/></svg>')).toBe(true);
  });

  it('leaves the backdrop out for a clear code or a frame with its own fill', () => {
    expect(qrSvg(qr, { size: 330, quiet: 4, shape: 'square', fg: '#12181F', bg: null }).includes('<rect')).toBe(false);
    expect(qrSvg(qr, { size: 330, quiet: 4, shape: 'square', fg: '#12181F', bg: '#FFFFFF' }, false).includes('<rect')).toBe(false);
  });

  it('starts at the corner with no quiet zone', () => {
    const svg = qrSvg(qr, { size: 250, quiet: 0, shape: 'square', fg: '#000000', bg: null });
    expect(svg.includes('<path d="M0 0H70V10H0z')).toBe(true);
  });
});
