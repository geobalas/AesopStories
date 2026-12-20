/**
 * Remembered condition tabs (`story-graph:tabs`, keyed `<scene>#<n>`) follow
 * their scene: renaming moves the entries, deleting drops them, duplicating
 * copies them. Pure.
 */
import type { EditOp } from '../edits';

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
