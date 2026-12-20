/**
 * Inline editing on cards: a message's text, a new message being typed, and
 * the "+" insert menu between items. Components only dispatch EditOps.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { canInsertAt, messageEditText, neighbourItem, type ItemAnchor } from '../../edits';
import { defaultSender, editContextOf, findItem } from '../../state/editing';
import { useStore } from '../../state/store';
import { useCard } from './CardContext';
import { insertAt, type MenuChoice } from './insert';

let editSeq = 0;

function autoSize(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = `${el.scrollHeight}px`;
}

const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

/** Who sends the message currently being edited (for the next one). */
function senderOf(cstId: number, knot: string): string | undefined {
  const d = useStore.getState().derived;
  if (!d) return undefined;
  const it = findItem(d.analysis.story, cstId);
  return (it?.t === 'message' ? it.from : undefined) ?? defaultSender(d, knot, cstId);
}

/** Editing the selected message's text in place. */
export function InlineEditor({
  cstId,
  caret,
}: {
  cstId: number;
  caret?: 'start' | 'end' | number;
}) {
  const { knot } = useCard();
  const [initial] = useState(() => {
    const d = useStore.getState().derived!;
    return messageEditText(editContextOf(d), cstId) ?? { text: '', ink: false };
  });
  const [text, setText] = useState(initial.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const merge = useRef(`inline:${++editSeq}`);
  const done = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    autoSize(el);
    el.focus();
    const at = caret === 'start' ? 0 : typeof caret === 'number' ? caret : initial.text.length;
    el.setSelectionRange(at, at);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentId = () => {
    const e = useStore.getState().editing;
    return e?.mode === 'text' ? e.cstId : cstId;
  };
  // Read the box itself: under load React state can lag a keystroke behind.
  const value = () => ref.current?.value ?? text;
  const commit = () => {
    useStore
      .getState()
      .dispatch(
        { type: 'setMessageText', cstId: currentId(), text: value(), ink: initial.ink },
        { merge: merge.current },
      );
  };
  const finish = () => {
    done.current = true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    const st = useStore.getState();
    const el = e.currentTarget;
    const caretAt = el.selectionStart;
    if (e.key === 'Enter') {
      e.preventDefault();
      const text = value();
      if (!text.trim()) return;
      finish();
      commit();
      const id = currentId();
      const from = senderOf(id, knot);
      const lead = text.length - text.trimStart().length;
      const at = caretAt - lead;
      const body = text.trim();
      if (!initial.ink && at > 0 && at < body.length) {
        st.dispatch({ type: 'splitMessage', cstId: id, at }, { merge: merge.current });
        const sel = useStore.getState().selection;
        st.setEditing(
          sel?.cstId !== undefined ? { mode: 'text', cstId: sel.cstId, caret: 'start' } : null,
        );
      } else {
        const where = at <= 0 && body.length > 0 && caretAt === 0 ? 'before' : 'after';
        st.setEditing({
          mode: 'draft',
          knot,
          anchor: { cstId: id, where },
          ...(from ? { from } : {}),
        });
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish();
      commit();
      st.setEditing(null);
    } else if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0) {
      const d = st.derived!;
      const id = currentId();
      const prev = neighbourItem(editContextOf(d), id, -1);
      if (value().trim() === '') {
        e.preventDefault();
        finish();
        st.dispatch({ type: 'deleteItem', cstId: id });
        const sel = useStore.getState().selection;
        const isMsg = prev?.kind === 'ContentLine' && sel?.cstId !== undefined;
        st.setEditing(isMsg ? { mode: 'text', cstId: sel.cstId!, caret: 'end' } : null);
        return;
      }
      if (prev?.kind !== 'ContentLine' || initial.ink) return;
      const prevText = messageEditText(editContextOf(d), prev.cstId);
      if (!prevText || prevText.ink) return;
      e.preventDefault();
      finish();
      commit();
      const d2 = useStore.getState().derived!;
      const p2 = neighbourItem(editContextOf(d2), currentId(), -1);
      if (
        !p2 ||
        !st.dispatch({ type: 'mergeMessage', cstId: p2.cstId }, { merge: merge.current })
      ) {
        st.setEditing(null);
        return;
      }
      const sel = useStore.getState().selection;
      st.setEditing(
        sel?.cstId !== undefined
          ? { mode: 'text', cstId: sel.cstId, caret: prevText.text.length + 1 }
          : null,
      );
    }
  };

  return (
    <textarea
      ref={ref}
      className="inline-editor nodrag nowheel"
      data-testid="inline-editor"
      value={text}
      rows={1}
      title={initial.ink ? 'This message contains Ink, shown as written' : undefined}
      onChange={(e) => {
        setText(e.target.value);
        autoSize(e.target);
      }}
      onKeyDown={onKeyDown}
      onClick={stop}
      onDoubleClick={stop}
      onBlur={() => {
        if (done.current) return;
        done.current = true;
        commit();
        const ed = useStore.getState().editing;
        if (ed?.mode === 'text') useStore.getState().setEditing(null);
      }}
    />
  );
}

/** A new message being typed; it's written when Enter is pressed. */
export function DraftEditor({ anchor, from }: { anchor: ItemAnchor; from?: string }) {
  const { knot } = useCard();
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const lanes = useStore((s) => s.derived?.view.lanes);
  const chars = useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : []));
  const who = chars.find((c) => c.id === from);
  const color = who?.avatarColor ?? lanes?.find((l) => l.id === from)?.color ?? '#8A8F98';

  /** Adds a message at `at`; returns the anchor after it, if it was added. */
  const addAt = (at: ItemAnchor, text: string): ItemAnchor | undefined => {
    if (!text.trim()) return undefined;
    const st = useStore.getState();
    const ok = st.dispatch({
      type: 'addItem',
      at,
      item: { kind: 'message', text, ...(from ? { from } : {}) },
    });
    const sel = useStore.getState().selection;
    return ok && sel?.cstId !== undefined ? { cstId: sel.cstId, where: 'after' } : undefined;
  };
  /** Moves the draft after the message just added. */
  const continueAt = (next: ItemAnchor) => {
    done.current = true;
    useStore
      .getState()
      .setEditing({ mode: 'draft', knot, anchor: next, ...(from ? { from } : {}) });
  };

  useLayoutEffect(() => {
    ref.current?.focus();
  }, []);

  // Read the box itself: under load React state can lag a keystroke behind.
  const add = (): ItemAnchor | undefined => addAt(anchor, ref.current?.value ?? '');

  return (
    <div
      className="item bubble message draft"
      style={{
        background: `color-mix(in srgb, ${color} 18%, transparent)`,
        borderLeftColor: color,
      }}
    >
      <div className="sender">{who?.name ?? from ?? 'New message'}</div>
      <textarea
        ref={ref}
        className="inline-editor nodrag nowheel"
        data-testid="draft-editor"
        placeholder="Type a message"
        value={text}
        rows={1}
        onChange={(e) => {
          setText(e.target.value);
          autoSize(e.target);
        }}
        onClick={stop}
        onKeyDown={(e) => {
          e.stopPropagation();
          const st = useStore.getState();
          if (e.key === 'Enter') {
            e.preventDefault();
            const next = add();
            if (!next) {
              done.current = true;
              st.setEditing(null);
              return;
            }
            continueAt(next);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            done.current = true;
            add();
            st.setEditing(null);
          }
        }}
        onBlur={() => {
          if (done.current) return;
          done.current = true;
          add();
          const ed = useStore.getState().editing;
          if (ed?.mode === 'draft') useStore.getState().setEditing(null);
        }}
      />
    </div>
  );
}

