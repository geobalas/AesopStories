/**
 * Insert-menu actions and draft anchors for cards. They only read the store and
 * dispatch EditOps.
 */
import type { ItemAnchor } from '../../edits';
import { defaultSender, findItem } from '../../state/editing';
import { useStore } from '../../state/store';

/** Whether a draft for this list goes at `anchor` (compared by value). */
export function sameAnchor(a: ItemAnchor, b: ItemAnchor): boolean {
  if ('cstId' in a && 'cstId' in b) return a.cstId === b.cstId && a.where === b.where;
  if ('container' in a && 'container' in b)
    return a.container === b.container && a.where === b.where;
  return false;
}

export type MenuChoice = 'message' | 'wait' | 'busy' | 'free' | 'unlock' | 'kill';

/** Runs an insert-menu choice at `anchor`. */
export function insertAt(knot: string, anchor: ItemAnchor, choice: MenuChoice) {
  const st = useStore.getState();
  const d = st.derived;
  if (!d) return;
  const near = 'cstId' in anchor ? anchor.cstId : undefined;
  const from = defaultSender(d, knot, near);
  if (choice === 'message') {
    st.setEditing({ mode: 'draft', knot, anchor, ...(from ? { from } : {}) });
    return;
  }
  if (choice === 'wait') {
    // A wait before a message is that message's "wait before".
    if ('cstId' in anchor && anchor.where === 'before') {
      const it = findItem(d.analysis.story, anchor.cstId);
      if (it?.t === 'message') {
        if (it.tags.some((t) => t.name === 'delay')) st.select({ knot, cstId: anchor.cstId });
        else st.dispatch({ type: 'addTag', cstId: anchor.cstId, body: 'delay:1m' });
        return;
      }
    }
    st.dispatch({ type: 'addItem', at: anchor, item: { kind: 'tags', tags: ['delay:1m'] } });
    return;
  }
  const chars = d.characters.ok ? d.characters.value : [];
  const contact = choice === 'unlock' ? (chars.find((c) => c.id !== from)?.id ?? from) : from;
  if (!contact) return;
  const body = choice === 'busy' ? `busy:${contact}:busy` : `${choice}:${contact}`;
  st.dispatch({ type: 'addItem', at: anchor, item: { kind: 'tags', tags: [body] } });
}
