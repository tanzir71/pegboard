// Rename, UI side: the layers as rows showing their new names, worked out here, and one call to apply them.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chips, Empty, Field, Footer, IconButton, Notice, Progress, Row, Segmented, Select, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { LayerTile } from '../components/LayerTile';
import { MiniField } from '../components/MiniField';
import { PatternField, type PatternToken } from '../components/PatternField';
import { countOf, dots } from '../lib/labels';
import { DEFAULT_RENAME, planRename, usesNumbers, type CaseStyle, type RenameMode, type RenameOptions, type RenameOrder } from '../lib/rename';
import type { RenameRead } from './rename.main';

const MODES: ReadonlyArray<Option<RenameMode>> = [
  { value: 'pattern', label: 'Pattern' },
  { value: 'replace', label: 'Find' },
  { value: 'case', label: 'Case' },
];
const TOKENS: ReadonlyArray<PatternToken> = [
  { label: '$name', insert: '$name', hint: 'The current name' },
  { label: '$nn', insert: '$nn', hint: 'A number. One n per digit: $n gives 1, $nn gives 01, $nnn gives 001' },
  { label: '$type', insert: '$type', hint: 'The layer type, such as Frame or Text' },
  { label: '$w×$h', insert: '$w×$h', hint: 'Width and height, such as 320×240' },
  { label: '$parent', insert: '$parent', hint: 'The name of the layer it sits in' },
];
const ORDERS: ReadonlyArray<Option<RenameOrder>> = [
  { value: 'rows', label: 'Top to bottom' },
  { value: 'columns', label: 'Left to right' },
  { value: 'layers', label: 'Layers panel' },
];
const CASES: ReadonlyArray<ChipOption<CaseStyle>> = [
  { value: 'kebab', label: 'kebab-case' },
  { value: 'snake', label: 'snake_case' },
  { value: 'camel', label: 'camelCase' },
  { value: 'pascal', label: 'PascalCase' },
  { value: 'title', label: 'Title Case' },
  { value: 'sentence', label: 'Sentence case' },
  { value: 'none', label: 'As it is' },
];
// Opens on a pattern that shows what tokens do: each layer named after its parent, with a number.
const START: RenameOptions = { ...DEFAULT_RENAME, pattern: '$parent / $nn' };
const PREVIEW_ROWS = 60;

