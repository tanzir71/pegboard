// Batch export, UI side: one row per layer with the files it becomes, sizes and formats as chips you toggle.
// Every file name is planned first, so the panel shows exactly what the zip will hold.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Badge, Body, Button, Chip, CodeBlock, Empty, Field, Footer, Icon, IconButton, Notice, Progress, PropertyRow, Row, Segmented, Select, Slider, Thumb, Toggle, useBoot, useStored, useToast, type FileEntry, type Option } from '@ofp/kit';
import { formatBytes, pluralize } from '@ofp/shared';
import { client } from '../client';
import { TOKENS, fileBase, isRaster, planFiles, treeText, unknownTokens, type BatchFormat, type NameCase, type NameOptions, type PlannedFile } from '../lib/paths';
import { scaleLabel } from '../lib/scale';
import type { LayerList } from '../lib/types';
import { asBytes } from '../ui/bytes';
import { decode, encode, nextFrame, onWhite } from '../ui/canvas';
import { useOnSelection, usePicked, useTask } from '../ui/hooks';
import { BATCH_FORMATS, BATCH_PRESETS, BATCH_SCALES, nameOptionsFor, presetOf, toggled, variantsFor, type BatchChoice, type BatchPreset } from '../ui/logic';
import { useThumbs } from '../ui/thumbs';
import { saveAll } from '../ui/zip';

interface Options {
  preset: BatchPreset;
  /** The last mix put together by hand. */
  custom: BatchChoice;
  pattern: string;
  nameCase: NameCase;
  folders: boolean;
  /** JPG and WebP quality, 1 to 100. */
  quality: number;
}

const DEFAULTS: Options = { preset: 'ios', custom: { scales: [1, 2], formats: ['png'], naming: 'suffix' }, pattern: '{name}', nameCase: 'keep', folders: true, quality: 85 };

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
  scale: 'The scale, such as 2x',
  w: 'Width in px',
  h: 'Height in px',
  page: 'The page name',
};

const SANDBOX_FORMAT: Record<BatchFormat, 'PNG' | 'SVG' | 'PDF'> = { png: 'PNG', jpg: 'PNG', webp: 'PNG', svg: 'SVG', pdf: 'PDF' };

interface Problem {
  layerId: string;
  text: string;
}

