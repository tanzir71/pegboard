// Make components, UI side. Five jobs around one thing: finding what should be a component, and keeping it one.
import { Tabs, useStored, type Option } from '@ofp/kit';
import { Attach } from '../components/make/Attach';
import { Mains } from '../components/make/Mains';
import { Properties } from '../components/make/Properties';
import { Sets } from '../components/make/Sets';
import { Variants } from '../components/make/Variants';

type View = 'find' | 'properties' | 'variants' | 'attach' | 'main';
const VIEWS: ReadonlyArray<Option<View>> = [
  { value: 'find', label: 'Find' },
  { value: 'properties', label: 'Properties' },
  { value: 'variants', label: 'Variants' },
  { value: 'attach', label: 'Reattach' },
  { value: 'main', label: 'Main' },
];

export function MakeComponents() {
  const [view, setView] = useStored<View>('components.view', 'find');
  return (
    <>
      <Tabs value={view} tabs={VIEWS} onChange={setView} />
      {view === 'find' && <Sets />}
      {view === 'properties' && <Properties />}
      {view === 'variants' && <Variants />}
      {view === 'attach' && <Attach />}
      {view === 'main' && <Mains />}
    </>
  );
}
