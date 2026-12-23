// Code, UI side: the selected layer, its code as HTML and CSS, Tailwind or React, and the variables it stands on.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, Chips, CodeBlock, Empty, Footer, Icon, IconButton, Notice, Progress, Row, SectionHeader, Segmented, Select, Swatch, saveFiles, useSelection, useStored, useToast, type ChipOption, type Option } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { LayerCard, sizeText, useCopy } from '../components/parts';
import { variablesUsed } from '../components/usage';
import { DEFAULT_CODE_OPTIONS, generateCode, joinFiles, wrapDocument, type CodeFile, type CodeOptions, type CodeTarget } from '../lib/codegen';
import { variableName } from '../lib/css';
import { fileStem, type ClassNaming } from '../lib/names';
import { collectColours, collectTextStyles } from '../lib/specs';
import type { SelectionSnapshot } from './snapshot.main';

const TARGETS: ReadonlyArray<Option<CodeTarget>> = [
  { value: 'html', label: 'HTML + CSS' },
  { value: 'tailwind', label: 'Tailwind' },
  { value: 'react', label: 'React' },
];
const UNITS: ReadonlyArray<Option<'px' | 'rem'>> = [
  { value: 'px', label: 'px' },
  { value: 'rem', label: 'rem' },
];
const NAMING: ReadonlyArray<Option<ClassNaming>> = [
  { value: 'layers', label: 'By name' },
  { value: 'type', label: 'By type' },
];
const STYLING: ReadonlyArray<Option<CodeOptions['reactStyling']>> = [
  { value: 'tailwind', label: 'Tailwind' },
  { value: 'module', label: 'Module' },
];
const VALUES: ReadonlyArray<Option<'variables' | 'raw'>> = [
  { value: 'variables', label: 'Variables' },
  { value: 'raw', label: 'Raw values' },
];
const BOTH = '*';
/** The panel shows this many lines. Copy and Download always have all of them. */
const MAX_LINES = 400;

const isStyles = (file: CodeFile) => /\.css$/.test(file.name);
const linesOf = (text: string) => text.trimEnd().split('\n');

function preview(text: string): string {
  const lines = linesOf(text);
  return lines.length > MAX_LINES ? `${lines.slice(0, MAX_LINES).join('\n')}\n… ${lines.length - MAX_LINES} more lines in the copy and the download` : lines.join('\n');
}

export function Code() {
  const toast = useToast();
  const copy = useCopy();
  const selection = useSelection();
  const [target, setTarget] = useStored<CodeTarget>('code.target', 'html');
  const [options, setOptions] = useStored<CodeOptions>('code.options', DEFAULT_CODE_OPTIONS);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /** The file on show: a file name, BOTH, or null for the one that opens first. */
  const [picked, setPicked] = useState<string | null>(null);
  const [read, setRead] = useState<SelectionSnapshot | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    client.call('code.read').then(
      (next) => alive && setRead(next),
      (err: Error) => toast(err.message, true),
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  const snapshot = read ? read.snapshot : null;
  const output = useMemo(() => (snapshot ? generateCode(snapshot, target, options) : null), [snapshot, target, options]);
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
  if (!snapshot || !output) {
    return (
      <Body>
        <Empty icon="code" title="Select a layer" hint="Pick a frame, a component or any other layer, and its code is written here." />
      </Body>
    );
  }

  const root = snapshot.root;
  // A stylesheet holds the values a developer is after, so it opens first. A React component opens on itself.
  const files = target === 'html' ? output.files.slice().sort((a, b) => Number(isStyles(b)) - Number(isStyles(a))) : output.files;
  const both = files.length > 1 && picked === BOTH;
  const file = files.filter((f) => f.name === picked)[0] ?? files[0];
  const shown = both ? { name: `${files.length} files`, text: joinFiles(output.files) } : file;
  const tabs: Array<ChipOption<string>> = files.map((f) => ({ value: f.name, label: f.name })).concat([{ value: BOTH, label: 'Both' }]);
  const usesClasses = target === 'html' || (target === 'react' && options.reactStyling === 'module');

  const notes: string[] = [];
  if (output.vectors > 0) notes.push(`${pluralize(output.vectors, 'vector')} left as an empty box: export ${output.vectors === 1 ? 'it' : 'them'} as SVG.`);
  if (output.images > 0) notes.push(`${pluralize(output.images, 'image')} written as a grey box with a comment.`);
  if (output.mixed > 0) notes.push(`${pluralize(output.mixed, 'layer')} with mixed values: the first value is used.`);
  if (snapshot.truncated) notes.push(`Only the first ${snapshot.count} layers were read.`);
  if (read.selected > 1) notes.push(`${read.selected} layers are selected. This is the first one.`);

  const download = () => {
    let out: CodeFile[] = output.files;
    if (target === 'html') {
      // A whole page around the fragment, so the downloaded file opens on its own beside its stylesheet.
      const sheet = out.filter(isStyles)[0];
      out = out.map((f) => (/\.html$/.test(f.name) ? { name: f.name, text: wrapDocument(root.name, f.text, sheet ? sheet.name : null) } : f));
    }
    saveFiles(`${fileStem(root.name)}.zip`, out.map((f) => ({ name: f.name, data: f.text })));
    toast(out.length === 1 ? `Saved ${out[0].name}` : `Saved ${out.length} files as a zip`);
  };

  return (
    <>
      <Body>
        <LayerCard type={root.type} name={root.name} sub={`${sizeText(root.width, root.height)} · ${pluralize(snapshot.count, 'layer')}`}>
          <IconButton icon="refresh" label="Read the layer again" onClick={() => setTick(tick + 1)} />
        </LayerCard>
        <Segmented
          value={target}
          options={TARGETS}
          onChange={(next) => {
            setTarget(next);
            setPicked(null);
          }}
        />
        <div class="k-stack">
          <div class="handoff-files">
            {files.length > 1 ? <Chips value={both ? BOTH : file.name} options={tabs} onChange={setPicked} /> : <span class="k-grow k-clip k-strong">{file.name}</span>}
            <IconButton icon="sliders" label="Units, names and values" active={optionsOpen} onClick={() => setOptionsOpen(!optionsOpen)} />
          </div>
          {optionsOpen && (
            <div class="handoff-options">
              <Select hint="Units" value={options.units} options={UNITS} onChange={(units) => patch({ units })} />
              {target === 'react' && <Select hint="Styling: Tailwind classes or a CSS module" value={options.reactStyling} options={STYLING} onChange={(reactStyling) => patch({ reactStyling })} />}
              {usesClasses && <Select hint="Class names: from layer names or layer types" value={options.classNames} options={NAMING} onChange={(classNames) => patch({ classNames })} />}
              <Select hint="Write variables as custom properties, or their raw values" value={options.useVariables ? 'variables' : 'raw'} options={VALUES} onChange={(v) => patch({ useVariables: v === 'variables' })} />
            </div>
          )}
          <div class="handoff-code" key={shown.name}>
            <CodeBlock code={preview(shown.text)} />
          </div>
        </div>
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
        <Button onClick={download}>Download</Button>
        <Button variant="primary" onClick={() => copy(shown.text, shown.name)}>
          Copy
        </Button>
      </Footer>
    </>
  );
}
