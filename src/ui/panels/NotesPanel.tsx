/**
 * Story notes (docs/PLAN.md stage 10): a preview at the top of the left sidebar
 * and a large plain-text editor over the canvas. The notes are saved as `//`
 * comments at the top of story.ink; typing is one undo step per editing session.
 */
import { useEffect, useRef } from 'react';
import { useStore } from '../../state/store';
import { useField } from '../inspector/useField';

const PREVIEW_LINES = 4;

export function NotesPanel() {
  const notes = useStore((s) => s.derived?.analysis.story.notes);
  const open = useStore((s) => s.notesOpen);
  const openNotes = useStore((s) => s.openNotes);
  const preview = (notes ?? '').split('\n').slice(0, PREVIEW_LINES).join('\n');
  const empty = (notes ?? '').trim() === '';
  return (
    <section className="sidebar-section notes-section" data-testid="notes-panel">
      <h4>Notes</h4>
      {empty ? (
        <p className="muted">
          Outline, character backgrounds, reminders. The game doesn’t see them.
        </p>
      ) : (
        <p className="notes-preview" data-testid="notes-preview">
          {preview}
        </p>
      )}
      <button
        type="button"
        className="btn small"
        data-testid="open-notes"
        aria-expanded={open}
        onClick={() => openNotes(!open)}
      >
        {open ? 'Close notes' : 'Open notes'}
      </button>
    </section>
  );
}

function NotesEditor() {
  const notes = useStore((s) => s.derived?.analysis.story.notes ?? '');
  const openNotes = useStore((s) => s.openNotes);
  const field = useField(
    notes,
    (text, merge) => {
      useStore.getState().dispatch({ type: 'setNotes', text }, { merge });
    },
    400,
  );
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // Closing unmounts the editor, which saves what is still pending (useField).
  const close = () => openNotes(false);
  // Esc closes the notes wherever the focus is (capture: before other Esc handlers).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      useStore.getState().openNotes(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <div className="notes-editor" role="dialog" aria-label="Story notes" data-testid="notes-editor">
      <header>
        <span>Story notes</span>
        <span className="muted">Saved as comments at the top of story.ink · Esc closes</span>
        <button
          type="button"
          className="btn ghost small"
          title="Close (Esc)"
          aria-label="Close the notes editor"
          data-testid="notes-close"
          onClick={close}
        >
          ✕
        </button>
      </header>
      <textarea
        ref={ref}
        className="notes-text"
        data-testid="notes-text"
        aria-label="Notes"
        placeholder="The story so far, who the characters are, what happens next…"
        spellCheck
        value={field.value}
        onChange={(e) => field.set(e.target.value)}
        onFocus={field.onFocus}
        onBlur={field.onBlur}
      />
    </div>
  );
}

export function NotesOverlay() {
  const open = useStore((s) => s.notesOpen);
  return open ? <NotesEditor /> : null;
}