export function Batch() {
  const toast = useToast();
  const boot = useBoot();
  const [options, setOptions] = useStored<Options>('batch.settings', DEFAULTS);
  const { value: list, error } = useOnSelection<LayerList>(() => client.call('batch.list'));
  const [failed, setFailed] = useState<Problem[]>([]);
  const [showFiles, setShowFiles] = useState(false);
  const [naming, setNaming] = useState(false);
  const task = useTask();

  const layers = list ? list.layers : [];
  const thumbs = useThumbs(layers);
  const picks = usePicked(layers.map((l) => l.id));
  const patch = (next: Partial<Options>) => setOptions({ ...options, ...next });
  const choice = options.preset === 'custom' ? options.custom : BATCH_PRESETS[options.preset];
  /** A changed chip can turn a platform set into a mix of your own, or the other way round. */
  const setChoice = (next: BatchChoice) => {
    const preset = presetOf(next);
    patch(preset === 'custom' ? { preset, custom: next } : { preset });
  };
  const android = choice.naming === 'android';
  const slashes = layers.some((l) => l.name.indexOf('/') !== -1);

  const plan = useMemo(() => {
    const names: NameOptions = nameOptionsFor(choice, { pattern: options.pattern, nameCase: options.nameCase, folders: options.folders });
    return planFiles(
      layers.filter((l) => picks.isOn(l.id)),
      variantsFor(choice, options.pattern),
      names,
    );
  }, [list, picks.picked.join(','), choice, options.pattern, options.nameCase, options.folders]);
  // Failures belong to the files of the last run. Another plan has other files.
  useEffect(() => setFailed([]), [plan]);
  const filesOf = new Map<string, PlannedFile[]>();
  for (const file of plan.files) filesOf.set(file.layerId, (filesOf.get(file.layerId) || []).concat(file));

  const unknown = unknownTokens(options.pattern);
  const lossy = choice.formats.indexOf('jpg') !== -1 || choice.formats.indexOf('webp') !== -1;
  // The second file of the first layer shows the size in its name. The first often has none.
  const example = plan.files[1] && plan.files[1].layerId === plan.files[0].layerId ? plan.files[1] : plan.files[0];

  const run = async () => {
    if (task.state.busy || plan.files.length === 0) return;
    const files: FileEntry[] = [];
    const problems: Problem[] = [];
    let total = 0;
    // One PNG per layer and scale is enough for PNG, JPG and WebP at that scale.
    let cacheLayer = '';
    let cache = new Map<number, Uint8Array>();
    task.start(plan.files.length);
    setFailed([]);
    for (let i = 0; i < plan.files.length; i++) {
      if (task.stopped()) break;
      const file = plan.files[i];
      task.step(i, file.path);
      try {
        if (file.layerId !== cacheLayer) {
          cacheLayer = file.layerId;
          cache = new Map();
        }
        let bytes: Uint8Array;
        if (isRaster(file.format)) {
          let png = cache.get(file.scale);
          if (!png) {
            png = asBytes((await client.call('batch.export', { id: file.layerId, format: 'PNG', scale: file.scale })).bytes);
            cache.set(file.scale, png);
          }
          if (file.format === 'png') {
            bytes = png;
          } else {
            await nextFrame();
            const canvas = await decode(png);
            bytes = await encode(file.format === 'jpg' ? onWhite(canvas) : canvas, file.format, options.quality / 100);
          }
        } else {
          bytes = asBytes((await client.call('batch.export', { id: file.layerId, format: SANDBOX_FORMAT[file.format], scale: 1 })).bytes);
        }
        files.push({ name: file.path, data: bytes });
        total += bytes.length;
      } catch (err) {
        problems.push({ layerId: file.layerId, text: `${file.path}: ${(err as Error).message}` });
      }
    }
    const stopped = task.stopped();
    task.finish();
    setFailed(problems);
    if (stopped) return;
    if (files.length === 0) {
      toast('Nothing could be exported.', true);
      return;
    }
    await nextFrame();
    saveAll(`${fileBase(boot.fileName, 'export')}.zip`, files);
    toast(`Saved ${pluralize(files.length, 'file')}, ${formatBytes(total)}`);
  };

  if (list && layers.length === 0) {
    return (
      <Body>
        <Empty icon="images" title="Select layers to export" hint="Pick frames, components or groups on the canvas. Each is exported in every size and format you tick." />
        {list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
      </Body>
    );
  }

  const count = plan.files.length;
  const meta = task.state.busy
    ? `${task.state.done + 1} of ${task.state.total} · ${task.state.label}`
    : picks.picked.length === 0
      ? 'Nothing ticked'
      : count === 0
        ? 'Pick a size and a format'
        : `${pluralize(picks.picked.length, 'layer')} · ${pluralize(count / picks.picked.length, 'file')} each`;

  return (
    <>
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
            title={`${picks.picked.length} of ${pluralize(layers.length, 'layer')}`}
            checked={picks.all}
            onCheck={picks.setAll}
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
                      <Badge kind="warn">Max 4096 px</Badge>
                    ) : (
                      <span class="k-data">
                        {Math.round(layer.width)} {'\u00d7'} {Math.round(layer.height)}
                      </span>
                    )
                  }
                  checked={picks.isOn(layer.id)}
                  onCheck={(on) => picks.set(layer.id, on)}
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
        {plan.capped > 0 && <Notice kind="warn">{pluralize(plan.capped, 'file')} would pass 4096 px a side, so {plan.capped === 1 ? 'its' : 'their'} scale is lowered.</Notice>}
        {plan.renamedLayers > 0 && <Notice>{pluralize(plan.renamedLayers, 'layer')} would write over another, so a number is added to its files.</Notice>}
        {list && list.skipped > 0 && <Notice kind="warn">{pluralize(list.skipped, 'selected layer')} left out: nothing visible to export.</Notice>}
        {list && list.p3 && <Notice>This file uses Display P3. PNG, JPG and WebP files are converted to sRGB.</Notice>}
      </Body>
      <Footer meta={meta}>
        {task.state.busy && <Button onClick={task.stop}>Stop</Button>}
        <Button variant="primary" disabled={task.state.busy || count === 0} onClick={run}>
          {count === 0 ? 'Export' : `Export ${pluralize(count, 'file')}`}
        </Button>
      </Footer>
    </>
  );
}
