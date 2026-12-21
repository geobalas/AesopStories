/**
 * Characters in the left sidebar (docs/UI_SPEC.md §7): colour, name, id,
 * "starts unlocked", message count; edit, reorder (drag or ↑↓), delete
 * (blocked while used), start scene; add a character with its first scene.
 */
import { useMemo, useState } from 'react';
import { CHARACTER_COLORS, freeColor } from '../../edits';
import { CONTACT_ID_RE, ROOT_SUFFIX } from '../../format/contract';
import { slugify } from '../../format/starter';
import type { Character } from '../../format/files';
import type { ResolvedRoot } from '../../format/contract';
import { useStore } from '../../state/store';
import { characterUses, messageCounts, type Use } from '../../view/uses';
import { CommitField } from '../inspector/fields';

const NO_CHARS: Character[] = [];
const NO_ROOTS: ResolvedRoot[] = [];

export function UseLinks({ uses, empty }: { uses: Use[]; empty: string }) {
  const select = useStore((s) => s.select);
  if (uses.length === 0) return <div className="muted">{empty}</div>;
  return (
    <>
      {uses.slice(0, 12).map((u) => (
        <button
          key={u.cstId}
          type="button"
          className="use-link"
          title={`Go to ${u.knot}`}
          onClick={() => select({ knot: u.knot, cstId: u.cstId }, true)}
        >
          <span className="mono">{u.knot}</span> · {u.text}
        </button>
      ))}
      {uses.length > 12 ? <div className="muted">and {uses.length - 12} more</div> : null}
    </>
  );
}

function ColorPicker({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  const custom = !CHARACTER_COLORS.includes(value.toUpperCase());
  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {CHARACTER_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value.toUpperCase() === c}
          aria-label={c}
          className="swatch"
          style={{ background: c }}
          onClick={() => onPick(c)}
        />
      ))}
      <label className={`swatch custom${custom ? ' on' : ''}`} title="Another colour">
        <input
          type="color"
          aria-label="Another colour"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#888888'}
          onChange={(e) => onPick(e.target.value.toUpperCase())}
        />
      </label>
    </div>
  );
}

const rootNote = (r: ResolvedRoot | undefined) =>
  !r
    ? 'No start scene yet.'
    : r.via === 'convention'
      ? 'Found by its name.'
      : r.via === 'topDivert'
        ? 'The story starts there.'
        : undefined;

