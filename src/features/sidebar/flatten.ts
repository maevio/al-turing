import type { TreeNode } from "../workspace/tree";

export interface Row {
  node: TreeNode;
  depth: number;
  parentId: string | null;
  hasChildren: boolean;
  expanded: boolean;
}

/** Turns the visible part of the tree into a flat list of rows (for virtualized rendering). */
export function flattenVisible(roots: TreeNode[], expanded: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  const walk = (nodes: TreeNode[], depth: number, parentId: string | null) => {
    for (const node of nodes) {
      const hasChildren = node.children.length > 0;
      const isExpanded = hasChildren && expanded.has(node.page.id);
      rows.push({ node, depth, parentId, hasChildren, expanded: isExpanded });
      if (isExpanded) walk(node.children, depth + 1, node.page.id);
    }
  };
  walk(roots, 0, null);
  return rows;
}
