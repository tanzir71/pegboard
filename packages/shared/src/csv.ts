// A small RFC 4180 CSV reader and writer. Handles quoted fields, escaped quotes, CRLF and a BOM.

export function parseCsv(input: string, delimiter?: string): string[][] {
  let text = input;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const sep = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully empty trailing rows.
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  return rows;
}

/** Guess the delimiter from the first line: comma, semicolon or tab. */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const counts: Array<[string, number]> = [
    [',', 0],
    [';', 0],
    ['\t', 0],
  ];
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    if (quoted) continue;
    for (const entry of counts) if (entry[0] === ch) entry[1]++;
  }
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

export function toCsv(rows: ReadonlyArray<ReadonlyArray<unknown>>, delimiter = ','): string {
  const cell = (value: unknown) => {
    const s = value == null ? '' : String(value);
    return /["\r\n]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(delimiter)).join('\r\n');
}

/** Turn a header row plus data rows into objects keyed by header. Blank headers become "column N". */
export function rowsToRecords(rows: string[][]): { headers: string[]; records: Array<Record<string, string>> } {
  if (rows.length === 0) return { headers: [], records: [] };
  const headers = rows[0].map((h, i) => h.trim() || `column ${i + 1}`);
  const records = rows.slice(1).map((r) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => (rec[h] = r[i] ?? ''));
    return rec;
  });
  return { headers, records };
}
