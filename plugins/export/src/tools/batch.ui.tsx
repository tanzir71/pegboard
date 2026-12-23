// Batch export, UI side: one row per layer with the files it becomes, sizes and formats as chips you toggle.
// Every file name is planned first, so the panel shows exactly what the zip will hold.
import { Badge, Body, Button, Chip, CodeBlock, Field, Footer, Icon, IconButton, Notice, Progress, PropertyRow, Row, Segmented, Select, Slider, Thumb, Toggle, useBoot, useStored, useToast, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { SaveSheet } from '../components/SaveSheet';
import { NoFrames, ScopeBar } from '../components/ScopeBar';
import { TOKENS, fileBase, treeText, unknownTokens, type BatchFormat, type NameCase, type PlannedFile } from '../lib/paths';
import { nameList } from '../lib/saved';
import { scaleLabel } from '../lib/scale';
import { nextFrame } from '../ui/canvas';
import { useEditing, useFrameSet } from '../ui/frameset';
import { useTask } from '../ui/hooks';
import { BATCH_DEFAULTS, batchChoice, batchOptions, planBatch, runBatch, type BatchOptions, type BatchProblem } from '../ui/jobs/batch';
import { sizeOf } from '../ui/jobs/job';
import { BATCH_FORMATS, BATCH_SCALES, presetOf, toggled, type BatchChoice, type BatchPreset } from '../ui/logic';
import { useThumbs } from '../ui/thumbs';
import { saveAll } from '../ui/zip';

const PRESET_OPTIONS: ReadonlyArray<Option<BatchPreset>> = [
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
  { value: 'web', label: 'Web' },
  { value: 'custom', label: 'Custom' },
];
const FORMAT_NAME: Record<BatchFormat, string> = { png: 'PNG', jpg: 'JPG', webp: 'WebP', svg: 'SVG', pdf: 'PDF' };
const CASE_OPTIONS: ReadonlyArray<Option<NameCase>> = [
  { value: 'keep', label: 'As named' },
  { value: 'kebab', label: 'kebab-case' },
  { value: 'snake', label: 'snake_case' },
  { value: 'camel', label: 'camelCase' },
  { value: 'pascal', label: 'PascalCase' },
];
const TOKEN_HINT: Record<(typeof TOKENS)[number], string> = {
  name: 'The layer name',
  n: 'Its place in the list, such as 01',
  scale: 'The scale, such as 2x',
  w: 'Width in px',
  h: 'Height in px',
  page: 'The page name',
  section: 'The section the layer is in, if any',
  file: 'The Figma file',
  date: 'Today, such as 2026-12-23',
};

export function Batch() {
  const toast = useToast();
  const boot = useBoot();
  const editing = useEditing();
  const [stored, setStored] = useStored<Partial<BatchOptions>>('batch.settings', BATCH_DEFAULTS);
  // A saved export that is being edited keeps its settings to itself.
  const [edited, setEdited] = useState(() => batchOptions(editing ? editing.options : null));
  const options = useMemo(() => (editing ? edited : batchOptions(stored)), [edited, stored]);
  const task = useTask();
  const { busy } = task.state;
  const frames = useFrameSet('render', { variants: true, hold: busy });
  const [failed, setFailed] = useState<BatchProblem[]>([]);
  const [showFiles, setShowFiles] = useState(false);
  const [naming, setNaming] = useState(false);
  const [saving, setSaving] = useState(false);

  const { list, picked, error } = frames;
  const layers = frames.pages;
  const thumbs = useThumbs(layers);
  const patch = (next: Partial<BatchOptions>) => (editing ? setEdited : setStored)({ ...options, ...next } as BatchOptions);
  const choice = batchChoice(options);
  /** A changed chip can turn a platform set into a mix of your own, or the other way round. */
  const setChoice = (next: BatchChoice) => {
    const preset = presetOf(next);
    patch(preset === 'custom' ? { preset, custom: next } : { preset });
  };
  const android = choice.naming === 'android';
  const slashes = layers.some((l) => l.name.indexOf('/') !== -1);

  const plan = useMemo(() => planBatch(picked, options, boot.fileName), [picked, options]);
  // Failures belong to the files of the last run. Another plan has other files.
  useEffect(() => setFailed([]), [plan]);
  const filesOf = new Map<string, PlannedFile[]>();
  for (const file of plan.files) filesOf.set(file.layerId, (filesOf.get(file.layerId) || []).concat(file));

  const unknown = unknownTokens(options.pattern);
  const lossy = choice.formats.indexOf('jpg') !== -1 || choice.formats.indexOf('webp') !== -1;
  // The second file of the first layer shows the size in its name. The first often has none.
  const example = plan.files[1] && plan.files[1].layerId === plan.files[0].layerId ? plan.files[1] : plan.files[0];

  const run = async () => {
    if (busy || plan.files.length === 0) return;
    setFailed([]);
    task.start(plan.files.length, 'Looking at the layers');
    try {
      const { layers: now, lost } = await frames.again();
      const result = await runBatch({ layers: now, options, fileName: boot.fileName, run: 1, steps: task });
      setFailed(result.problems);
      if (task.stopped()) return;
      if (result.files.length === 0) {
        toast('Nothing could be exported.', true);
        return;
      }
      await nextFrame();
      saveAll(`${fileBase(boot.fileName, 'export')}.zip`, result.files);
      const missing = lost.length > 0 ? `, without ${nameList(lost)}: deleted or hidden` : '';
      toast(`Saved ${pluralize(result.files.length, 'file')}, ${formatBytes(sizeOf(result.files))}${missing}`, missing !== '');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      task.finish();
    }
  };

  const scope = (
    <div class="export-top">
      <ScopeBar frames={frames} locked={task.state.busy} />
    </div>
  );
  if (list && layers.length === 0 && !busy) {
    return (
      <>
        {scope}
        <NoFrames frames={frames} title="Select layers to export" hint="Pick frames, components, icons or a whole section. Each is exported in every size and format you tick." />
      </>
    );
  }

  const count = plan.files.length;
  const meta = task.state.busy
    ? `${task.state.done + 1} of ${task.state.total} · ${task.state.label}`
    : picked.length === 0
      ? 'Nothing ticked'
      : count === 0
        ? 'Pick a size and a format'
        : `${pluralize(picked.length, 'layer')} · ${pluralize(count / picked.length, 'file')} each`;

  return (
    <>
      {scope}
      <Body>
        <Segmented value={options.preset} options={PRESET_OPTIONS} onChange={(preset) => patch({ preset })} />
        <div class="k-stack">
          <div class="export-chips">
            <span class="k-label">Sizes</span>
            {BATCH_SCALES.map((scale) => (
              <Chip key={scale} selected={choice.scales.indexOf(scale) !== -1} onClick={() => setChoice({ ...choice, scales: toggled(choice.scales, scale, BATCH_SCALES) })}>
                {scaleLabel(scale)}
              </Chip>
            ))}
          </div>
          <div class="export-chips">
            <span class="k-label">Formats</span>
            {BATCH_FORMATS.map((format) => (
              <Chip key={format} selected={choice.formats.indexOf(format) !== -1} onClick={() => setChoice({ ...choice, formats: toggled(choice.formats, format, BATCH_FORMATS) })}>
                {FORMAT_NAME[format]}
              </Chip>
            ))}
          </div>
        </div>
        <div class="export-group is-tight">
          <PropertyRow label="File name">
            <div class="k-grow" onFocusIn={() => setNaming(true)}>
              <Field value={options.pattern} mono placeholder="{name}" onInput={(pattern) => patch({ pattern })} />
            </div>
            {!android && (
              <div class="export-case">
                <Select hint="Letter case of file names" value={options.nameCase} options={CASE_OPTIONS} onChange={(nameCase) => patch({ nameCase })} />
              </div>
            )}
          </PropertyRow>
          {naming && (
            <div class="export-chips is-indented">
              {TOKENS.map((token) => (
                <Chip key={token} title={TOKEN_HINT[token]} onClick={() => patch({ pattern: `${options.pattern}{${token}}` })}>
                  {`{${token}}`}
                </Chip>
              ))}
            </div>
          )}
          {example && (
            <span class="export-example" title={example.path}>
              <Icon name="file-image" size={12} />
              <span class="k-clip">{example.path}</span>
            </span>
          )}
          {slashes && !android && <Toggle label="Slashes in layer names make folders" checked={options.folders} onChange={(folders) => patch({ folders })} />}
          {lossy && <Slider label="Quality" value={options.quality} min={30} max={100} onInput={(quality) => patch({ quality })} />}
        </div>
        {task.state.busy && <Progress value={task.progress} />}
        {error && <Notice kind="warn">{error}</Notice>}
        {unknown.length > 0 && (
          <Notice kind="warn">
            {unknown.length === 1 ? 'This token is' : 'These tokens are'} not known and stay as typed: {unknown.join(' ')}
          </Notice>
        )}
        <div class="export-list is-ruled">
          <Row
            compact
            title={`${picked.length} of ${pluralize(layers.length, 'layer')}`}
            checked={picked.length === layers.length}
            onCheck={(on) => frames.setAllOut(!on)}
            trail={<IconButton icon="list" label={showFiles ? 'Show layers' : 'Show every file in the zip'} active={showFiles} onClick={() => setShowFiles(!showFiles)} />}
          />
          {showFiles ? (
            <div class="export-inset">
              <CodeBlock plain code={count > 0 ? treeText(plan.files.map((f) => f.path)) : 'No files yet'} />
            </div>
          ) : (
            layers.map((layer) => {
              const files = filesOf.get(layer.id) || [];
              const problem = failed.find((p) => p.layerId === layer.id);
              const first = files[0];
              const sub = problem ? problem.text : first ? `${files.length > 1 ? `${files.length} files \u00b7 ` : ''}${first.path}` : 'Not exported';
              return (
                <Row
                  key={layer.id}
                  lead={<Thumb src={thumbs[layer.id]} icon="image" size={32} bordered />}
                  title={layer.name}
                  sub={sub}
                  hint={problem ? problem.text : files.map((f) => `${f.path} (${f.width} \u00d7 ${f.height})`).join('\n')}
                  trail={
                    problem ? (
                      <Badge kind="fail">Failed</Badge>
                    ) : files.some((f) => f.capped) ? (
                      <Badge kind="warn">Scaled down</Badge>
                    ) : (
                      <span class="k-data">
                        {Math.round(layer.width)} {'\u00d7'} {Math.round(layer.height)}
                      </span>
                    )
                  }
                  checked={!frames.isOut(layer.id)}
                  onCheck={(on) => frames.setOut(layer.id, !on)}
                />
              );
            })
          )}
        </div>
        {failed.length > 0 && (
          <Notice kind="warn">
            {pluralize(failed.length, 'file')} could not be exported and {failed.length === 1 ? 'is' : 'are'} not in the zip.
          </Notice>
        )}
        {plan.capped > 0 && <Notice kind="warn">{pluralize(plan.capped, 'file')} would be larger than most apps can open (16,384 px a side or 120 million pixels), so {plan.capped === 1 ? 'its' : 'their'} scale is lowered.</Notice>}
        {plan.renamedLayers > 0 && <Notice>{pluralize(plan.renamedLayers, 'layer')} would write over another, so a number is added to its files.</Notice>}
        {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        {list && list.p3 && <Notice>This file uses Display P3. PNG, JPG and WebP files are converted to sRGB.</Notice>}
      </Body>
      {saving ? (
        <SaveSheet frames={frames} tool="batch" options={options} suggestion={`${boot.fileName} ${options.preset === 'custom' ? 'files' : { ios: 'iOS', android: 'Android', web: 'web' }[options.preset]}`} onClose={() => setSaving(false)} />
      ) : (
        <Footer meta={meta}>
          {task.state.busy ? <Button onClick={task.stop}>Stop</Button> : <Button icon="save" title="Keeps the layers, sizes, formats and names, to run again from Saved exports" disabled={count === 0} onClick={() => setSaving(true)}>{editing ? 'Update' : 'Save setup'}</Button>}
          <Button variant="primary" disabled={task.state.busy || count === 0} onClick={run}>
            {count === 0 ? 'Export' : `Export ${pluralize(count, 'file')}`}
          </Button>
        </Footer>
      )}
    </>
  );
}
