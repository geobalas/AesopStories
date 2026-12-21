/**
 * Status tags (busy, free, unlock, kill, logout) take effect after the message
 * on their line. A tag on a line of its own is attached by Ink to the next
 * message, so the editor puts statuses on the message above instead.
 */
import { afterMessage } from '../../format/contract';
import type { CstNode, NodeId } from '../../syntax';
import { type EditContext, tail } from './context';
import type { ItemAnchor } from './messages';

const nameOf = (body: string) => body.split(':')[0]!.trim();

/** The message line directly above `anchor` in its container, if there is one. */
export function messageAbove(ctx: EditContext, anchor: ItemAnchor): CstNode | undefined {
  let prev: CstNode | undefined;
  if ('cstId' in anchor) {
    const n = ctx.node(anchor.cstId);
    if (!n) return undefined;
    if (anchor.where === 'after') prev = n;
    else {
      const { items, index } = ctx.siblings(n);
      prev = index > 0 ? items[index - 1] : undefined;
    }
  } else if (anchor.where === 'end') {
    const c = ctx.node(anchor.container);
    prev = c ? ctx.items(c).at(-1) : undefined;
  }
  return prev?.kind === 'ContentLine' ? prev : undefined;
}

export interface StrayStatus {
  /** The status tags on the line (`busy:anna:resting`). */
  bodies: string[];
  /** The message the game applies them after. */
  next: CstNode;
  /** The message above, when the whole line can move onto it. */
  above?: CstNode;
}

/**
 * A tag-only line with a status tag that a message follows: the game applies
 * the status after that message, not where the line is.
 */
export function strayStatus(ctx: EditContext, id: NodeId): StrayStatus | undefined {
  const n = ctx.node(id);
  if (n?.kind !== 'TagLine') return undefined;
  const { tags, comment } = tail(n);
  const bodies = tags.map((t) => t.text.trim());
  if (!bodies.some((b) => afterMessage(nameOf(b)))) return undefined;
  const { items, index } = ctx.siblings(n);
  // Lines that output nothing don't take the tags.
  let j = index + 1;
  while (items[j]?.kind === 'TagLine' || items[j]?.kind === 'LogicLine') j++;
  const next = items[j];
  if (next?.kind !== 'ContentLine') return undefined;
  const prev = index > 0 ? items[index - 1] : undefined;
  const taken = new Set(
    prev?.kind === 'ContentLine' ? tail(prev).tags.map((t) => nameOf(t.text)) : [],
  );
  const movable =
    prev?.kind === 'ContentLine' &&
    comment === undefined &&
    bodies.every((b) => afterMessage(nameOf(b)) && !taken.has(nameOf(b)));
  return { bodies, next, ...(movable ? { above: prev } : {}) };
}
