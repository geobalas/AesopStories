/**
 * Reading the editor layout block (CLAUDE.md §7.3). Writing comes in a later stage.
 */
import type { DocumentNode, NodeId } from '../syntax';

export interface LayoutRoot {
  contact: string;
  knot: string;
  cstId: NodeId;
}
export interface LayoutPos {
  x: number;
  y: number;
  cstId: NodeId;
}
export interface LayoutData {
  /** Whether the document has a layout block at all. */
  present: boolean;
  version?: string;
  roots: LayoutRoot[];
  /** Knot name → saved position (the first entry per knot wins). */
  positions: Map<string, LayoutPos>;
  /** Entries that aren't understood (`@future …`, malformed or duplicate `@pos`), kept verbatim. */
  unknown: NodeId[];
}

const INT_RE = /^-?\d+$/;

export function emptyLayout(): LayoutData {
  return { present: false, roots: [], positions: new Map(), unknown: [] };
}

export function readLayout(doc: DocumentNode): LayoutData {
  const data = emptyLayout();
  const block = doc.layout;
  if (!block) return data;
  data.present = true;
  for (const e of block.entries) {
    if (e.isHeader || e.directive === undefined) continue;
    const a = e.args;
    if (e.directive === 'layout' && a.length === 1) data.version = a[0];
    else if (e.directive === 'root' && a.length === 2) {
      data.roots.push({ contact: a[0]!, knot: a[1]!, cstId: e.id });
    } else if (
      e.directive === 'pos' &&
      a.length === 3 &&
      INT_RE.test(a[1]!) &&
      INT_RE.test(a[2]!)
    ) {
      if (!data.positions.has(a[0]!)) {
        data.positions.set(a[0]!, { x: Number(a[1]), y: Number(a[2]), cstId: e.id });
      } else data.unknown.push(e.id); // a duplicate @pos is ignored
    } else data.unknown.push(e.id);
  }
  return data;
}
