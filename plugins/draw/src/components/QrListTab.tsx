// QR codes from a list: paste or drop a table, choose its columns, and get one code per row, on the canvas or as files.
import { Badge, Body, Button, Card, DropZone, Footer, IconButton, IconTile, Notice, Progress, Row, Select, Slider, Stage, TextArea, Toggle, readBytes, safeName, saveZip, useStored, useToast, type Option } from '@ofp/kit';
import { openTable, pluralize, textToRows } from '@ofp/shared';
import { useMemo, useState } from 'preact/hooks';
import { client } from '../client';
import { fluidSvg } from '../lib/previews';
import { logoBox, qrParts, qrSvg } from '../lib/qr';
import { columnNames, guessColumns, listRows, tidyRows, type ListColumns } from '../lib/qrList';
import { makeCode } from '../lib/qrMake';
import type { LogoStyle } from '../lib/qrCover';
import type { Logo } from './logoFile';
import type { QrLook } from './QrLookTab';

/** The most codes made in one go. */
const MOST = 1000;
/** Codes per call to the sandbox, so a long list does not freeze Figma. */
const CHUNK = 20;
const SHOWN = 100;
const STAGE = 200;

const EXAMPLE = ['Table,Link', ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `Table ${n},https://example.com/menu?table=${n}`)].join('\n');

interface Source {
  name: string;
  rows: string[][];
}

const idle = () => new Promise<void>((done) => setTimeout(done, 0));

