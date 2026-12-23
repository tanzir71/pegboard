// Touch targets, sandbox side: finds layers that look interactive and reports where they sit. The panel judges the sizes.
import { nodePath } from '@ofp/sandbox';
import type { ScopeArg } from '../lib/scope';
import type { TargetInfo, TouchResult } from '../lib/targets';
import { breathe, interactiveReason, isGenerated, newPace, pageBox, resolveScope, walkScope } from './common.main';

/** One interactive layer as the panels need it. */
export function targetInfo(node: SceneNode, why: string): TargetInfo {
  const box = pageBox(node);
  return { id: node.id, name: node.name, path: nodePath(node), why, x: box.x, y: box.y, width: box.width, height: box.height };
}

/**
 * Every visible interactive layer under the roots, in layer order.
 * Instances are looked into: the tabs inside a tab bar instance are real targets.
 */
export async function collectTargets(roots: ReadonlyArray<SceneNode>): Promise<{ targets: TargetInfo[]; layers: number; hidden: number }> {
  const targets: TargetInfo[] = [];
  let layers = 0;
  let hidden = 0;
  const pace = newPace();
  for (const node of walkScope(roots, pace)) {
    await breathe(pace);
    if (isGenerated(node)) {
      pace.skip = true;
      continue;
    }
    if (!node.visible) {
      hidden++;
      pace.skip = true;
      continue;
    }
    layers++;
    const why = interactiveReason(node);
    if (why) targets.push(targetInfo(node, why));
  }
  return { targets, layers, hidden };
}

export const touchHandlers = {
  'touch.scan': async (p: { scope: ScopeArg }): Promise<TouchResult> => {
    const { roots, info } = await resolveScope(p.scope);
    const found = await collectTargets(roots);
    return { scope: info, layers: found.layers, targets: found.targets, hidden: found.hidden };
  },
};
