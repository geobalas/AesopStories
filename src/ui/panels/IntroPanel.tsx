/**
 * The intro in the left sidebar (docs/UI_SPEC.md §7): the fullscreen lines the
 * game shows before the chat opens, as numbered cards. Click a card to edit
 * it; drag or Alt+↑/↓ to reorder; "+" adds a screen; Delete removes one.
 * Ids are never shown. Every change is an edit op on intro.json (undoable).
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { IntroScreen } from '../../format/files';
import { useStore } from '../../state/store';
import { useField } from '../inspector/useField';

const NEEDS_ONE = 'The game needs at least one intro screen.';

/** The game shows a screen's text as one paragraph: line breaks become spaces. */
const oneLine = (s: string) => s.replace(/\r?\n/g, ' ');

function deleteScreen(index: number, count: number) {
  const st = useStore.getState();
  if (!st.dispatch({ type: 'deleteIntroScreen', index })) return;
  st.showToast(count === 1 ? NEEDS_ONE : 'Intro screen deleted.');
}

function ScreenEditor({
  index,
  text,
  onDone,
}: {
  index: number;
  text: string;
  onDone: () => void;
}) {
  const field = useField(text, (value, merge) => {
    useStore.getState().dispatch({ type: 'setIntroText', index, text: value }, { merge });
  });
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [field.value]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      className="intro-text-input"
      data-testid="intro-text"
      aria-label={`Text of intro screen ${index + 1}`}
      rows={1}
      placeholder="What the player reads on this screen"
      value={field.value}
      onChange={(e) => field.set(oneLine(e.target.value))}
      onFocus={field.onFocus}
      onBlur={() => {
        field.onBlur();
        onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        // Enter and Esc commit (the game has no line breaks within a screen).
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          ref.current?.blur();
        }
      }}
    />
  );
}

