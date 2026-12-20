/**
 * The card header's ⋯ menu (docs/UI_SPEC.md §4): Rename, Duplicate, Edit as
 * Ink, Set as start of <character>, Delete.
 * Deleting a scene other scenes go to asks first, and then removes those links.
 */
import { useEffect, useRef, useState } from 'react';
import { incomingRefs, takenNames, uniqueName } from '../../edits';
import { editContextOf } from '../../state/editing';
import type { Character } from '../../format/files';
import { useStore } from '../../state/store';

export function CardMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);

  const st = () => useStore.getState();
  const close = () => {
    setOpen(false);
    setConfirm(null);
  };
  return (
    <div
      ref={ref}
      className="card-menu nodrag"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="card-menu-button"
        aria-label={`Scene actions for ${name}`}
        aria-expanded={open}
        data-testid="card-menu"
        onClick={() => {
          setConfirm(null);
          setOpen((o) => !o);
        }}
      >
        ⋯
      </button>
      {open ? (
        <div className="insert-menu card-menu-list" role="menu">
          {confirm === null ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  st().setPanels({ inspectorOpen: true });
                  st().select({ knot: name });
                  st().requestFocus('scene-name');
                }}
              >
                Rename…
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  const d = st().derived;
                  if (!d) return;
                  const newName = uniqueName(`${name}_copy`, takenNames(editContextOf(d)));
                  if (st().dispatch({ type: 'duplicateScene', name, newName })) {
                    st().select({ knot: newName });
                  }
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  st().openRawEditor(name);
                }}
              >
                Edit as Ink…
              </button>
              {open ? <StartOf name={name} onDone={close} /> : null}
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  const d = st().derived;
                  if (!d) return;
                  const refs = incomingRefs(editContextOf(d), name).length;
                  if (refs > 0) {
                    setConfirm(refs);
                    return;
                  }
                  close();
                  st().dispatch({ type: 'deleteScene', name });
                }}
              >
                Delete
              </button>
            </>
          ) : (
            <div className="menu-confirm" role="alertdialog">
              <p>
                {confirm} link{confirm === 1 ? '' : 's'} go{confirm === 1 ? 'es' : ''} to this
                scene. Delete it and remove {confirm === 1 ? 'that link' : 'those links'}?
              </p>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onClick={() => {
                  close();
                  st().dispatch({ type: 'deleteScene', name, force: true });
                }}
              >
                Delete scene and links
              </button>
              <button type="button" role="menuitem" onClick={close}>
                Cancel
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

const NO_CHARS: Character[] = [];

/** "Set as start of <character>" for each character this scene doesn't start yet. */
function StartOf({ name, onDone }: { name: string; onDone: () => void }) {
  const chars = useStore((s) => (s.derived?.characters.ok ? s.derived.characters.value : NO_CHARS));
  const roots = useStore((s) => s.derived?.analysis.graph.roots);
  return (
    <>
      {chars
        .filter((c) => !roots?.some((r) => r.contact === c.id && r.knot === name))
        .map((c) => (
          <button
            key={c.id}
            type="button"
            role="menuitem"
            onClick={() => {
              onDone();
              useStore.getState().dispatch({ type: 'setRoot', contact: c.id, knot: name });
            }}
          >
            Set as start of {c.name}
          </button>
        ))}
    </>
  );
}