export function Rename() {
  const sel = useSelection();
  const toast = useToast();
  const [stored, setStored] = useStored<RenameOptions>('rename.options', START);
  const options: RenameOptions = { ...START, ...stored };
  const patch = (next: Partial<RenameOptions>) => setStored({ ...options, ...next });
  const [read, setRead] = useState<RenameRead | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  // The selection is the scope, so read it again whenever it changes.
  useEffect(() => {
    let alive = true;
    client.call('rename.read').then(
      (next) => alive && setRead(next),
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [sel]);

  useEffect(() => client.on<{ done: number; total: number }>('rename.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);

  const plan = useMemo(() => (read ? planRename(read.layers, options) : null), [read, JSON.stringify(options)]);
  const types = useMemo(() => {
    const map: Record<string, string> = {};
    if (read) for (const layer of read.layers) map[layer.id] = layer.type;
    return map;
  }, [read]);
  const total = read ? read.layers.length : 0;

  const apply = async () => {
    if (!plan) return;
    const items = plan.rows.filter((row) => row.changed).map((row) => ({ id: row.id, name: row.to }));
    setBusy(true);
    setProgress(0);
    try {
      const done = await client.call('rename.apply', { items });
      toast(dots([`Renamed ${countOf(done.renamed, 'layer')}`, done.gone > 0 && `${done.gone} no longer exist`, done.skipped > 0 && `${done.skipped} skipped`]));
      setRead(await client.call('rename.read'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  if (read && total === 0) {
    return (
      <Body>
        <Empty
          icon="layers"
          title="Select the layers to rename"
          hint={
            read.insideInstance > 0
              ? `${countOf(read.insideInstance, 'selected layer')} sit inside an instance, where names belong to the main component. Select layers outside instances.`
              : 'They are renamed in the order you choose, and one undo brings the old names back.'
          }
        />
      </Body>
    );
  }

  const shown = plan ? plan.rows.slice(0, PREVIEW_ROWS) : [];

  return (
    <>
      <Body flush>
        <div class="k-pad">
          <Segmented value={options.mode} options={MODES} onChange={(mode) => patch({ mode })} />

          {options.mode === 'pattern' && (
            <>
              <PatternField value={options.pattern} hint="Name pattern" placeholder="Card / $nn" tokens={TOKENS} onInput={(pattern) => patch({ pattern })} />
              {usesNumbers(options.pattern) && (
                <div class="k-line">
                  <MiniField prefix="Start" hint="The first number" width={84} value={options.start} min={0} onInput={(start) => patch({ start: Math.round(start) })} />
                  <MiniField prefix="Step" hint="How much each number adds" width={76} value={options.step} min={1} onInput={(step) => patch({ step: Math.round(step) })} />
                  <IconButton
                    icon={options.descending ? 'arrow-down' : 'arrow-up'}
                    label={options.descending ? 'Counting down. Click to count up.' : 'Counting up. Click to count down.'}
                    active={options.descending}
                    onClick={() => patch({ descending: !options.descending })}
                  />
                  <Select hint="Which layer gets the first number" value={options.order} options={ORDERS} onChange={(order) => patch({ order })} />
                </div>
              )}
            </>
          )}

          {options.mode === 'replace' && (
            <div class="k-stack">
              <div class="k-line">
                <Field icon="search" mono value={options.find} placeholder={options.regex ? 'Find, as a regular expression' : 'Find'} onInput={(find) => patch({ find })} />
                <IconButton icon="case" label="Match case" active={options.matchCase} onClick={() => patch({ matchCase: !options.matchCase })} />
                <IconButton icon="regex" label="Regular expression" active={options.regex} onClick={() => patch({ regex: !options.regex })} />
              </div>
              <Field icon="replace" mono value={options.replace} placeholder={options.regex ? 'Replace with. $1 is the first group.' : 'Replace with'} onInput={(replace) => patch({ replace })} />
            </div>
          )}

          {options.mode === 'case' && (
            <>
              <Chips value={options.caseStyle} options={CASES} onChange={(caseStyle) => patch({ caseStyle })} />
              <div class="k-line">
                <Checkbox checked={options.keepSlashes} onChange={(keepSlashes) => patch({ keepSlashes })}>
                  Keep slashes
                </Checkbox>
                <Checkbox checked={options.stripNumbers} onChange={(stripNumbers) => patch({ stripNumbers })}>
                  Drop end numbers
                </Checkbox>
                <Checkbox checked={options.trim} onChange={(trim) => patch({ trim })}>
                  Trim spaces
                </Checkbox>
              </div>
            </>
          )}

          {plan && plan.error && <Notice kind="warn">{plan.error}</Notice>}
          {plan && plan.empty > 0 && <Notice kind="warn">{countOf(plan.empty, 'name')} would be empty. Those layers keep their name.</Notice>}
          {plan && plan.kept > 0 && <Notice>{countOf(plan.kept, 'name')} with letters outside A to Z keep their case, so no letter is lost.</Notice>}
          {read && read.insideInstance > 0 && <Notice>{countOf(read.insideInstance, 'layer')} skipped: inside an instance, names belong to the main component.</Notice>}
          {busy && <Progress value={progress} />}
        </div>

        {shown.map((row) => (
          <Row
            key={row.id}
            lead={<LayerTile type={types[row.id] ?? ''} />}
            title={row.changed ? row.to : <span class="k-muted">{row.to}</span>}
            sub={row.changed ? `was ${row.from}` : undefined}
            trail={row.changed ? undefined : <Badge>Same</Badge>}
            hint={row.changed ? `${row.from} becomes ${row.to}` : `${row.from} keeps its name`}
          />
        ))}
        {total > shown.length && (
          <div class="k-pad">
            <span class="k-muted">And {countOf(total - shown.length, 'more layer')}, renamed the same way.</span>
          </div>
        )}
      </Body>
      <Footer meta={`${countOf(total, 'layer')} selected`}>
        <Button variant="primary" disabled={busy || !plan || plan.changed === 0 || plan.error !== ''} onClick={apply}>
          Rename {plan ? plan.changed : ''}
        </Button>
      </Footer>
    </>
  );
}
