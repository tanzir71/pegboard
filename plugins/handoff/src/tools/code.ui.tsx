// Code, UI side: the selected layer as it comes out in the browser, laid against the layer itself, then its code as
// HTML, Tailwind, React, Vue or Svelte, and the variables it stands on.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Chips, CodeBlock, Empty, Footer, Icon, IconButton, Notice, Progress, Row, SectionHeader, Segmented, Select, Swatch, saveZip, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { CodeStage } from '../components/CodeStage';
import { LayerCard, sizeText, useCopy } from '../components/parts';
import { variablesUsed } from '../components/usage';
import { DEFAULT_CODE_OPTIONS, generateCode, joinFiles, previewDocument, usesTailwind, type CodeFile, type CodeOptions, type CodeTarget } from '../lib/codegen';
import { variableName } from '../lib/css';
import { pngDataUrl } from '../lib/email';
import { picturesIn } from '../lib/markup';
import { fileStem, type ClassNaming } from '../lib/names';
import { placePictures, shortenDataUrls, type CodeAssets } from '../lib/pictures';
import { assetFolder, projectFiles } from '../lib/project';
import { eachNode } from '../lib/snapshot';
import { collectColours, collectTextStyles } from '../lib/specs';
import type { SelectionSnapshot } from './snapshot.main';

const TARGETS: ReadonlyArray<Option<CodeTarget>> = [
  { value: 'html', label: 'HTML' },
  { value: 'tailwind', label: 'Tailwind' },
  { value: 'react', label: 'React' },
  { value: 'vue', label: 'Vue' },
  { value: 'svelte', label: 'Svelte' },
];
const UNITS: ReadonlyArray<Option<'px' | 'rem'>> = [
  { value: 'px', label: 'px' },
  { value: 'rem', label: 'rem' },
];
const NAMING: ReadonlyArray<Option<ClassNaming>> = [
  { value: 'layers', label: 'By name' },
  { value: 'type', label: 'By type' },
];
const VALUES: ReadonlyArray<Option<'variables' | 'raw'>> = [
  { value: 'variables', label: 'Variables' },
  { value: 'raw', label: 'Raw values' },
];
const IMAGES: ReadonlyArray<Option<CodeOptions['images']>> = [
  { value: 'files', label: 'Image files' },
  { value: 'inline', label: 'Data URLs' },
];
const ALL = '*';
/** The panel shows this many lines. Copy and Download always have all of them. */
const MAX_LINES = 400;
const NARROW = { width: 360, height: 600 };
const WIDE = { width: 880, height: 640 };

const isStyles = (file: CodeFile) => /\.css$/.test(file.name);
const linesOf = (text: string) => text.trimEnd().split('\n');
const NO_ASSETS: CodeAssets = { art: [], images: [], layer: null, failed: 0 };

function preview(text: string): string {
  const lines = linesOf(shortenDataUrls(text));
  return lines.length > MAX_LINES ? `${lines.slice(0, MAX_LINES).join('\n')}\n… ${lines.length - MAX_LINES} more lines in the copy and the download` : lines.join('\n');
}

/** Bytes arrive as a typed array from Figma and as a plain list of numbers in the preview. */
const bytesOf = (bytes: Uint8Array) => (bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayLike<number>));

