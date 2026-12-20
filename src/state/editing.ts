/**
 * Helpers that connect the store's derived data to edit queries. Pure apart
 * from a per-derive cache.
 */
import { EditContext } from '../edits';
import type { Item, Story } from '../semantics';
import type { Derived } from '../view/derive';

const contexts = new WeakMap<Derived, EditContext>();

/** One EditContext per derived state (it indexes the CST). */
export function editContextOf(d: Derived): EditContext {
  let ctx = contexts.get(d);
  if (!ctx) {
    ctx = new EditContext(d.validation.src, d.parse.cst, d.analysis.story);
    contexts.set(d, ctx);
  }
  return ctx;
}

function find(items: Item[], id: number): Item | undefined {
  for (const it of items) {
    if (it.cstId === id && it.t !== 'gather') return it;
    const inner =
      it.t === 'choice'
        ? find(it.body, id)
        : it.t === 'cond'
          ? it.branches.map((b) => find(b.body, id)).find(Boolean)
          : undefined;
    if (inner) return inner;
  }
  return undefined;
}

/** The model item with this cstId (the message, for a gather with text). */
export function findItem(story: Story, cstId: number): Item | undefined {
  for (const k of story.knots) {
    const it = find(k.body, cstId) ?? k.stitches.map((s) => find(s.body, cstId)).find(Boolean);
    if (it) return it;
  }
  return find(story.topItems, cstId);
}

/**
 * Who a new message in `knot` is from: the sender of the nearest message
 * before `cstId` (or the last message in the scene), else the scene's lane.
 */
export function defaultSender(d: Derived, knot: string, cstId?: number): string | undefined {
  const k = d.analysis.story.knots.find((x) => x.name === knot);
  if (!k) return undefined;
  const order: Item[] = [];
  const walk = (items: Item[]) => {
    for (const it of items) {
      order.push(it);
      if (it.t === 'choice') walk(it.body);
      if (it.t === 'cond') it.branches.forEach((b) => walk(b.body));
    }
  };
  walk(k.body);
  k.stitches.forEach((s) => walk(s.body));
  const end = cstId === undefined ? order.length : order.findIndex((i) => i.cstId === cstId) + 1;
  for (let i = (end > 0 ? end : order.length) - 1; i >= 0; i--) {
    const it = order[i]!;
    if (it.t === 'message' && it.from) return it.from;
  }
  const card = d.view.cards.find((c) => c.name === knot);
  const chars = d.characters.ok ? d.characters.value : [];
  if (card && chars.some((c) => c.id === card.lane)) return card.lane;
  return chars[0]?.id;
}
