/**
 * Inline editing on cards: a message's text, a new message being typed, and
 * the "+" insert menu between items. Components only dispatch EditOps.
 */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  endingContainer,
  messageAbove,
  insertOptions,
  messageEditText,
  neighbourItem,
  type ItemAnchor,
} from '../../edits';
import { defaultSender, editContextOf, findItem } from '../../state/editing';
import type { Character } from '../../format/files';
import { useStore } from '../../state/store';
import type { Derived } from '../../view/derive';
import { useCard } from './CardContext';
import { addRejoinAt, addReplyAt, insertAt, type MenuChoice } from './insert';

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
export function DraftEditor({
  anchor,
  from,
  condition,
}: {
  anchor: ItemAnchor;
  from?: string;
  /** Set for the first message of a new condition block. */
  condition?: string;
}) {
  const { knot } = useCard();
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const lanes = useStore((s) => s.derived?.view.lanes);
  const chars = useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : NO_CHARS));
  const who = chars.find((c) => c.id === from);
  const color = who?.avatarColor ?? lanes?.find((l) => l.id === from)?.color ?? '#8A8F98';

  /** Adds a message at `at`; returns the anchor after it, if it was added. */
  const addAt = (at: ItemAnchor, text: string): ItemAnchor | undefined => {
    if (!text.trim()) return undefined;
    const st = useStore.getState();
    const ok = st.dispatch({
      type: 'addItem',
      at,
      item:
        condition !== undefined
          ? { kind: 'condition', condition, text, ...(from ? { from } : {}) }
          : { kind: 'message', text, ...(from ? { from } : {}) },
    });
    const after = useStore.getState();
    const sel = after.selection;
    if (!ok || sel?.cstId === undefined) return undefined;
    if (condition === undefined) return { cstId: sel.cstId, where: 'after' };
    // Keep typing inside the new block, after its first message.
    const block = after.derived?.nodes.get(sel.cstId);
    const first =
      block?.kind === 'CondBlock'
        ? block.branches[0]?.children.find((c) => c.kind === 'ContentLine')
        : undefined;
    return first ? { cstId: first.id, where: 'after' } : undefined;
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
      {condition !== undefined ? (
        <div className="cond-chip" title="A new condition: change it in the inspector afterwards">
          if {condition}
        </div>
      ) : null}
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

const NO_CHARS: Character[] = [];

const LINE_MENU: Array<{ choice: MenuChoice; label: string }> = [
  { choice: 'message', label: 'Message' },
  { choice: 'wait', label: 'Wait' },
  { choice: 'condition', label: 'Condition' },
];
const STATUS_MENU: Array<{ choice: MenuChoice; label: string }> = [
  { choice: 'busy', label: 'Status: busy' },
  { choice: 'free', label: 'Status: free' },
  { choice: 'unlock', label: 'Unlock a contact' },
  { choice: 'kill', label: 'Status: dies' },
];

type Panel = 'main' | 'scenes' | 'endings';

/** What the "+" at each place offers, worked out once per story state (there can be hundreds). */
const gapCache = new WeakMap<Derived, Map<string, number>>();

function gapBits(d: Derived, anchor: ItemAnchor): number {
  let cache = gapCache.get(d);
  if (!cache) gapCache.set(d, (cache = new Map()));
  const key =
    'cstId' in anchor ? `${anchor.cstId}${anchor.where}` : `c${anchor.container}${anchor.where}`;
  let bits = cache.get(key);
  if (bits === undefined) {
    const ctx = editContextOf(d);
    const o = insertOptions(ctx, anchor);
    const ending = !o.leave && endingContainer(ctx, anchor) !== undefined;
    const status = o.lines && messageAbove(ctx, anchor) !== undefined;
    bits =
      (o.lines ? 1 : 0) |
      (o.reply ? 2 : 0) |
      (o.leave ? 4 : 0) |
      (o.rejoin ? 8 : 0) |
      (ending ? 16 : 0) |
      (status ? 32 : 0);
    cache.set(key, bits);
  }
  return bits;
}

/** The thin "+" line between items; clicking it opens the insert menu. */
export function InsertGap({ anchor }: { anchor: ItemAnchor }) {
  const { knot } = useCard();
  // A number, not an object: store selectors must return stable values.
  const bits = useStore((s) => (s.derived ? gapBits(s.derived, anchor) : 0));
  const options = {
    lines: (bits & 1) > 0,
    reply: (bits & 2) > 0,
    leave: (bits & 4) > 0,
    rejoin: (bits & 8) > 0,
    /** Name the ending of the `-> END` that closes this scene or reply. */
    ending: (bits & 16) > 0,
    /** A message directly above to put a status on. */
    status: (bits & 32) > 0,
  };
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>('main');
  const hasFacts = useStore((s) => s.derived?.analysis.story.vars.some((v) => !v.isConst) ?? false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  if (bits === 0) {
    return <div className="insert-gap disabled" />;
  }
  const done = () => {
    setOpen(false);
    setPanel('main');
  };
  const item = (key: string, label: string, run: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      onClick={() => {
        done();
        run();
      }}
    >
      {label}
    </button>
  );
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
        onClick={() => {
          setPanel('main');
          setOpen((o) => !o);
        }}
      >
        +
      </button>
      {open ? (
        <div className="insert-menu" role="menu">
          {panel === 'main' ? (
            <>
              {options.lines
                ? LINE_MENU.map((m) =>
                    item(m.choice, m.label, () => insertAt(knot, anchor, m.choice)),
                  )
                : null}
              {options.reply ? item('reply', 'Reply', () => addReplyAt(anchor)) : null}
              {options.rejoin && 'cstId' in anchor
                ? item('rejoin', 'Rejoin point', () => addRejoinAt(knot, anchor.cstId))
                : null}
              {options.leave ? (
                <button type="button" role="menuitem" onClick={() => setPanel('scenes')}>
                  Go to scene…
                </button>
              ) : null}
              {options.leave || options.ending ? (
                <button type="button" role="menuitem" onClick={() => setPanel('endings')}>
                  Ending…
                </button>
              ) : null}
              {options.lines ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasFacts}
                  title={hasFacts ? undefined : 'Add a story fact first (Story facts, on the left)'}
                  onClick={() => {
                    done();
                    insertAt(knot, anchor, 'fact');
                  }}
                >
                  Set story fact
                </button>
              ) : null}
              {options.lines
                ? STATUS_MENU.map((m) => (
                    <button
                      key={m.choice}
                      type="button"
                      role="menuitem"
                      disabled={!options.status}
                      title={
                        options.status
                          ? 'Happens after the message above'
                          : 'A status happens after a message: add it below one'
                      }
                      onClick={() => {
                        done();
                        insertAt(knot, anchor, m.choice);
                      }}
                    >
                      {m.label}
                    </button>
                  ))
                : null}
            </>
          ) : panel === 'scenes' ? (
            <TargetList
              onPick={(target) => {
                done();
                useStore
                  .getState()
                  .dispatch({ type: 'addItem', at: anchor, item: { kind: 'divert', target } });
              }}
            />
          ) : (
            <EndingList
              onPick={(ending) => {
                done();
                const st = useStore.getState();
                if (options.leave) {
                  st.dispatch({ type: 'addItem', at: anchor, item: { kind: 'ending', ending } });
                  return;
                }
                // Before the `-> END` that is already there.
                const container = st.derived
                  ? endingContainer(editContextOf(st.derived), anchor)
                  : undefined;
                if (container !== undefined)
                  st.dispatch({ type: 'setEndingAt', container, id: ending });
              }}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Scenes to go to, for the insert menu. */
function TargetList({ onPick }: { onPick: (target: string) => void }) {
  const knots = useStore((s) => s.derived?.analysis.story.knots);
  const scenes = (knots ?? []).map((k) => k.name);
  return (
    <div className="menu-list" data-testid="scene-list">
      <div className="menu-title">Go to scene</div>
      {scenes.map((k) => (
        <button key={k} type="button" role="menuitem" onClick={() => onPick(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}

/** Endings from endings.json, for the insert menu. */
function EndingList({ onPick }: { onPick: (id: string) => void }) {
  const endings = useStore((s) => (s.derived?.endings.ok ? s.derived.endings.value : undefined));
  const ids = Object.keys(endings ?? {});
  return (
    <div className="menu-list" data-testid="ending-list">
      <div className="menu-title">Ending</div>
      {ids.length === 0 ? (
        <p className="muted">No endings yet. Add one under Endings, on the left.</p>
      ) : (
        ids.map((id) => (
          <button key={id} type="button" role="menuitem" onClick={() => onPick(id)}>
            {endings![id]!.title || id}
          </button>
        ))
      )}
    </div>
  );
}