function ScreenCard({
  screen,
  index,
  count,
  editing,
  setEditing,
  focusCard,
  dragFrom,
  setDragFrom,
  cardRef,
}: {
  screen: IntroScreen;
  index: number;
  count: number;
  editing: boolean;
  setEditing: (index: number | null) => void;
  focusCard: (index: number) => void;
  dragFrom: number | null;
  setDragFrom: (index: number | null) => void;
  cardRef: (el: HTMLLIElement | null) => void;
}) {
  const dispatch = useStore((s) => s.dispatch);
  const [menu, setMenu] = useState(false);
  const [over, setOver] = useState(false);
  const move = (to: number) => {
    if (dispatch({ type: 'moveIntroScreen', from: index, to })) focusCard(to);
  };
  const add = (at: number) => {
    if (dispatch({ type: 'addIntroScreen', at })) setEditing(at);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    if (editing || e.target !== e.currentTarget || e.metaKey || e.ctrlKey) return;
    // The canvas has single-key shortcuts too: keys typed on a card are the card's.
    e.stopPropagation();
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(index + (e.key === 'ArrowUp' ? -1 : 1));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteScreen(index, count);
      if (count > 1) focusCard(Math.min(index, count - 2));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      setEditing(index);
    }
  };
  const empty = screen.text.trim() === '';
  return (
    <li
      ref={cardRef}
      className={`intro-screen${editing ? ' editing' : ''}${over ? ' drop' : ''}${dragFrom === index ? ' dragging' : ''}`}
      data-testid="intro-screen"
      data-index={index}
      tabIndex={0}
      aria-label={`Intro screen ${index + 1} of ${count}`}
      draggable={!editing}
      onKeyDown={onKeyDown}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        setDragFrom(index);
      }}
      onDragEnd={() => setDragFrom(null)}
      onDragOver={(e) => {
        if (dragFrom === null) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (dragFrom !== null && dragFrom !== index) {
          if (dispatch({ type: 'moveIntroScreen', from: dragFrom, to: index })) focusCard(index);
        }
        setDragFrom(null);
      }}
    >
      <span className="intro-number" aria-hidden>
        {index + 1}
      </span>
      {editing ? (
        <ScreenEditor index={index} text={screen.text} onDone={() => setEditing(null)} />
      ) : (
        <button
          type="button"
          className={`intro-text${empty ? ' muted' : ''}`}
          data-testid="intro-screen-text"
          title="Click to edit"
          onClick={() => setEditing(index)}
        >
          {empty ? 'No text yet' : screen.text}
        </button>
      )}
      <div className="intro-menu-wrap">
        <button
          type="button"
          className="btn ghost small"
          aria-label={`More for intro screen ${index + 1}`}
          aria-expanded={menu}
          data-testid="intro-menu"
          onClick={() => setMenu(!menu)}
          onBlur={(e) => {
            if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) setMenu(false);
          }}
        >
          ⋯
        </button>
        {menu ? (
          <div className="intro-menu" role="menu" onClick={() => setMenu(false)}>
            <button type="button" role="menuitem" onClick={() => add(index)}>
              Add screen above
            </button>
            <button type="button" role="menuitem" onClick={() => add(index + 1)}>
              Add screen below
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={index === 0}
              onClick={() => move(index - 1)}
            >
              Move up <kbd>Alt+↑</kbd>
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={index === count - 1}
              onClick={() => move(index + 1)}
            >
              Move down <kbd>Alt+↓</kbd>
            </button>
            <button
              type="button"
              role="menuitem"
              className="danger"
              data-testid="intro-delete"
              onClick={() => deleteScreen(index, count)}
            >
              Delete <kbd>Del</kbd>
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export function IntroPanel() {
  const parsed = useStore((s) => s.derived?.intro);
  const focus = useStore((s) => s.introFocus);
  const dispatch = useStore((s) => s.dispatch);
  const previewIntro = useStore((s) => s.previewIntro);
  const [editing, setEditing] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** A card to focus once the edit that moved it has re-rendered the list. */
  const pendingFocus = useRef<number | null>(null);
  const section = useRef<HTMLElement>(null);
  const cards = useRef<Array<HTMLLIElement | null>>([]);
  const addButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (pendingFocus.current === null) return;
    cards.current[pendingFocus.current]?.focus();
    pendingFocus.current = null;
  });

  // A problem was clicked (or a quick fix ran): show the panel and the screen.
  useEffect(() => {
    if (!focus) return;
    section.current?.scrollIntoView?.({ block: 'nearest' });
    const card = focus.index !== null ? cards.current[focus.index] : null;
    if (card) {
      card.scrollIntoView?.({ block: 'nearest' });
      card.focus();
    } else addButton.current?.focus();
  }, [focus]);

  if (!parsed) return null;
  const screens = parsed.ok ? parsed.value.screens : [];
  const add = (at?: number) => {
    const index = at ?? screens.length;
    if (dispatch({ type: 'addIntroScreen', ...(at !== undefined ? { at } : {}) })) {
      setEditing(index);
    }
  };

  return (
    <section ref={section} className="sidebar-section intro-section" data-testid="intro-panel">
      <div className="intro-title">
        <h4>Intro</h4>
        {parsed.ok && screens.length > 0 ? (
          <button
            type="button"
            className="btn ghost small"
            data-testid="intro-preview"
            title="Play the intro in the preview"
            onClick={previewIntro}
          >
            ▶ Preview
          </button>
        ) : null}
      </div>
      {!parsed.ok ? (
        <p className="hint error" data-testid="intro-unreadable">
          intro.json can’t be read ({parsed.error}). Fix it in a text editor to edit the intro here.
          The game won’t start until it’s fixed.
        </p>
      ) : screens.length === 0 ? (
        <div className="intro-empty" data-testid="intro-empty">
          <p className="muted">
            The game needs an intro: a few fullscreen lines the player taps through before the chat
            opens.
          </p>
          <button
            ref={addButton}
            type="button"
            className="btn small"
            data-testid="intro-add-first"
            onClick={() => add()}
          >
            Add intro screen
          </button>
        </div>
      ) : (
        <>
          <ol className="intro-screens">
            {screens.map((s, i) => (
              <IntroRow key={i} first={i === 0} onInsert={() => add(i)}>
                <ScreenCard
                  screen={s}
                  index={i}
                  count={screens.length}
                  editing={editing === i}
                  setEditing={setEditing}
                  focusCard={(index) => {
                    pendingFocus.current = index;
                  }}
                  dragFrom={dragFrom}
                  setDragFrom={setDragFrom}
                  cardRef={(el) => {
                    cards.current[i] = el;
                  }}
                />
              </IntroRow>
            ))}
          </ol>
          <button
            ref={addButton}
            type="button"
            className="btn small"
            data-testid="intro-add"
            onClick={() => add()}
          >
            + Add screen
          </button>
        </>
      )}
    </section>
  );
}

/** A card, with a "+" above it that inserts a screen there (not above the first). */
function IntroRow({
  first,
  onInsert,
  children,
}: {
  first: boolean;
  onInsert: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {first ? null : (
        <li className="intro-insert">
          <button
            type="button"
            className="intro-insert-btn"
            data-testid="intro-insert"
            title="Add a screen here"
            aria-label="Add a screen here"
            onClick={onInsert}
          >
            +
          </button>
        </li>
      )}
      {children}
    </>
  );
}
