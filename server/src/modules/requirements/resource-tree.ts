import { BusinessError } from '../../common/errors/business-error.js';

export type TreeNode = {
  id: string;
  category: string;
  nodeType: string;
  parentId: string | null;
  normalizedName: string;
};
export const normalizedResourceName = (name: string) => name.trim().normalize('NFKC').toLowerCase();

/** A bounded adjacency tree; caller holds the requirement row lock for every mutation. */
export function validateResourcePosition(
  nodes: readonly TreeNode[],
  input: { id?: string; category: string; name: string; parentId: string | null },
) {
  const names = normalizedResourceName(input.name);
  if (
    nodes.some(
      (node) =>
        node.id !== input.id &&
        node.category === input.category &&
        node.parentId === input.parentId &&
        node.normalizedName === names,
    )
  )
    throw new BusinessError(409, 'RESOURCE_NAME_CONFLICT');
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set(input.id ? [input.id] : []);
  let parent = input.parentId,
    depth = 0;
  while (parent) {
    const node = byId.get(parent);
    if (seen.has(parent) || !node || node.nodeType !== 'folder' || node.category !== input.category)
      throw new BusinessError(400, 'INVALID_RESOURCE_PARENT');
    seen.add(parent);
    depth++;
    parent = node.parentId;
  }
  const source = input.id ? byId.get(input.id) : undefined;
  const descendantDepth = (id: string, visited: Set<string>): number => {
    if (visited.has(id)) throw new BusinessError(400, 'INVALID_RESOURCE_PARENT');
    const next = new Set(visited).add(id);
    return (
      1 +
      Math.max(
        0,
        ...nodes
          .filter((n) => n.parentId === id && n.nodeType === 'folder')
          .map((n) => descendantDepth(n.id, next)),
      )
    );
  };
  // A file may sit inside three nested folders; moving a folder must include its descendants.
  if (depth + (source?.nodeType === 'folder' ? descendantDepth(source.id, new Set()) : 0) > 3)
    throw new BusinessError(400, 'INVALID_RESOURCE_PARENT');
}
