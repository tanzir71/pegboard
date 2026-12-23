// Handlers every panel of this suite may use.
import { focusNodes, pageOf } from '@ofp/sandbox';

export const commonHandlers = {
  /** Select the layers a row points at and bring them into view, opening their page first when needed. */
  'tidy.focus': (p: { ids: string[] }): Promise<number> => focusNodes(p.ids),

  /** Bring a layer into view without selecting it, for tools whose scope is the selection. */
  'tidy.show': async (p: { id: string }): Promise<boolean> => {
    const node = await figma.getNodeByIdAsync(p.id);
    if (!node || node.removed || node.type === 'PAGE' || node.type === 'DOCUMENT') return false;
    const page = pageOf(node as SceneNode);
    if (page && page.id !== figma.currentPage.id) await figma.setCurrentPageAsync(page);
    figma.viewport.scrollAndZoomIntoView([node as SceneNode]);
    return true;
  },
};