export function Code() {
  const toast = useToast();
  const copy = useCopy();
  const selection = useSelection();
  const [target, setTarget] = useStored<CodeTarget>('code.target', 'html');
  const [stored, setOptions] = useStored<CodeOptions>('code.options', DEFAULT_CODE_OPTIONS);
  // Settings saved before pictures could be chosen have no value for it.
  const options = useMemo(() => ({ ...DEFAULT_CODE_OPTIONS, ...stored }), [stored]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [mode, setMode] = useState('');
  /** The file on show: a file name, ALL, or null for the one that opens first. */
  const [picked, setPicked] = useState<string | null>(null);
  const [read, setRead] = useState<SelectionSnapshot | null>(null);
  const [assets, setAssets] = useState<CodeAssets | null>(null);
  const [progress, setProgress] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => client.on<{ done: number; total: number }>('code.progress', (p) => setProgress(p.total > 0 ? p.done / p.total : 1)), []);
  useEffect(() => {
    let alive = true;
    setAssets(null);
    setProgress(0);
    client
      .call('code.read')
      .then((next) => {
        if (!alive) return null;
        setRead(next);
        setMode('');
        return next.snapshot ? client.call('code.assets', { id: next.snapshot.root.id, wanted: picturesIn(next.snapshot.root) }) : NO_ASSETS;
      })
      .then((next) => {
        if (!alive || !next) return;
        setAssets({ ...next, images: next.images.map((i) => ({ ...i, bytes: bytesOf(i.bytes) })), layer: next.layer ? { ...next.layer, bytes: bytesOf(next.layer.bytes) } : null });
      })
      .catch((err: Error) => {
        if (!alive) return;
        // The code can still be written, with a comment where each picture goes.
        setAssets(NO_ASSETS);
        toast(err.message, true);
      });
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  // The panel goes back to its own size when the tool closes.
  useEffect(() => {
    if (!wide) return;
    void client.call('resize', WIDE);
    return () => void client.call('resize', NARROW);
  }, [wide]);

  const snapshot = read ? read.snapshot : null;
  const placed = useMemo(() => (assets ? placePictures(assets, options.images === 'inline' ? null : assetFolder(target)) : null), [assets, options.images, target]);
  const inline = useMemo(() => (assets ? placePictures(assets, null).pictures : null), [assets]);
  const output = useMemo(() => (snapshot && placed ? generateCode(snapshot, target, options, placed.pictures) : null), [snapshot, target, options, placed]);
  const modes = useMemo(() => {
    const out: string[] = [];
    for (const v of (snapshot && snapshot.variables) || []) for (const m of v.modes) if (v.modes.length > 1 && out.indexOf(m.name) === -1) out.push(m.name);
    return out;
  }, [snapshot]);
  const doc = useMemo(() => (snapshot && inline ? previewDocument(snapshot, target, options, inline, 'transparent', mode.toLowerCase().replace(/[^a-z0-9]+/g, '-')) : ''), [snapshot, inline, target, options, mode]);
  const picture = useMemo(() => (assets && assets.layer && mode === '' ? { ...assets.layer, src: pngDataUrl(assets.layer.bytes) } : null), [assets, mode]);
  const variables = useMemo(() => (snapshot ? variablesUsed(snapshot.root) : []), [snapshot]);
  const colours = useMemo(() => (snapshot ? collectColours(snapshot.root) : []), [snapshot]);
  const textStyles = useMemo(() => (snapshot ? collectTextStyles(snapshot.root) : []), [snapshot]);
  const patch = (next: Partial<CodeOptions>) => setOptions({ ...options, ...next });

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!snapshot) {
    return (
      <Body>
        <Empty icon="code" title="Select a layer" hint="Pick a frame, a component or any other layer, and its code is written here." />
      </Body>
    );
  }

  const root = snapshot.root;
  const card = (
    <LayerCard type={root.type} name={root.name} sub={`${sizeText(root.width, root.height)} · ${pluralize(snapshot.count, 'layer')}`}>
      <IconButton icon="refresh" label="Read the layer again" onClick={() => setTick(tick + 1)} />
    </LayerCard>
  );
  if (!output || !assets || !placed) {
    return (
      <Body>
        {card}
        <Progress value={progress} />
      </Body>
    );
  }

  // A stylesheet holds the values a developer is after, so it opens first. A component opens on itself.
  const files = target === 'html' ? output.files.slice().sort((a, b) => Number(isStyles(b)) - Number(isStyles(a))) : output.files;
  const all = files.length > 1 && picked === ALL;
  const file = files.filter((f) => f.name === picked)[0] ?? files[0];
  const shown = all ? { name: `${files.length} files`, text: joinFiles(output.files) } : file;
  const allLabel = files.length === 2 ? 'Both' : 'All files';
  const tabs: Array<ChipOption<string>> = files.map((f) => ({ value: f.name, label: f.name })).concat([{ value: ALL, label: allLabel }]);
  const tailwind = usesTailwind(target, options);
  const styling: ReadonlyArray<Option<CodeOptions['reactStyling']>> = [
    { value: 'tailwind', label: 'Tailwind' },
    { value: 'module', label: target === 'react' ? 'CSS module' : 'Scoped CSS' },
  ];

  const notes: string[] = [];
  if (output.vectors > 0) notes.push(`${pluralize(output.vectors, 'vector')} could not be read. A comment marks the place.`);
  if (output.images > 0) notes.push(`${pluralize(output.images, 'picture')} could not be read. A comment marks the place.`);
  if (output.mixed > 0) notes.push(`${pluralize(output.mixed, 'layer')} with mixed values: the first value is used.`);
  if (snapshot.truncated) notes.push(`Only the first ${snapshot.count} layers were read.`);
  if (read.selected > 1) notes.push(`${read.selected} layers are selected. This is the first one.`);

  const download = () => {
    const fonts: string[] = [];
    eachNode(root, (node) => {
      if (node.text && fonts.indexOf(node.text.fontFamily) === -1) fonts.push(node.text.fontFamily);
    });
    const zip = projectFiles(root.name, target, options, output, options.images === 'inline' ? [] : placed.files, fonts);
    saveZip(`${fileStem(root.name)}-${target}.zip`, zip);
    toast(target === 'html' || target === 'tailwind' ? 'Saved. Open index.html from the ZIP.' : 'Saved. Run npm install, then npm run dev.');
  };

  const result = (
    <CodeStage doc={doc} width={root.width} height={root.height} picture={picture} maxHeight={wide ? 460 : 236} />
  );
  const source = (
    <div class="k-stack">
      <Segmented
        value={target}
        options={TARGETS}
        onChange={(next) => {
          setTarget(next);
          setPicked(null);
        }}
      />
      <div class="handoff-files">
        {files.length > 2 ? (
          <Select hint="File" value={all ? ALL : file.name} options={tabs} onChange={setPicked} />
        ) : files.length > 1 ? (
          <Chips value={all ? ALL : file.name} options={tabs} onChange={setPicked} />
        ) : (
          <span class="k-grow k-clip k-strong">{file.name}</span>
        )}
        <IconButton icon="sliders" label="Units, names, values and images" active={optionsOpen} onClick={() => setOptionsOpen(!optionsOpen)} />
        <IconButton icon="maximize" label={wide ? 'Back to the narrow panel' : 'Preview and code side by side'} active={wide} onClick={() => setWide(!wide)} />
      </div>
      {optionsOpen && (
        <div class="handoff-options">
          <Select hint="Units" value={options.units} options={UNITS} onChange={(units) => patch({ units })} />
          {target !== 'html' && target !== 'tailwind' && <Select hint="Styling" value={options.reactStyling} options={styling} onChange={(reactStyling) => patch({ reactStyling })} />}
          {!tailwind && <Select hint="Class names: from layer names or layer types" value={options.classNames} options={NAMING} onChange={(classNames) => patch({ classNames })} />}
          <Select hint="Write variables as custom properties, or their raw values" value={options.useVariables ? 'variables' : 'raw'} options={VALUES} onChange={(v) => patch({ useVariables: v === 'variables' })} />
          <Select hint="Pictures as files in the download, or inside the code" value={options.images} options={IMAGES} onChange={(images) => patch({ images })} />
          {modes.length > 1 && options.useVariables && <Select hint="Variable mode in the preview" value={mode} options={[{ value: '', label: 'Own mode' }, ...modes.map((m) => ({ value: m, label: m }))]} onChange={setMode} />}
        </div>
      )}
      <div class="handoff-code" key={shown.name}>
        <CodeBlock code={preview(shown.text)} />
      </div>
    </div>
  );

  return (
    <>
      <Body>
        {card}
        {wide ? (
          <div class="handoff-wide">
            {result}
            {source}
          </div>
        ) : (
          <>
            {result}
            {source}
          </>
        )}
        {output.components.length > 0 && (
          <div>
            <SectionHeader title="Components" meta={output.components.length} />
            {output.components.map((c) => (
              <Row key={c.name} compact lead={<Icon name="component" class="handoff-hash" />} title={c.name} trail={<span class="k-data">{`${pluralize(c.uses, 'use')} · ${c.props === 0 ? 'no props' : pluralize(c.props, 'prop')}`}</span>} />
            ))}
          </div>
        )}
        {variables.length > 0 && (
          <div>
            <SectionHeader title="Variables used" meta={variables.length} />
            {variables.map((v) => (
              <Row
                key={v.name}
                compact
                lead={v.swatch ? <Swatch color={v.swatch} /> : <Icon name="hash" class="handoff-hash" />}
                title={v.name}
                trail={<span class="k-data">{v.value}</span>}
                hint="Copy as a custom property"
                onClick={() => copy(`var(${variableName(v.name)})`, `var(${variableName(v.name)})`)}
              />
            ))}
          </div>
        )}
        {variables.length === 0 && colours.length > 0 && (
          <div>
            <SectionHeader title="Colours used" meta={colours.length} />
            {colours.map((c) => (
              <Row key={`${c.hex}${c.name}`} compact lead={<Swatch color={c.hex} />} title={c.name || c.hex} trail={<span class="k-data">{c.name ? c.hex : pluralize(c.count, 'use')}</span>} hint="Copy the colour" onClick={() => copy(c.hex, c.hex)} />
            ))}
          </div>
        )}
        {textStyles.length > 0 && (
          <div>
            <SectionHeader title={textStyles.some((t) => t.name !== '') ? 'Text styles used' : 'Text used'} meta={textStyles.length} />
            {textStyles.map((t) => (
              <Row key={`${t.name}${t.spec}`} compact lead={<Icon name="text" class="handoff-hash" />} title={t.name || t.spec} trail={<span class="k-data">{t.name ? t.spec : pluralize(t.count, 'layer')}</span>} hint="Copy the font values" onClick={() => copy(t.spec, t.spec)} />
            ))}
          </div>
        )}
        {notes.length > 0 && <Notice>{notes.join(' ')}</Notice>}
      </Body>
      <Footer meta={`${pluralize(linesOf(shown.text).length, 'line')} · ${pluralize(output.layers, 'layer')}`}>
        <Button onClick={download}>Download ZIP</Button>
        <Button variant="primary" onClick={() => copy(shown.text, shown.name)}>
          Copy
        </Button>
      </Footer>
    </>
  );
}
