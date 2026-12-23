// Rename, UI side: what can be renamed as rows showing their new names, worked out here, and one call to apply them.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Checkbox, Chip, Empty, Field, Footer, IconButton, Notice, Progress, Row, SearchField, Segmented, Select, Swatch, Tabs, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { client } from '../client';
import { LayerTile } from '../components/LayerTile';
import { LongList } from '../components/LongList';
import { MiniField } from '../components/MiniField';
import { PatternField, type PatternToken } from '../components/PatternField';
import { countOf, dots, formatCount, typeLabel } from '../lib/labels';
import { DEFAULT_RENAME, RECIPES, UNIQUE_SUBJECTS, contentNeeds, planRename, usesNumbers, willRename, type CaseStyle, type RenameLayer, type RenameMode, type RenameOptions, type RenameOrder, type RenameRecipe, type RenameSubject } from '../lib/rename';
import type { RenameRead } from './rename.main';

const SUBJECTS: ReadonlyArray<Option<RenameSubject>> = [
  { value: 'layers', label: 'Layers' },
  { value: 'components', label: 'Components' },
  { value: 'properties', label: 'Properties' },
  { value: 'styles', label: 'Styles' },
  { value: 'variables', label: 'Variables' },
  { value: 'pages', label: 'Pages' },
];
const NOUN: Record<RenameSubject, [string, string]> = {
  layers: ['layer', 'layers'],
  components: ['component', 'components'],
  properties: ['name', 'names'],
  styles: ['style', 'styles'],
  variables: ['variable', 'variables'],
  pages: ['page', 'pages'],
};
const MODES: ReadonlyArray<Option<RenameMode>> = [
  { value: 'pattern', label: 'Pattern' },
  { value: 'replace', label: 'Find' },
  { value: 'case', label: 'Case' },
  { value: 'affix', label: 'Add, trim' },
];
const LAYER_TOKENS: ReadonlyArray<PatternToken> = [
  { label: '$name', insert: '$name', hint: 'The current name' },
  { label: '$nn', insert: '$nn', hint: 'A number. One n per digit: $n gives 1, $nn gives 01, $nnn gives 001' },
  { label: '$A', insert: '$A', hint: 'A letter: A, B, C, and AA after Z' },
  { label: '$parent', insert: '$parent', hint: 'The name of the layer it sits in' },
  { label: '$text', insert: '$text', hint: 'The first text inside the layer' },
  { label: '$main', insert: '$main', hint: 'The name of the main component, for an instance' },
  { label: '$type', insert: '$type', hint: 'The layer type, such as Frame or Text' },
  { label: '$w×$h', insert: '$w×$h', hint: 'Width and height, such as 320×240' },
  { label: '$color', insert: '$color', hint: 'The hex of its fill' },
];
const LIST_TOKENS: ReadonlyArray<PatternToken> = [
  LAYER_TOKENS[0],
  LAYER_TOKENS[1],
  LAYER_TOKENS[2],
  { label: '$parent', insert: '$parent', hint: 'The component, folder or collection it belongs to' },
  { label: '$type', insert: '$type', hint: 'What it is, such as Text style' },
];
const ORDERS: ReadonlyArray<Option<RenameOrder>> = [
  { value: 'rows', label: 'Top to bottom' },
  { value: 'columns', label: 'Left to right' },
  { value: 'layers', label: 'Layers panel' },
];
const CASES: ReadonlyArray<ChipOption<CaseStyle>> = [
  { value: 'title', label: 'Title Case' },
  { value: 'sentence', label: 'Sentence case' },
  { value: 'upper', label: 'UPPER CASE' },
  { value: 'lower', label: 'lower case' },
  { value: 'kebab', label: 'kebab-case' },
  { value: 'snake', label: 'snake_case' },
  { value: 'constant', label: 'CONSTANT_CASE' },
  { value: 'camel', label: 'camelCase' },
  { value: 'pascal', label: 'PascalCase' },
];
// Layers open on a pattern that shows what tokens do: each one named after its parent, with a number.
// Styles, variables and the rest already have names worth keeping, so they open on tidying the case.
const START: RenameOptions = { ...DEFAULT_RENAME, pattern: '$parent / $nn' };
const START_CASE: RenameOptions = { ...DEFAULT_RENAME, mode: 'case', caseStyle: 'title' };
const START_FOR: Record<RenameSubject, RenameOptions> = {
  layers: START,
  components: START_CASE,
  properties: START_CASE,
  styles: START_CASE,
  variables: { ...START_CASE, caseStyle: 'kebab' },
  pages: START_CASE,
};
const EMPTY_HINT: Record<RenameSubject, [string, string]> = {
  layers: ['Select the layers to rename', 'They are renamed in the order you choose, and one undo brings the old names back.'],
  components: ['No components here', 'Main components and component sets are listed. Look in the whole file, or make a component first.'],
  properties: ['No component properties here', 'Text, show/hide, swap and variant properties of main components are listed.'],
  styles: ['This file has no styles of its own', 'Styles from a library are renamed in the library’s file.'],
  variables: ['This file has no variables of its own', 'Variables from a library are renamed in the library’s file.'],
  pages: ['No pages to rename', ''],
};
const FLAG: Record<'twin' | 'taken' | 'invalid', [string, string]> = {
  twin: ['Twice', 'Another row gets the same name'],
  taken: ['Taken', 'Something here already has this name'],
  invalid: ['Not allowed', 'Figma does not accept this name'],
};

