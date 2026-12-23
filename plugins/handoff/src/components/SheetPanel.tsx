// The spec sheet of a component, drawn as it will stand on the canvas, and the sections to put in it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Body, Button, ColorField, Empty, Footer, IconButton, Notice, Progress, PropertyRow, Row, Toggle, useSelection, useStored, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { client } from '../client';
import { DARK, LIGHT, SHEET_SECTIONS, modePairs, sectionCounts, specSheet, type SheetSection } from '../lib/specSheet';
import { SPEC_COLOURS, normalizeHex } from '../lib/specs';
import type { SheetRead } from '../tools/specs.main';
import { LayerCard, sizeText } from './parts';
import { LayerSketch } from './LayerSketch';

const NARROW = { width: 360, height: 600 };
const WIDE = { width: 880, height: 700 };
/** Panel width less the space on both sides. */
const ROOM = 336;
const WIDE_ROOM = 856;
const LAYERS = 2500;

interface SheetSettings {
  sections: SheetSection[];
  colour: string;
  both: boolean;
}
const DEFAULTS: SheetSettings = { sections: SHEET_SECTIONS.map((s) => s.value), colour: SPEC_COLOURS[1].hex, both: false };

/** The annotation colours in a row, and any other colour typed in. */
export function InkPicker(props: { value: string; onChange: (hex: string) => void }) {
  const hex = normalizeHex(props.value);
  return (
    <>
      <span class="handoff-inks">
        {SPEC_COLOURS.map((c) => (
          <button key={c.hex} type="button" class={c.hex === hex ? 'is-selected' : ''} title={c.name} aria-label={c.name} aria-pressed={c.hex === hex} style={{ background: c.hex }} onClick={() => props.onChange(c.hex)} />
        ))}
      </span>
      <ColorField value={props.value} onInput={props.onChange} />
    </>
  );
}

export function SheetPanel() {
  const toast = useToast();
  const selection = useSelection();
  const [read, setRead] = useState<SheetRead | null>(null);
  const [settings, setSettings] = useStored<SheetSettings>('specs.sheet', DEFAULTS);
  const [wide, setWide] = useState(false);
  const [night, setNight] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    client.call('specs.read').then(
      (next) => {
        if (alive) setRead(next);
      },
      (err: Error) => {
        if (!alive) return;
        setRead({ doc: null, reason: err.message, hasSheet: false });
      },
    );
    return () => {
      alive = false;
    };
  }, [selection, tick]);

  // The panel goes back to its own size when this view is left.
  useEffect(() => {
    client.call('resize', wide ? WIDE : NARROW).catch(() => undefined);
  }, [wide]);
  useEffect(() => () => void client.call('resize', NARROW).catch(() => undefined), []);

  const doc = read ? read.doc : null;
  const counts = useMemo(() => (doc ? sectionCounts(doc) : null), [doc]);
  const pairs = useMemo(() => (doc ? modePairs(doc.variables) : []), [doc]);
  const colour = normalizeHex(settings.colour) || DEFAULTS.colour;
  const both = settings.both && pairs.length > 0;
  const sheet = useMemo(() => (doc ? specSheet(doc, { sections: settings.sections, colour }, both && night ? DARK : LIGHT, both ? (night ? 'dark' : 'light') : null) : null), [doc, settings.sections, colour, both, night]);

  if (!read) {
    return (
      <Body>
        <Progress />
      </Body>
    );
  }
  if (!doc || !counts || !sheet) {
    return (
      <Body>
        <Empty icon="scan" title="Select a component" hint={read.reason || 'Its parts, properties, states, variables and spacing are written up in one frame beside it.'} />
      </Body>
    );
  }

  const patch = (next: Partial<SheetSettings>) => setSettings({ ...settings, ...next });
  const ticked = SHEET_SECTIONS.filter((s) => settings.sections.indexOf(s.value) !== -1 && counts[s.value].count > 0).length;
  const scale = (wide ? WIDE_ROOM : ROOM) / sheet.width;
  const draw = () => {
    setBusy(true);
    client.call('specs.sheet', { sections: settings.sections, colour, both }).then(
      (result) => {
        setBusy(false);
        setTick(tick + 1);
        toast(`${result.replaced ? 'Updated' : 'Made'} the specs of ${result.name}${result.sheets > 1 ? ', light and dark' : ''}`);
      },
      (err: Error) => {
        setBusy(false);
        toast(err.message, true);
      },
    );
  };
  const remove = () => {
    client.call('specs.sheetRemove').then(
      (result) => {
        setTick(tick + 1);
        toast(result.removed > 0 ? `Removed ${pluralize(result.removed, 'sheet')}` : 'There is no sheet to remove', result.removed === 0);
      },
      (err: Error) => toast(err.message, true),
    );
  };
  const more = doc.properties.reduce((n, p) => n + (p.type === 'variant' ? p.more : 0), 0);

  return (
    <>
      <Body>
        <LayerCard type={doc.type} name={doc.name} sub={[sizeText(doc.base.drawing.width, doc.base.drawing.height), doc.variants > 0 ? pluralize(doc.variants, 'variant') : '', read.hasSheet ? 'has a sheet' : ''].filter(Boolean).join(' · ')} />
        <div class="handoff-paper">
          <div style={{ height: wide ? '430px' : '236px', background: both && night ? DARK.ground : LIGHT.ground }}>
            <div style={{ height: `${sheet.height * scale}px` }}>
              <LayerSketch root={sheet} scale={scale} limit={LAYERS} />
            </div>
          </div>
          <span>
            {both && <IconButton size="s" icon="moon" label="Show the dark sheet" active={night} onClick={() => setNight(!night)} />}
            <IconButton size="s" icon="maximize" label={wide ? 'Back to a small panel' : 'Read it in a large panel'} active={wide} onClick={() => setWide(!wide)} />
          </span>
        </div>
        <div>
          {SHEET_SECTIONS.map((s) => {
            const has = counts[s.value].count > 0;
            const on = has && settings.sections.indexOf(s.value) !== -1;
            return (
              <Row
                key={s.value}
                compact
                title={s.label}
                checked={on}
                onCheck={has ? (next) => patch({ sections: next ? settings.sections.concat(s.value) : settings.sections.filter((x) => x !== s.value) }) : undefined}
                trail={<span class="handoff-count k-muted">{has ? counts[s.value].text : 'None'}</span>}
              />
            );
          })}
          {pairs.length > 0 && <Toggle label="A sheet for light and one for dark" checked={settings.both} onChange={(on) => patch({ both: on })} />}
          <PropertyRow label="Markers">
            <InkPicker value={settings.colour} onChange={(value) => patch({ colour: value })} />
          </PropertyRow>
        </div>
        {more > 0 && <Notice>{pluralize(more, 'value')} left out: a property shows its first twelve.</Notice>}
      </Body>
      <Footer meta={ticked === 0 ? 'Nothing ticked' : pluralize(ticked, 'section')}>
        <Button disabled={!read.hasSheet || busy} onClick={remove}>
          Remove
        </Button>
        <Button variant="primary" disabled={ticked === 0 || busy} title={read.hasSheet ? 'Replaces the sheet this component has' : undefined} onClick={draw}>
          {read.hasSheet ? 'Update sheet' : 'Make sheet'}
        </Button>
      </Footer>
    </>
  );
}
