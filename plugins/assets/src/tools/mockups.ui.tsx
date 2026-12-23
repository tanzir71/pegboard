// Mockups, UI side: the selected frame on a device in 3D, in a flat device made of native layers, or on a photo. When mockups
// are selected instead, their own settings open so they can be changed or made again.
import { useEffect, useState } from 'preact/hooks';
import { Badge, Button, Tabs, useSelection, useStored, type Option } from '@ofp/kit';
import { client } from '../client';
import { FlatPanel, type FlatLook } from '../components/mockups/FlatPanel';
import { PhotoPanel } from '../components/mockups/PhotoPanel';
import { PlacedPanel } from '../components/mockups/PlacedPanel';
import { SolidPanel } from '../components/mockups/SolidPanel';
import { DEFAULT_BACKDROP, DEFAULT_CUSTOM_SHELL } from '../lib/devices';
import { DEFAULT_SOLID, cleanSolid, readRecipe, type Body, type Recipe, type SolidLook } from '../lib/mockupPlan';
import type { SourceInfo } from './mockups.main';

type Prefs = Body & FlatLook;
type Mode = 'solid' | 'flat' | 'photo';

const DEFAULTS: Prefs = { device: 'phone-pill', shell: 'dark', custom: DEFAULT_CUSTOM_SHELL, fit: 'frame', live: false, backdrop: false, backdropColor: DEFAULT_BACKDROP, tilt: 0 };
const NO_SOURCE: SourceInfo = { ok: false, id: '', name: '', width: 0, height: 0, reason: 'Select the frame to put in the device.', frames: [], photo: null, placed: [] };
const MODES: ReadonlyArray<Option<Mode>> = [
  { value: 'solid', label: '3D' },
  { value: 'flat', label: 'Flat' },
  { value: 'photo', label: 'On a photo' },
];

export function Mockups() {
  const selection = useSelection();
  const [mode, setMode] = useStored<Mode>('mockups.mode', 'solid');
  const [saved, setPrefs] = useStored<Prefs>('mockups.prefs', DEFAULTS);
  const [savedLook, setLook] = useStored<SolidLook>('mockups.solid', DEFAULT_SOLID);
  const [source, setSource] = useState<SourceInfo>(NO_SOURCE);
  const [changed, setChanged] = useState<{ [id: string]: boolean } | null>(null);
  /** The recipe of the one selected mockup, as it is being changed. */
  const [edit, setEdit] = useState<Recipe | null>(null);
  /** "Make a new one" was pressed for this selection. */
  const [fresh, setFresh] = useState(false);
  const [round, setRound] = useState(0);
  const prefs = { ...DEFAULTS, ...saved };
  const look = cleanSolid(savedLook);

  useEffect(() => {
    let alive = true;
    client.call('mockups.source').then(
      (next) => {
        if (!alive) return;
        const placed = next.placed || [];
        setSource(next);
        setFresh(false);
        setEdit(placed.length === 1 ? readRecipe(placed[0].recipe) : null);
        setChanged(null);
        if (placed.length > 0) {
          client.call('mockups.check', placed.map((p) => p.id)).then(
            (list) => {
              if (!alive) return;
              const map: { [id: string]: boolean } = {};
              for (const one of list) map[one.id] = one.changed;
              setChanged(map);
            },
            () => alive && setChanged({}),
          );
        }
      },
      () => alive && setSource(NO_SOURCE),
    );
    return () => {
      alive = false;
    };
  }, [selection, round]);

  const again = () => setRound(round + 1);
  const placed = fresh ? [] : source.placed || [];
  const one = placed.length === 1 && edit && edit.mode !== 'flat' ? placed[0] : null;
  if (placed.length > 0 && !one) {
    return <PlacedPanel placed={placed} changed={changed} onDone={again} />;
  }

  // A mockup that is opened again brings its own frames; so does "Make a new one" from it.
  const from = fresh ? (source.placed || []).reduce<NonNullable<SourceInfo['frames']>>((all, p) => all.concat(p.sources), []) : [];
  const frames = one ? one.sources : from.length > 0 ? from.slice(0, 3) : source.frames || (source.ok ? [{ id: source.id, name: source.name, width: source.width, height: source.height }] : []);
  const body = one && edit && edit.body ? edit.body : prefs;
  const solid = one && edit && edit.solid ? edit.solid : look;
  const open: Mode = one && edit ? (edit.mode as Mode) : mode;

  const onBody = (next: Partial<Body>) => {
    if (one && edit) setEdit((e) => (e ? { ...e, body: { ...body, ...next } } : e));
    else setPrefs({ ...prefs, ...next });
  };
  const onLook = (next: Partial<SolidLook>) => {
    if (one && edit) setEdit((e) => (e ? { ...e, solid: { ...(e.solid || solid), ...next } } : e));
    else setLook({ ...look, ...next });
  };

  return (
    <>
      {one ? (
        <div class="assets-editing">
          <span class="k-clip k-labeltext" title={one.name}>
            {one.name}
          </span>
          {changed && (changed[one.id] ? <Badge kind="info">Frame changed</Badge> : <Badge kind="neutral">{one.sources.length === 0 ? 'Frame gone' : 'Up to date'}</Badge>)}
          <Button size="s" onClick={() => setFresh(true)}>
            Make a new one
          </Button>
        </div>
      ) : (
        <Tabs value={mode} tabs={MODES} onChange={setMode} />
      )}
      {open === 'solid' && <SolidPanel key={one ? one.id : 'new'} body={body} look={solid} onBody={onBody} onLook={onLook} frames={frames} reason={source.reason} editing={one} stamp={round} onDone={again} />}
      {open === 'flat' && <FlatPanel body={prefs} flat={prefs} source={source} onBody={onBody} onFlat={(next) => setPrefs({ ...prefs, ...next })} />}
      {open === 'photo' && <PhotoPanel key={one ? one.id : 'new'} frames={frames} selected={source.photo || null} editing={one} stamp={round} onDone={again} />}
    </>
  );
}
