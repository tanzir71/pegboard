// Finding layers by what they are or by what a plugin kept on them, and telling whether there is anything to see.

/**
 * `findAllWithCriteria` for a layer. On a frame that was just duplicated Figma's own index does not know the layers
 * inside its instances yet, so a first search misses them. Walking the frame once brings them in.
 */
export function findIn(root: SceneNode, criteria: FindAllCriteria<NodeType[]>): SceneNode[] {
  if (!('findAllWithCriteria' in root)) return [];
  root.findAll(() => false);
  return root.findAllWithCriteria(criteria) as SceneNode[];
}

/** False for hidden and empty layers. Exporting those can give one empty pixel instead of an error. */
export const hasPicture = (node: SceneNode): boolean => !('absoluteRenderBounds' in node) || node.absoluteRenderBounds !== null;
