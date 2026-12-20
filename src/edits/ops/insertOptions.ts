/**
 * What can be added at a place in a scene: the insert menu offers only these.
 */
import type { EditContext } from './context';
import { canAddItem, canInsertAt, type ItemAnchor } from './messages';
import { rejoinPoint, replyInsertionPoint, type ReplyAnchor } from './replies';

/** A reply anchor for an item anchor (replies have no "start of container"). */
export function replyAnchorOf(ctx: EditContext, anchor: ItemAnchor): ReplyAnchor | undefined {
  if ('cstId' in anchor) return anchor;
  if (anchor.where === 'end') return { container: anchor.container, where: 'end' };
  const c = ctx.node(anchor.container);
  const first = c ? ctx.items(c)[0] : undefined;
  return first
    ? { cstId: first.id, where: 'before' }
    : { container: anchor.container, where: 'end' };
}

export interface InsertOptions {
  /** Messages, waits and status lines. */
  lines: boolean;
  reply: boolean;
  /** "Go to scene" and "Ending" (nothing may follow them). */
  leave: boolean;
  /** A rejoin point after the last reply of a block. */
  rejoin: boolean;
}

/** What the insert menu can offer at `anchor`. */
export function insertOptions(ctx: EditContext, anchor: ItemAnchor): InsertOptions {
  const ra = replyAnchorOf(ctx, anchor);
  return {
    lines: canInsertAt(ctx, anchor),
    reply: ra !== undefined && replyInsertionPoint(ctx, ra) !== undefined,
    leave: canAddItem(ctx, anchor, { kind: 'divert', target: 'END' }),
    rejoin:
      'cstId' in anchor && anchor.where === 'after' && rejoinPoint(ctx, anchor.cstId) !== undefined,
  };
}
