/**
 * Remembered condition tabs (`story-graph:tabs`, keyed `<scene>#<n>`) follow
 * their block through edits (`remapTabs`); duplicating a scene copies its
 * entries (`tabsAfter`). Pure.
 */
import { mapThroughResult, type EditOp, type EditResult } from '../edits';
import type { CstNode } from '../syntax';
import type { ItemView, StoryView } from '../view/cards';

export function tabsAfter(
  tabs: Readonly<Record<string, number>>,
  op: EditOp,
): Record<string, number> | undefined {
  const of = (scene: string) =>
    Object.entries(tabs).filter(
      ([k]) => k.startsWith(`${scene}#`) && /^\d+$/.test(k.slice(scene.length + 1)),
    );
  const rest = (k: string) => k.slice(k.indexOf('#'));
  switch (op.type) {
    case 'renameScene': {
      const moved = of(op.from);
      if (moved.length === 0) return undefined;
      const next = { ...tabs };
      for (const [k, v] of moved) {
        delete next[k];
        next[op.to + rest(k)] = v;
      }
      return next;
    }
    case 'deleteScene': {
      const gone = of(op.name);
      if (gone.length === 0) return undefined;
      const next = { ...tabs };
      for (const [k] of gone) delete next[k];
      return next;
    }
    case 'duplicateScene': {
      const copied = of(op.name);
      if (copied.length === 0) return undefined;
      const next = { ...tabs };
      for (const [k, v] of copied) next[op.newName + rest(k)] = v;
      return next;
    }
    default:
      return undefined;
  }
}

/** Tab keys of the condition blocks a view shows, by the offset of each block's `{`. */
export function tabbedBlocks(
  view: StoryView,
  nodes: ReadonlyMap<number, CstNode>,
  src: string,
): Map<string, number> {
  const out = new Map<string, number>();
  const visit = (items: readonly ItemView[]) => {
    for (const it of items) {
      if (it.kind === 'cond') {
        const n = nodes.get(it.cstId);
        if (n)
          out.set(
            it.tabKey,
            n.span.start + (/^[ \t]*/.exec(src.slice(n.span.start))?.[0].length ?? 0),
          );
        it.tabs.forEach((t) => visit(t.items));
      } else if (it.kind === 'reply') visit(it.body);
      else if (it.kind === 'fork') visit(it.replies);
    }
  };
  for (const c of view.cards) visit(c.items);
  return out;
}

/**
 * Remembered tabs after an edit: each block is followed by where its `{`
 * moved (so adding, wrapping or removing a block above another, or renaming
 * the scene, keeps every other block's tab). Blocks that are gone lose their
 * entry; entries for blocks this story doesn't show are kept.
 */
export function remapTabs(
  tabs: Readonly<Record<string, number>>,
  before: ReadonlyMap<string, number>,
  after: ReadonlyMap<string, number>,
  result: EditResult,
): Record<string, number> | undefined {
  const byOffset = new Map<number, string>();
  for (const [k, at] of after) byOffset.set(at, k);
  const next: Record<string, number> = { ...tabs };
  const moves: Array<[string, number]> = [];
  let changed = false;
  for (const [k, at] of before) {
    const v = tabs[k];
    if (v === undefined) continue;
    const to = byOffset.get(mapThroughResult(at, result));
    delete next[k];
    if (to !== undefined) moves.push([to, v]);
    if (to !== k) changed = true;
  }
  for (const [k, v] of moves) next[k] = v;
  return changed ? next : undefined;
}