export function QrListTab(props: { look: QrLook; logo: Logo | null; logoStyle: LogoStyle }) {
  const toast = useToast();
  const { look, logo, logoStyle } = props;
  const [text, setText] = useState('');
  const [source, setSource] = useState<Source | null>(null);
  const [picked, setPicked] = useState<ListColumns | null>(null);
  const [columns, setColumns] = useStored<number>('qr.columns', 6);
  const [names, setNames] = useStored<boolean>('qr.names', true);
  const [progress, setProgress] = useState<number | null>(null);

  const rows = source ? source.rows : [];
  const guess = useMemo(() => guessColumns(rows), [source]);
  const use = picked ?? guess;
  const level = logo ? 'H' : look.level;
  const items = useMemo(() => listRows(rows, use, level), [source, use, level]);
  const usable = useMemo(() => items.filter((it) => it.problem === ''), [items]);
  const batch = usable.slice(0, MOST);
  const mark = logo ? { aspect: logo.w / Math.max(1, logo.h), style: logoStyle } : null;

  // The first codes, drawn as they will be.
  const samples = useMemo(
    () =>
      batch.slice(0, 8).map((it) => {
        const code = makeCode(it.text, look.level, mark);
        return { name: it.name, svg: code.qr.error ? '' : fluidSvg(qrSvg(code.qr, look.style, true, code.place, logo ? logo.uri : ''), 68), problem: code.problem };
      }),
    [usable, look, logo, logoStyle],
  );

  const open = (name: string, read: () => string[][]) => {
    try {
      const found = tidyRows(read());
      if (found.length === 0) throw new Error('There are no rows in this table.');
      setSource({ name, rows: found });
      setPicked(null);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const paste = (value: string) => {
    setText(value);
    if (value.trim() !== '') open('Pasted list', () => textToRows(value));
  };
  const drop = (file: File) =>
    readBytes(file).then(
      (bytes) => open(file.name, () => openTable(file.name, bytes, textToRows)[0].rows),
      (err: Error) => toast(err.message, true),
    );
  const clear = () => {
    setSource(null);
    setText('');
    setPicked(null);
  };

  /** Make every code in turn, a few at a time, and hand them on. Codes the logo would spoil are left out and counted. */
  const run = async (take: (codes: Array<{ name: string; svg: string; full: () => string; parts: string[]; logo: { x: number; y: number; w: number; h: number } | null }>, last: boolean) => Promise<void>) => {
    let made = 0;
    let spoiled = 0;
    for (let at = 0; at < batch.length; at += CHUNK) {
      setProgress(at / batch.length);
      await idle();
      const codes = [];
      for (const it of batch.slice(at, at + CHUNK)) {
        const code = makeCode(it.text, look.level, mark);
        if (code.problem !== '') {
          spoiled++;
          continue;
        }
        const parts = qrParts(code.qr, look.style, code.place).map((p) => p.name);
        codes.push({
          name: it.name,
          svg: qrSvg(code.qr, look.style, false, code.place),
          full: () => qrSvg(code.qr, look.style, true, code.place, logo ? logo.uri : ''),
          parts,
          logo: code.place ? logoBox(code.qr, look.style, code.place) : null,
        });
      }
      made += codes.length;
      await take(codes, at + CHUNK >= batch.length);
    }
    return { made, spoiled };
  };
  const finish = (job: Promise<{ made: number; spoiled: number }>, done: string) => {
    setProgress(0);
    job.then(
      ({ made, spoiled }) => {
        setProgress(null);
        toast(`${pluralize(made, 'code')} ${done}${spoiled > 0 ? `, ${spoiled} left out because the logo hides too much` : ''}`);
      },
      (err: Error) => {
        setProgress(null);
        toast(err.message, true);
      },
    );
  };
  const insert = () => {
    let sheet = '';
    let from = 0;
    finish(
      run(async (codes, last) => {
        if (codes.length === 0 && !(last && sheet)) {
          if (last) throw new Error('The logo hides too much of every code. Make it smaller.');
          return;
        }
        const res = await client.call('qr.sheet', {
          sheet,
          items: codes.map(({ name, svg, parts, logo: box }) => ({ name, svg, parts, logo: box })),
          from,
          columns,
          size: look.style.size,
          background: look.style.bg,
          names,
          logo: logo ? { id: logo.id, bytes: logo.bytes } : null,
          last,
        });
        sheet = res.sheet;
        from += codes.length;
      }),
      'inserted',
    );
  };
  const save = () => {
    const files: Array<{ name: string; data: string }> = [];
    finish(
      run(async (codes, last) => {
        for (const c of codes) files.push({ name: `${safeName(c.name, 'code')}.svg`, data: c.full() });
        if (!last) return;
        if (files.length === 0) throw new Error('The logo hides too much of every code. Make it smaller.');
        saveZip('qr-codes.zip', files);
      }),
      'saved',
    );
  };

  if (!source) {
    return (
      <>
        <Body>
          <TextArea label="One code per row" value={text} rows={7} mono placeholder={'Table 1, https://example.com/menu?table=1\nTable 2, https://example.com/menu?table=2'} onInput={paste} />
          <DropZone accept=".csv,.tsv,.txt,.json,.xlsx" title="Or drop a table here" hint="CSV, TSV, JSON or Excel" onFiles={(files) => drop(files[0])} />
        </Body>
        <Footer meta="The list is not saved">
          <Button onClick={() => paste(EXAMPLE)}>Try an example</Button>
        </Footer>
      </>
    );
  }

  const heads = columnNames(rows, use.header);
  const options: ReadonlyArray<Option> = heads.map((label, i) => ({ value: String(i), label }));
  const change = (next: Partial<ListColumns>) => setPicked({ ...use, ...next });
  const problems = items.length - usable.length;
  const spoiled = samples.some((s) => s.problem === 'logo');
  return (
    <>
      <Body>
        <Stage height={STAGE}>
          {samples.length > 0 ? (
            <div class="draw-sheet">
              {samples.map((s, i) => (
                <figure key={i}>
                  <div class="draw-paper" dangerouslySetInnerHTML={{ __html: s.svg }} />
                  {names && <figcaption>{s.name}</figcaption>}
                </figure>
              ))}
            </div>
          ) : (
            <div class="draw-hint">
              <IconTile icon="qr" tone="neutral" />
              <span class="k-strong">No usable rows in this column</span>
            </div>
          )}
        </Stage>
        {spoiled && <Notice kind="warn">The logo hides more than some of these codes can repair. Those are left out. Make the logo smaller to keep them.</Notice>}
        <div class="draw-props">
          <Select label="Content" value={String(use.content)} options={options} onChange={(value) => change({ content: Number(value) })} />
          <Select label="Name" value={String(use.name)} options={[{ value: '-1', label: 'Same as the content' }, ...options]} onChange={(value) => change({ name: Number(value) })} />
          <Slider label="Per line" value={columns} min={1} max={12} suffix=" codes" onInput={setColumns} />
          <div class="draw-pairs">
            <Toggle label="First row is headings" checked={use.header} onChange={(header) => change({ header })} />
            <Toggle label="Write the names" checked={names} onChange={setNames} />
          </div>
        </div>
        <Card>
          <Row
            compact
            lead={<IconTile icon="table" tone="neutral" size="s" />}
            title={source.name}
            sub={`${pluralize(items.length, 'row')}${problems > 0 ? `, ${problems} cannot be used` : ''}`}
            trail={<IconButton icon="x" size="s" label="Use another list" onClick={clear} />}
          />
          {items.slice(0, SHOWN).map((it, i) => (
            <Row
              key={i}
              compact
              title={it.name || `Row ${i + 1}`}
              sub={it.text === it.name ? undefined : it.text}
              trail={it.problem === '' ? undefined : <Badge kind="warn">{it.problem === 'empty' ? 'Empty' : 'Too long'}</Badge>}
            />
          ))}
        </Card>
        {items.length > SHOWN && <span class="k-muted">{items.length - SHOWN} more rows not listed.</span>}
        {usable.length > MOST && <span class="k-muted">Makes the first {MOST} codes. Split the list for the rest.</span>}
      </Body>
      {progress !== null && <Progress value={progress} />}
      <Footer meta={pluralize(batch.length, 'code')}>
        <Button disabled={progress !== null || batch.length === 0} onClick={save}>
          Save SVGs
        </Button>
        <Button variant="primary" disabled={progress !== null || batch.length === 0} onClick={insert}>
          Insert {pluralize(batch.length, 'code')}
        </Button>
      </Footer>
    </>
  );
}
