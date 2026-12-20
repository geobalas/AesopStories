/**
 * Selections survive edits by source offset: node ids change on every parse,
 * so the store maps the selected item's offset through the edit's patches and
 * finds the item there in the new model.
 */
import type { Item, Knot } from '../semantics';
import type { CstNode, NodeId } from '../syntax';

export interface ItemRef {
  knot: string;
  cstId?: NodeId;
}

function innermost(items: Item[], nodes: Map<NodeId, CstNode>, offset: number): Item | undefined {
  for (const it of items) {
    const n = nodes.get(it.cstId);
    if (!n || offset < n.span.start || offset >= n.span.end) continue;
    const inner =
      it.t === 'choice'
        ? innermost(it.body, nodes, offset)
        : it.t === 'cond'
          ? it.branches.map((b) => innermost(b.body, nodes, offset)).find(Boolean)
          : undefined;
    return inner ?? it;
  }
  return undefined;
}

/** The innermost item (or just the scene) at `offset`. */
export function itemAtOffset(
  knots: readonly Knot[],
  nodes: Map<NodeId, CstNode>,
  offset: number,
): ItemRef | null {
  for (const k of knots) {
    const kn = nodes.get(k.cstId);
    if (!kn || offset < kn.span.start || offset >= kn.span.end) continue;
    for (const st of k.stitches) {
      const sn = nodes.get(st.cstId);
      if (sn && offset >= sn.span.start && offset < sn.span.end) {
        const it = innermost(st.body, nodes, offset);
        return it ? { knot: k.name, cstId: it.cstId } : { knot: k.name };
      }
    }
    const it = innermost(k.body, nodes, offset);
    return it ? { knot: k.name, cstId: it.cstId } : { knot: k.name };
  }
  return null;
}

export function indexNodes(root: CstNode): Map<NodeId, CstNode> {
  const map = new Map<NodeId, CstNode>();
  const visit = (n: CstNode) => {
    map.set(n.id, n);
    n.children.forEach(visit);
  };
  visit(root);
  return map;
}
