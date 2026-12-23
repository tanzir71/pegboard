// Keeps an export so it can be run again: a name, and which frames the next run should pick up.
import { Button, Field, Icon, cx, useBoot, useToast } from '@ofp/kit';
import { pluralize } from '@ofp/shared';
import { useEffect, useState } from 'preact/hooks';
import { client } from '../client';
import { freeName, seenOf, type SavedExport, type SavedTool } from '../lib/saved';
import { scopeLabel, type Scope } from '../lib/scope';
import type { ScopeChoice } from '../tools/frames.main';
import { useEditing, type FrameSet } from '../ui/frameset';

/** "Only these 6 frames" or the rule in words. */
const choiceLabel = ({ scope, count }: ScopeChoice) => (scope.kind === 'picked' ? `Only ${count === 1 ? 'this frame' : `these ${count} frames`}` : scopeLabel(scope));

const choiceNote = ({ scope, count }: ScopeChoice, picked: number) => (scope.kind === 'picked' ? '' : count === picked ? 'and any added later' : `${pluralize(count, 'frame')} now, and any added later`);

export interface SaveSheetProps {
  frames: FrameSet;
  tool: SavedTool;
  options: unknown;
  /** A first guess at the name. */
  suggestion: string;
  onClose: () => void;
}

export function SaveSheet(props: SaveSheetProps) {
  const { frames, tool } = props;
  const editing = useEditing();
  const boot = useBoot();
  const toast = useToast();
  const [taken, setTaken] = useState<SavedExport[] | null>(null);
  const [name, setName] = useState(editing ? editing.name : '');
  const [choices, setChoices] = useState<ScopeChoice[]>([]);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const { scope, picked, list } = frames;

  useEffect(() => {
    client.call('saved.list').then((entries) => {
      setTaken(entries);
      if (!editing) setName(freeName(props.suggestion || boot.fileName, entries.map((e) => e.name)));
    });
  }, []);

  useEffect(() => {
    let alive = true;
    const only: ScopeChoice = { scope: { kind: 'picked', ids: picked.map((l) => l.id) }, count: picked.length };
    if (scope.kind === 'selection' || scope.kind === 'picked') {
      client.call('frames.choices', { ids: picked.map((l) => l.id), variants: tool === 'batch' }).then((found) => alive && setChoices(found));
    } else {
      // "This page" becomes the page that is open now, so the rule means the same thing next week.
      const rule: Scope = scope.kind === 'page' && scope.id === '' && list && list.at ? { ...scope, id: list.at.id, name: list.at.name } : scope;
      setChoices([{ scope: rule, count: picked.length }, only]);
    }
    return () => {
      alive = false;
    };
  }, [scope, picked]);

  const save = async () => {
    const choice = choices[Math.min(at, choices.length - 1)];
    if (!choice || busy) return;
    setBusy(true);
    const rule = choice.scope.kind !== 'picked';
    // Somebody may have run it since it was opened here.
    const old = editing && ((taken || []).find((e) => e.id === editing.id) || editing);
    const entry: SavedExport = {
      id: editing ? editing.id : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || freeName('Export', (taken || []).map((e) => e.name)),
      scope: choice.scope,
      order: frames.order,
      arranged: frames.own || !rule ? picked.map((l) => l.id) : [],
      skip: rule ? frames.skip : [],
      tool,
      options: props.options as Record<string, unknown>,
      runs: old ? old.runs : 0,
      lastRun: old ? old.lastRun : null,
      seen: seenOf(picked),
    };
    try {
      await client.call('saved.put', { entry });
      toast(editing ? `Updated "${entry.name}"` : `Saved "${entry.name}". Run it again from Saved exports.`);
      props.onClose();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };

  return (
    <div class="export-dock is-sheet">
      <Field label="Name" value={name} placeholder="Client proposal" onInput={setName} onEnter={save} />
      <span class="k-labeltext">Next time, export</span>
      <div role="radiogroup" aria-label="Which frames the next run exports" class="export-choices">
        {choices.map((choice, i) => (
          <button key={i} type="button" role="radio" aria-checked={i === at} class={cx('export-choice', i === at && 'is-selected')} onClick={() => setAt(i)}>
            <span class="export-dot">{i === at && <Icon name="check" size={10} />}</span>
            <span>
              {choiceLabel(choice)} <span class="k-muted">{choiceNote(choice, picked.length)}</span>
            </span>
          </button>
        ))}
      </div>
      <div class="export-actions">
        <Button onClick={props.onClose}>Cancel</Button>
        <Button variant="primary" disabled={busy || choices.length === 0} onClick={save}>
          {editing ? 'Update' : 'Save'}
        </Button>
      </div>
    </div>
  );
}