function CharacterRow({
  c,
  index,
  count,
  open,
  onToggle,
  dragging,
  onDragStart,
  onDropAt,
}: {
  c: Character;
  index: number;
  count: number;
  open: boolean;
  onToggle: () => void;
  dragging: boolean;
  onDragStart: () => void;
  onDropAt: (index: number) => void;
}) {
  const dispatch = useStore((s) => s.dispatch);
  const story = useStore((s) => s.derived?.analysis.story);
  const roots = useStore((s) => s.derived?.analysis.graph.roots ?? NO_ROOTS);
  const chars = useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : NO_CHARS));
  const knots = story?.knots;
  const uses = useMemo(
    () => (story && open ? characterUses(story, c.id) : []),
    [story, open, c.id],
  );
  const root = roots.find((r) => r.contact === c.id);
  const [over, setOver] = useState(false);
  const counted = story ? characterUses(story, c.id).length : 0;
  return (
    <li
      className={`character${open ? ' open' : ''}${over ? ' drop' : ''}${dragging ? ' dragging' : ''}`}
      data-testid="character"
      data-character={c.id}
      draggable={!open}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', c.id);
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDropAt(index);
      }}
    >
      <div className="character-head">
        <button type="button" className="fact-head" onClick={onToggle} aria-expanded={open}>
          <span className="dot" style={{ background: c.avatarColor }} />
          <span className="character-name">{c.name}</span>
          <span className="mono muted">{c.id}</span>
          <span className="count" title="Messages">
            {count}
          </span>
        </button>
        <label
          className="unlocked"
          title="Starts unlocked: the player can text them from the start"
        >
          <input
            type="checkbox"
            data-testid="character-unlocked"
            checked={c.startsUnlocked}
            onChange={(e) =>
              dispatch({
                type: 'setCharacterField',
                id: c.id,
                field: 'startsUnlocked',
                value: e.target.checked,
              })
            }
          />
          <span className="unlocked-label">unlocked</span>
        </label>
      </div>
      {open ? (
        <div className="fact-body">
          <CommitField
            label="Name"
            value={c.name}
            testId="character-name"
            check={(v) => (v.trim() ? undefined : 'A character needs a name.')}
            onCommit={(v) =>
              dispatch({ type: 'setCharacterField', id: c.id, field: 'name', value: v.trim() })
            }
          />
          <CommitField
            label={counted > 0 ? 'Id (changes every tag that uses it)' : 'Id'}
            value={c.id}
            testId="character-id"
            check={(v) =>
              !CONTACT_ID_RE.test(v)
                ? 'Lowercase letters, digits and _ only.'
                : v !== c.id && chars.some((x) => x.id === v)
                  ? `“${v}” is already used.`
                  : undefined
            }
            preview={(v) =>
              counted > 0 && v !== c.id
                ? `Updates ${counted} item${counted === 1 ? '' : 's'}.`
                : undefined
            }
            onCommit={(v) => {
              if (dispatch({ type: 'changeCharacterId', from: c.id, to: v }))
                useStore.getState().openSidebarItem({ kind: 'character', id: v });
            }}
          />
          <div className="field">
            <label>Colour</label>
            <ColorPicker
              value={c.avatarColor}
              onPick={(v) =>
                dispatch({ type: 'setCharacterField', id: c.id, field: 'avatarColor', value: v })
              }
            />
          </div>
          <div className="field">
            <label htmlFor={`root-${c.id}`}>Conversation starts in</label>
            <select
              id={`root-${c.id}`}
              data-testid="character-root"
              value={root?.knot ?? ''}
              onChange={(e) =>
                dispatch({
                  type: 'setRoot',
                  contact: c.id,
                  ...(e.target.value ? { knot: e.target.value } : {}),
                })
              }
            >
              <option value="">—</option>
              {knots?.map((k) => (
                <option key={k.name} value={k.name}>
                  {k.name}
                </option>
              ))}
            </select>
            {rootNote(root) ? <div className="hint">{rootNote(root)}</div> : null}
          </div>
          <div className="uses">
            <div className="uses-label">Used in</div>
            <UseLinks uses={uses} empty="nowhere yet" />
          </div>
          <div className="actions">
            <button
              type="button"
              className="btn small ghost"
              disabled={index === 0}
              title="Move this lane up"
              onClick={() => dispatch({ type: 'moveCharacter', id: c.id, to: index - 1 })}
            >
              ↑
            </button>
            <button
              type="button"
              className="btn small ghost"
              disabled={index === chars.length - 1}
              title="Move this lane down"
              onClick={() => dispatch({ type: 'moveCharacter', id: c.id, to: index + 1 })}
            >
              ↓
            </button>
            <button
              type="button"
              className="btn small danger"
              data-testid="character-delete"
              disabled={counted > 0}
              title={
                counted > 0 ? `Used in ${counted} place${counted === 1 ? '' : 's'}` : undefined
              }
              onClick={() => dispatch({ type: 'deleteCharacter', id: c.id })}
            >
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function AddCharacter() {
  const dispatch = useStore((s) => s.dispatch);
  const chars = useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : NO_CHARS));
  const knots = useStore((s) => s.derived?.analysis.story.knots);
  const charactersText = useStore((s) => s.sources?.characters ?? '');
  const [name, setName] = useState('');
  const [idDraft, setIdDraft] = useState<string | null>(null);
  const [scene, setScene] = useState(true);
  const id = idDraft ?? (name.trim() ? slugify(name, 'contact') : '');
  const problem = !id
    ? undefined
    : !CONTACT_ID_RE.test(id)
      ? 'Lowercase letters, digits and _ only.'
      : chars.some((c) => c.id === id)
        ? `“${id}” is already used.`
        : undefined;
  const sceneTaken = knots?.some((k) => k.name === id + ROOT_SUFFIX) ?? false;
  const add = () => {
    if (!name.trim() || !id || problem) return;
    const ok = dispatch({
      type: 'newCharacter',
      id,
      name: name.trim(),
      avatarColor: freeColor(charactersText),
      startScene: scene && !sceneTaken,
    });
    if (ok) {
      setName('');
      setIdDraft(null);
      useStore.getState().openSidebarItem({ kind: 'character', id });
    }
  };
  return (
    <div className="add-character" data-testid="add-character">
      <input
        type="text"
        aria-label="New character name"
        data-testid="add-character-name"
        placeholder="New character"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
        }}
      />
      {name.trim() ? (
        <>
          <label className="inline-field">
            Id
            <input
              type="text"
              className="mono"
              data-testid="add-character-id"
              value={id}
              onChange={(e) => setIdDraft(e.target.value)}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              data-testid="add-character-scene"
              checked={scene && !sceneTaken}
              disabled={sceneTaken}
              onChange={(e) => setScene(e.target.checked)}
            />
            Start scene <span className="mono">{id + ROOT_SUFFIX}</span>
          </label>
        </>
      ) : null}
      <button
        type="button"
        className="btn small"
        data-testid="add-character-button"
        disabled={!name.trim() || !id || !!problem}
        onClick={add}
      >
        + New character
      </button>
      {problem ? <div className="hint error">{problem}</div> : null}
    </div>
  );
}

export function CharactersPanel() {
  const parsed = useStore((s) => s.derived?.characters);
  const story = useStore((s) => s.derived?.analysis.story);
  const openItem = useStore((s) => (s.sidebarItem?.kind === 'character' ? s.sidebarItem.id : null));
  const openSidebarItem = useStore((s) => s.openSidebarItem);
  const dispatch = useStore((s) => s.dispatch);
  const [dragged, setDragged] = useState<string | null>(null);
  const counts = useMemo(() => (story ? messageCounts(story) : new Map<string, number>()), [story]);
  if (!parsed) return null;
  return (
    <section className="sidebar-section" data-testid="characters-panel">
      <h4>Characters</h4>
      {!parsed.ok ? (
        <p className="hint error">
          characters.json can't be read ({parsed.error}). Fix it in a text editor to edit characters
          here.
        </p>
      ) : (
        <>
          {parsed.value.length === 0 ? (
            <p className="muted">No characters yet. Every message is sent by one: add one below.</p>
          ) : null}
          <ul className="facts">
            {parsed.value.map((c, i) => (
              <CharacterRow
                key={c.id}
                c={c}
                index={i}
                count={counts.get(c.id) ?? 0}
                open={openItem === c.id}
                onToggle={() =>
                  openSidebarItem(openItem === c.id ? null : { kind: 'character', id: c.id })
                }
                dragging={dragged === c.id}
                onDragStart={() => setDragged(c.id)}
                onDropAt={(to) => {
                  if (dragged) dispatch({ type: 'moveCharacter', id: dragged, to });
                  setDragged(null);
                }}
              />
            ))}
          </ul>
          <AddCharacter />
        </>
      )}
    </section>
  );
}
