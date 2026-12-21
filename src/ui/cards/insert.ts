/**
 * Insert-menu actions and draft anchors for cards. They only read the store and
 * dispatch EditOps.
 */
import { messageAbove, replyAnchorOf, type ItemAnchor } from '../../edits';
import { factType } from '../../semantics';
import { defaultSender, editContextOf, findItem } from '../../state/editing';
import { defaultCondition } from '../inspector/model';
import { useStore } from '../../state/store';

/** Whether a draft for this list goes at `anchor` (compared by value). */
export function sameAnchor(a: ItemAnchor, b: ItemAnchor): boolean {
  if ('cstId' in a && 'cstId' in b) return a.cstId === b.cstId && a.where === b.where;
  if ('container' in a && 'container' in b)
    return a.container === b.container && a.where === b.where;
  return false;
}

export type MenuChoice =
  'message' | 'wait' | 'busy' | 'free' | 'unlock' | 'kill' | 'condition' | 'fact';

/** Runs an insert-menu choice at `anchor`. */
export function insertAt(knot: string, anchor: ItemAnchor, choice: MenuChoice) {
  const st = useStore.getState();
  const d = st.derived;
  if (!d) return;
  const near = 'cstId' in anchor ? anchor.cstId : undefined;
  const from = defaultSender(d, knot, near);
  if (choice === 'message' || choice === 'condition') {
    const condition = choice === 'condition' ? defaultCondition(d.analysis.story, knot) : undefined;
    st.setEditing({
      mode: 'draft',
      knot,
      anchor,
      ...(from ? { from } : {}),
      ...(condition !== undefined ? { condition } : {}),
    });
    return;
  }
  if (choice === 'fact') {
    const fact = d.analysis.story.vars.find((v) => !v.isConst);
    if (!fact) return;
    if (
      st.dispatch({
        type: 'addItem',
        at: anchor,
        item: { kind: 'set', name: fact.name, value: changedValue(fact.value) },
      })
    ) {
      st.setPanels({ inspectorOpen: true });
    }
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
  // A status goes on the message above: the game applies it after that message.
  const above = messageAbove(editContextOf(d), anchor);
  const message = above ? findItem(d.analysis.story, above.id) : undefined;
  if (message?.t !== 'message') return;
  if (message.tags.some((t) => t.name === choice)) {
    st.select({ knot, cstId: message.cstId });
    return;
  }
  const sender = message.from ?? from;
  const chars = d.characters.ok ? d.characters.value : [];
  const contact = choice === 'unlock' ? (chars.find((c) => c.id !== sender)?.id ?? sender) : sender;
  if (!contact) return;
  const body = choice === 'busy' ? `busy:${contact}:busy` : `${choice}:${contact}`;
  st.dispatch({ type: 'addTag', cstId: message.cstId, body });
}

/** Adds a reply at `anchor` and puts the cursor in its label. */
export function addReplyAt(anchor: ItemAnchor) {
  const st = useStore.getState();
  if (!st.derived) return;
  const ra = replyAnchorOf(editContextOf(st.derived), anchor);
  if (ra && st.dispatch({ type: 'addReply', at: ra, reply: { label: 'New reply' } })) {
    st.setPanels({ inspectorOpen: true });
    st.requestFocus('reply-label');
  }
}

/**
 * Adds a rejoin point after the last reply `after`, then opens a message
 * draft below it: what every reply above leads to.
 */
export function addRejoinAt(knot: string, after: number) {
  const st = useStore.getState();
  if (!st.dispatch({ type: 'addRejoin', after })) return;
  const s = useStore.getState();
  const gather = s.selection?.cstId;
  if (!s.derived || gather === undefined) return;
  const from = defaultSender(s.derived, knot, gather);
  s.setEditing({
    mode: 'draft',
    knot,
    anchor: { cstId: gather, where: 'after' },
    ...(from ? { from } : {}),
  });
}

/** A first value for a new "set story fact": the opposite / next / same as its start. */
export function changedValue(start: string): string {
  const v = start.trim();
  switch (factType(v)) {
    case 'bool':
      return v === 'true' ? 'false' : 'true';
    case 'number':
      return String(Number(v) + 1);
    default:
      return v;
  }
}
