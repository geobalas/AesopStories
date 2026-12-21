/**
 * Endings in the left sidebar (docs/UI_SPEC.md §7): title list; id, title and
 * body (paragraphs separated by blank lines); "Used by"; "Add ending here"
 * for the selected scene; add; delete (blocked while used).
 */
import { useMemo, useState } from 'react';
import { computePatches, isEndingId } from '../../edits';
import { slugify } from '../../format/starter';
import type { Ending } from '../../format/files';
import { useStore } from '../../state/store';
import { endingUses } from '../../view/uses';
import { CommitField } from '../inspector/fields';
import { UseLinks } from './CharactersPanel';

/** A multi-line field that commits on blur (Esc reverts). */
function BodyField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="field">
      <label>Text shown at the end</label>
      <textarea
        data-testid="ending-body"
        rows={6}
        value={draft ?? value}
        placeholder="Paragraphs are separated by a blank line."
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== value) onCommit(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </div>
  );
}

/** Whether "Add ending here" would work in `knot` (a dry run of the op). */
function useCanEnd(knot: string | undefined, id: string): boolean {
  const sources = useStore((s) => s.sources);
  const derived = useStore((s) => s.derived);
  return useMemo(() => {
    if (!knot || !sources || !derived) return false;
    const op = { type: 'addSceneEnding' as const, knot, id };
    return (
      computePatches(sources, derived.parse.cst, derived.analysis.story, op).patches.length > 0
    );
  }, [knot, id, sources, derived]);
}

function EndingRow({
  id,
  ending,
  open,
  onToggle,
}: {
  id: string;
  ending: Ending;
  open: boolean;
  onToggle: () => void;
}) {
  const dispatch = useStore((s) => s.dispatch);
  const story = useStore((s) => s.derived?.analysis.story);
  const selectedScene = useStore((s) => s.selection?.knot);
  const ids = useStore((s) => (s.derived?.endings.ok ? s.derived.endings.value : undefined));
  const uses = useMemo(() => (story ? endingUses(story, id) : []), [story, id]);
  const canEnd = useCanEnd(selectedScene, id);
  return (
    <li className={`fact${open ? ' open' : ''}`} data-testid="ending" data-ending={id}>
      <button type="button" className="fact-head" onClick={onToggle} aria-expanded={open}>
        <span className="character-name">{ending.title}</span>
        <span className="mono muted">{id}</span>
        <span className="count" title="Used by">
          {uses.length}
        </span>
      </button>
      {open ? (
        <div className="fact-body">
          <CommitField
            label={uses.length > 0 ? 'Id (changes every ending tag that uses it)' : 'Id'}
            value={id}
            testId="ending-id"
            check={(v) =>
              !isEndingId(v)
                ? 'Lowercase letters, digits and _ only.'
                : v !== id && ids && v in ids
                  ? `“${v}” is already used.`
                  : undefined
            }
            onCommit={(v) => {
              if (dispatch({ type: 'renameEnding', from: id, to: v }))
                useStore.getState().openSidebarItem({ kind: 'ending', id: v });
            }}
          />
          <CommitField
            label="Title"
            value={ending.title}
            testId="ending-title"
            check={(v) => (v.trim() ? undefined : 'An ending needs a title.')}
            onCommit={(v) =>
              dispatch({ type: 'setEndingField', id, field: 'title', value: v.trim() })
            }
          />
          <BodyField
            value={ending.body}
            onCommit={(v) => dispatch({ type: 'setEndingField', id, field: 'body', value: v })}
          />
          <div className="uses">
            <div className="uses-label">Used by</div>
            <UseLinks uses={uses} empty="no scene yet" />
          </div>
          <div className="actions">
            <button
              type="button"
              className="btn small"
              data-testid="ending-add-here"
              disabled={!canEnd}
              title={
                !selectedScene
                  ? 'Select a scene first'
                  : canEnd
                    ? `Ends the story in ${selectedScene}`
                    : `${selectedScene} goes on to another scene or already has an ending`
              }
              onClick={() =>
                selectedScene && dispatch({ type: 'addSceneEnding', knot: selectedScene, id })
              }
            >
              Add ending here
            </button>
            <button
              type="button"
              className="btn small danger"
              data-testid="ending-delete"
              disabled={uses.length > 0}
              title={
                uses.length > 0
                  ? `Used by ${uses.length} scene${uses.length === 1 ? '' : 's'}`
                  : undefined
              }
              onClick={() => dispatch({ type: 'deleteEnding', id })}
            >
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function AddEnding() {
  const dispatch = useStore((s) => s.dispatch);
  const endings = useStore((s) => (s.derived?.endings.ok ? s.derived.endings.value : undefined));
  const [title, setTitle] = useState('');
  const id = title.trim() ? slugify(title, 'ending') : '';
  const taken = !!endings && id in endings;
  const add = () => {
    if (!id || taken) return;
    if (dispatch({ type: 'addEnding', id, title: title.trim() })) {
      setTitle('');
      useStore.getState().openSidebarItem({ kind: 'ending', id });
    }
  };
  return (
    <div className="add-character" data-testid="add-ending">
      <input
        type="text"
        aria-label="New ending title"
        data-testid="add-ending-title"
        placeholder="New ending title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
        }}
      />
      <button
        type="button"
        className="btn small"
        data-testid="add-ending-button"
        disabled={!id || taken}
        onClick={add}
      >
        + New ending
      </button>
      {id ? (
        <div className={`hint${taken ? ' error' : ''}`}>
          {taken ? (
            `“${id}” is already used.`
          ) : (
            <>
              Id <span className="mono">{id}</span>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function EndingsPanel() {
  const parsed = useStore((s) => s.derived?.endings);
  const openItem = useStore((s) => (s.sidebarItem?.kind === 'ending' ? s.sidebarItem.id : null));
  const openSidebarItem = useStore((s) => s.openSidebarItem);
  if (!parsed) return null;
  return (
    <section className="sidebar-section" data-testid="endings-panel">
      <h4>Endings</h4>
      {!parsed.ok ? (
        <p className="hint error">
          endings.json can't be read ({parsed.error}). Fix it in a text editor to edit endings here.
        </p>
      ) : (
        <>
          {Object.keys(parsed.value).length === 0 ? (
            <p className="muted">
              No endings yet. Add one below, then choose it where the story ends.
            </p>
          ) : null}
          <ul className="facts">
            {Object.entries(parsed.value).map(([id, e]) => (
              <EndingRow
                key={id}
                id={id}
                ending={e}
                open={openItem === id}
                onToggle={() => openSidebarItem(openItem === id ? null : { kind: 'ending', id })}
              />
            ))}
          </ul>
          <AddEnding />
        </>
      )}
    </section>
  );
}
