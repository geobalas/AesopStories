/** Helpers for navigating a CST by offsets and ids. */
import type { CstNode, NodeId, Span } from './cst';

/** Pre-order walk. Return `false` from `visit` to skip a node's children. */
export function walk(
  node: CstNode,
  visit: (node: CstNode, parent: CstNode | undefined, depth: number) => boolean | void,
): void {
  const rec = (n: CstNode, parent: CstNode | undefined, depth: number) => {
    if (visit(n, parent, depth) === false) return;
    for (const c of n.children) rec(c, n, depth + 1);
  };
  rec(node, undefined, 0);
}

export function findById(root: CstNode, id: NodeId): CstNode | undefined {
  let found: CstNode | undefined;
  walk(root, (n) => {
    if (found) return false;
    if (n.id === id) {
      found = n;
      return false;
    }
    return n.span.start <= n.span.end;
  });
  return found;
}

/** Path from the root to the deepest node whose span contains `offset` (start ≤ offset < end). */
export function pathAt(root: CstNode, offset: number): CstNode[] {
  const path: CstNode[] = [];
  let cur: CstNode | undefined = root;
  while (cur) {
    path.push(cur);
    cur = cur.children.find((c) => c.span.start <= offset && offset < c.span.end);
  }
  return path;
}

export function nodeAt(root: CstNode, offset: number): CstNode {
  const path = pathAt(root, offset);
  return path[path.length - 1] ?? root;
}

export function spanText(src: string, span: Span): string {
  return src.slice(span.start, span.end);
}

/** Offsets where each line starts (index 0 → line 1). */
export function lineStarts(src: string): number[] {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

/** 1-based line number containing `offset`. */
export function lineOf(starts: number[], offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/**
 * Checks the CST invariants: children tile their parent exactly, and every leaf's
 * text equals its source slice. Returns a list of violations (empty when valid).
 */
export function checkTiling(root: CstNode, src: string): string[] {
  const errors: string[] = [];
  if (root.span.start !== 0 || root.span.end !== src.length) {
    errors.push(`root span ${root.span.start}-${root.span.end} != 0-${src.length}`);
  }
  walk(root, (n) => {
    if (n.span.end < n.span.start) errors.push(`${n.kind}#${n.id}: negative span`);
    if (n.children.length === 0) {
      const text = 'text' in n && typeof n.text === 'string' ? n.text : '';
      if (text !== src.slice(n.span.start, n.span.end)) {
        errors.push(`${n.kind}#${n.id}: leaf text differs from source at ${n.span.start}`);
      }
      return;
    }
    let pos = n.span.start;
    for (const c of n.children) {
      if (c.span.start !== pos) {
        errors.push(
          `${n.kind}#${n.id}: child ${c.kind}#${c.id} starts at ${c.span.start}, expected ${pos}`,
        );
      }
      pos = c.span.end;
    }
    if (pos !== n.span.end)
      errors.push(`${n.kind}#${n.id}: children end at ${pos}, expected ${n.span.end}`);
  });
  return errors;
}