type Place = 'near' | 'far';

export function Rename() {
  const sel = useSelection();
  const toast = useToast();
  const [subject, setSubject] = useStored<RenameSubject>('rename.subject', 'layers');
  const [stored, setStored] = useStored<RenameOptions>('rename.options', START);
  const [others, setOthers] = useStored<Partial<Record<RenameSubject, RenameOptions>>>('rename.others', {});
  const [recipes, setRecipes] = useStored<RenameRecipe[]>('rename.recipes', []);
  const [place, setPlace] = useStored<Place>('rename.place', 'near');
  const options: RenameOptions = { ...START_FOR[subject], ...(subject === 'layers' ? stored : others[subject]) };
  const patch = (next: Partial<RenameOptions>) => {
    if (subject === 'layers') setStored({ ...options, ...next });
    else setOthers({ ...others, [subject]: { ...options, ...next } });
  };

  const [read, setRead] = useState<{ subject: RenameSubject; result: RenameRead } | null>(null);
  const [skip, setSkip] = useState<Record<string, true>>({});
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [showRecipes, setShowRecipes] = useState(false);
  const [recipeName, setRecipeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const onLayers = subject === 'layers';
  const placed = subject === 'components' || subject === 'properties';
  // The recipes show what each of them would make of the first layers, so they need everything.
  const needs = showRecipes ? { text: true, main: true, color: true } : contentNeeds(options);
  const request = {
    subject,
    scope: placed && place === 'far' ? ('file' as const) : ('page' as const),
    deep: onLayers && place === 'far',
    needs: onLayers || subject === 'components' ? needs : undefined,
  };
  const load = () => client.call('rename.read', request).then((result) => ({ subject, result }));

  // The selection is the scope for layers, so read it again whenever it changes.
  useEffect(() => {
    let alive = true;
    load().then(
      (next) => alive && setRead(next),
      (err: Error) => alive && toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [onLayers ? sel : null, JSON.stringify(request)]);
  useEffect(() => {
    setSkip({});
    setKind('');
    setQuery('');
    setOnlyFlagged(false);
  }, [subject, place, onLayers ? sel : null]);
  useEffect(() => client.on<{ done: number; total: number }>('rename.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 0)), []);

  const layers: RenameLayer[] = read && read.subject === subject ? read.result.layers : [];
  const loaded = !!read && read.subject === subject;
  const inside = loaded && read ? read.result.insideInstance : 0;
  const byId = useMemo(() => {
    const map: Record<string, RenameLayer> = {};
    for (const layer of layers) map[layer.id] = layer;
    return map;
  }, [read, subject]);

  // Variables are told apart by their collection, everything else by its type.
  const kindOf = (layer: RenameLayer) => (subject === 'variables' ? layer.parent : typeLabel(layer.type));
  const kinds = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const layer of layers) counts[kindOf(layer)] = (counts[kindOf(layer)] || 0) + 1;
    return Object.keys(counts).map((name) => ({ value: name, label: `${name} · ${formatCount(counts[name])}` }));
  }, [read, subject]);

  // What a search or a kind leaves out is not renamed, but its names still count as taken.
  const hidden = useMemo(() => {
    const out = new Set<string>();
    const wanted = query.trim().toLowerCase();
    for (const layer of layers) if ((kind !== '' && kindOf(layer) !== kind) || (wanted !== '' && layer.name.toLowerCase().indexOf(wanted) === -1)) out.add(layer.id);
    return out;
  }, [read, subject, kind, query]);
  const unique = UNIQUE_SUBJECTS[subject];
  const plan = useMemo(() => {
    const out = new Set<string>(hidden);
    for (const id of Object.keys(skip)) out.add(id);
    return loaded ? planRename(layers, options, { skip: out, unique }) : null;
  }, [read, subject, hidden, skip, JSON.stringify(options)]);
  const visible = plan ? plan.rows.filter((row) => !hidden.has(row.id)) : [];
  const flagged = visible.filter((row) => row.flag);
  const rows = onlyFlagged && flagged.length > 0 ? flagged : visible;
  const parents = useMemo(() => new Set(layers.map((l) => l.group || l.parent)).size, [read, subject]);

  const apply = async () => {
    if (!plan) return;
    const items = plan.rows.filter((row) => willRename(row, unique)).map((row) => ({ id: row.id, name: row.to }));
    setBusy(true);
    setProgress(0);
    try {
      const done = await client.call('rename.apply', { items, subject });
      toast(dots([`Renamed ${countOf(done.renamed, ...NOUN[subject])}`, done.gone > 0 && `${done.gone} no longer exist`, done.skipped > 0 && `${done.skipped} skipped`]), done.renamed === 0);
      setSkip({});
      setRead(await load());
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const tabs = <Tabs value={subject} tabs={SUBJECTS} onChange={setSubject} />;

  // ------------------------------------------------------------------------------ recipes
  if (showRecipes) {
    const sample = layers.slice(0, 40);
    const example = (recipe: RenameRecipe): string => {
      const result = planRename(sample, { ...START_FOR[subject], ...recipe.options });
      const row = result.rows.filter((r) => r.changed)[0];
      return row ? `${row.from.trim()} → ${row.to}` : 'Changes nothing here';
    };
    const use = (recipe: RenameRecipe) => {
      patch(recipe.options);
      setShowRecipes(false);
    };
    const name = recipeName.trim();
    const save = () => {
      const { order: _order, ...kept } = options;
      setRecipes([{ name, options: kept }, ...recipes.filter((r) => r.name !== name)]);
      setRecipeName('');
      toast(`Saved “${name}”`);
    };
    return (
      <>
        {tabs}
        <Body flush>
          <div class="k-pad">
            <div class="k-line">
              <IconButton icon="arrow-left" label="Back to the names" onClick={() => setShowRecipes(false)} />
              <Field value={recipeName} placeholder="Name the current settings" onInput={setRecipeName} />
              <Button disabled={name === ''} onClick={save}>
                Save
              </Button>
            </div>
          </div>
          {recipes.map((recipe) => (
            <Row
              key={`own ${recipe.name}`}
              title={recipe.name}
              sub={example(recipe)}
              trail={<IconButton icon="trash" size="s" label={`Delete ${recipe.name}`} onClick={() => setRecipes(recipes.filter((r) => r !== recipe))} />}
              onClick={() => use(recipe)}
            />
          ))}
          {RECIPES.map((recipe) => (
            <Row key={recipe.name} title={recipe.name} sub={example(recipe)} onClick={() => use(recipe)} />
          ))}
        </Body>
      </>
    );
  }

  const placeOptions: ReadonlyArray<Option<Place>> = onLayers
    ? [
        { value: 'near', label: 'Selected' },
        { value: 'far', label: 'And inside' },
      ]
    : [
        { value: 'near', label: 'This page' },
        { value: 'far', label: 'Whole file' },
      ];

  if (loaded && layers.length === 0) {
    const [title, hint] = EMPTY_HINT[subject];
    return (
      <>
        {tabs}
        <Body>
          <Empty icon={onLayers ? 'layers' : 'component'} title={title} hint={inside > 0 ? `${countOf(inside, 'selected layer')} sit inside an instance, where names belong to the main component. Select layers outside instances.` : hint}>
            {placed && place === 'near' && <Button onClick={() => setPlace('far')}>Look in the whole file</Button>}
          </Empty>
        </Body>
      </>
    );
  }

  return (
    <>
      {tabs}
      <Body flush>
        <div class="k-pad">
          <div class="k-line">
            <Segmented value={options.mode} options={MODES} onChange={(mode) => patch({ mode })} />
            <IconButton icon="bookmark" label="Recipes: ready-made and saved settings" onClick={() => setShowRecipes(true)} />
          </div>

          {options.mode === 'pattern' && (
            <>
              <PatternField value={options.pattern} hint="Name pattern" placeholder="Card / $nn" tokens={onLayers || subject === 'components' ? LAYER_TOKENS : LIST_TOKENS} onInput={(pattern) => patch({ pattern })} />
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
                  {(onLayers || subject === 'components') && <Select hint="Which layer gets the first number" value={options.order} options={ORDERS} onChange={(order) => patch({ order })} />}
                </div>
              )}
              {usesNumbers(options.pattern) && parents > 1 && (
                <Checkbox checked={options.restart} onChange={(restart) => patch({ restart })}>
                  Start again in each parent
                </Checkbox>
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
              <div class="k-chips">
                {CASES.map((c) => (
                  <Chip key={c.value} selected={options.caseStyle === c.value} title={options.caseStyle === c.value ? 'Click again to keep the case' : undefined} onClick={() => patch({ caseStyle: options.caseStyle === c.value ? 'none' : c.value })}>
                    {c.label}
                  </Chip>
                ))}
              </div>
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

          {options.mode === 'affix' && (
            <>
              <div class="k-line">
                <Field mono value={options.prefix} placeholder="Before the name" onInput={(prefix) => patch({ prefix })} />
                <Field mono value={options.suffix} placeholder="After the name" onInput={(suffix) => patch({ suffix })} />
              </div>
              <div class="k-line">
                <MiniField prefix="Cut start" hint="Characters to remove from the start" width={108} value={options.cutStart} min={0} max={200} onInput={(n) => patch({ cutStart: Math.round(n) })} />
                <MiniField prefix="Cut end" hint="Characters to remove from the end" width={104} value={options.cutEnd} min={0} max={200} onInput={(n) => patch({ cutEnd: Math.round(n) })} />
                <Checkbox checked={options.trim} onChange={(trim) => patch({ trim })}>
                  Trim spaces
                </Checkbox>
              </div>
            </>
          )}

          {plan && plan.error && <Notice kind="warn">{plan.error}</Notice>}
          {plan && plan.empty > 0 && <Notice kind="warn">{countOf(plan.empty, 'name')} would be empty and stay as they are.</Notice>}
          {plan && plan.kept > 0 && <Notice>{countOf(plan.kept, 'name')} with letters outside A to Z keep their case, so no letter is lost.</Notice>}
          {inside > 0 && <Notice>{countOf(inside, 'layer')} skipped: inside an instance, names belong to the main component.</Notice>}
          {busy && <Progress value={progress} />}
        </div>

        <div class="tidy-filter">
          {(onLayers || placed) && <Select hint="Where to look" value={place} options={placeOptions} onChange={setPlace} />}
          {kinds.length > 1 && <Select hint="What to rename" value={kind} options={[{ value: '', label: subject === 'variables' ? 'All collections' : 'All types' }, ...kinds]} onChange={setKind} />}
          {(!onLayers || layers.length > 8) && <SearchField value={query} onInput={setQuery} placeholder="Search" />}
        </div>
        {flagged.length > 0 && (
          <button type="button" class="tidy-flagline" aria-pressed={onlyFlagged} onClick={() => setOnlyFlagged(!onlyFlagged)}>
            <Badge kind={unique ? 'fail' : 'warn'}>{formatCount(flagged.length)}</Badge>
            <span class="k-grow">{unique ? 'clash, and keep their name' : 'would share a name'}</span>
            <span class="k-muted">{onlyFlagged ? 'Show all' : 'Show these'}</span>
          </button>
        )}

        <LongList
          items={rows}
          rowHeight={44}
          render={(row) => {
            const layer = byId[row.id];
            const out = !!skip[row.id];
            return (
              <Row
                key={row.id}
                checked={!out}
                onCheck={(on) => {
                  const next = { ...skip };
                  if (on) delete next[row.id];
                  else next[row.id] = true;
                  setSkip(next);
                }}
                lead={layer && layer.swatch ? <Swatch color={layer.swatch} size={28} /> : <LayerTile type={layer ? layer.type : ''} />}
                title={row.changed ? row.to : <span class="k-muted">{row.to}</span>}
                sub={row.changed ? `was ${row.from}` : !onLayers && layer ? layer.parent : undefined}
                trail={row.flag ? <Badge kind={row.flag === 'twin' && !unique ? 'warn' : unique || row.flag === 'invalid' ? 'fail' : 'warn'}>{FLAG[row.flag][0]}</Badge> : row.changed ? undefined : <Badge>{out ? 'Left out' : 'Same'}</Badge>}
                hint={row.flag ? FLAG[row.flag][1] : row.changed ? `${row.from} becomes ${row.to}` : `${row.from} keeps its name`}
              />
            );
          }}
        />
        {loaded && rows.length === 0 && (
          <div class="k-pad">
            <span class="k-muted">Nothing here is called “{query.trim()}”.</span>
          </div>
        )}
      </Body>
      <Footer meta={loaded ? dots([countOf(visible.length, ...NOUN[subject]), visible.length - (plan ? plan.changed : 0) > 0 && `${formatCount(visible.length - (plan ? plan.changed : 0))} stay`]) : 'Reading names'}>
        <Button variant="primary" disabled={busy || !plan || plan.changed === 0 || plan.error !== ''} onClick={apply}>
          Rename {plan ? formatCount(plan.changed) : ''}
        </Button>
      </Footer>
    </>
  );
}