const MENU: Array<{ choice: MenuChoice; label: string }> = [
  { choice: 'message', label: 'Message' },
  { choice: 'wait', label: 'Wait' },
  { choice: 'busy', label: 'Status: busy' },
  { choice: 'free', label: 'Status: free' },
  { choice: 'unlock', label: 'Unlock a contact' },
  { choice: 'kill', label: 'Status: dies' },
];

/** The thin "+" line between items; clicking it opens the insert menu. */
export function InsertGap({ anchor }: { anchor: ItemAnchor }) {
  const { knot } = useCard();
  const ok = useStore((s) => (s.derived ? canInsertAt(editContextOf(s.derived), anchor) : false));
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  if (!ok) return <div className="insert-gap disabled" />;
  return (
    <div
      ref={ref}
      className={`insert-gap nodrag${open ? ' open' : ''}`}
      onClick={stop}
      onDoubleClick={stop}
    >
      <button
        type="button"
        className="insert-plus"
        data-testid="insert-plus"
        title="Add here"
        aria-label="Add here"
        onClick={() => setOpen((o) => !o)}
      >
        +
      </button>
      {open ? (
        <div className="insert-menu" role="menu">
          {MENU.map((m) => (
            <button
              key={m.choice}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                insertAt(knot, anchor, m.choice);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
