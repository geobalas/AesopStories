/**
 * "New scene" popover (docs/UI_SPEC.md §5): opened by dropping a reply's
 * handle on empty canvas, or by N. The name field is focused and filled with a
 * slug of the reply text; Enter creates the scene at the drop point (wired to
 * the reply), Esc or clicking away cancels.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { slugify, takenNames, uniqueName } from '../../edits';
import { editContextOf } from '../../state/editing';
import { useStore } from '../../state/store';

export interface NewSceneRequest {
  /** Where to show the popover (viewport coordinates). */
  screen: { x: number; y: number };
  /** Where the new card goes (canvas coordinates). */
  pos: { x: number; y: number };
  suggested: string;
  /** The scene the new one is written after. */
  after?: string;
  /** The reply or divert to point at the new scene. */
  wire?: number;
  /** Cards without a saved position, saved where they are so they don't move. */
  pin?: Array<{ knot: string; x: number; y: number }>;
}

export function NewScenePopover({
  request,
  onClose,
}: {
  request: NewSceneRequest;
  onClose: () => void;
}) {
  const [text, setText] = useState(request.suggested);
  const ref = useRef<HTMLInputElement>(null);
  const derived = useStore((s) => s.derived);
  const taken = derived ? takenNames(editContextOf(derived)) : new Set<string>();
  const name = uniqueName(slugify(text), taken);

  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const create = () => {
    const st = useStore.getState();
    const ok = st.dispatch({
      type: 'createScene',
      name,
      ...(request.after !== undefined ? { after: request.after } : {}),
      ...(request.wire !== undefined ? { wire: request.wire } : {}),
      pos: { x: Math.round(request.pos.x), y: Math.round(request.pos.y) },
      ...(request.pin && request.pin.length > 0 ? { pin: request.pin } : {}),
    });
    onClose();
    if (ok) st.select({ knot: name });
  };

  return (
    <div
      className="new-scene-popover nodrag"
      role="dialog"
      aria-label="New scene"
      data-testid="new-scene"
      style={{
        left: Math.max(8, Math.min(request.screen.x, window.innerWidth - 280)),
        top: Math.max(8, Math.min(request.screen.y, window.innerHeight - 120)),
      }}
    >
      <label htmlFor="new-scene-name">New scene</label>
      <input
        id="new-scene-name"
        ref={ref}
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={onClose}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            create();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <div className="hint">
        Scene name: <code>{name}</code> · Enter to create, Esc to cancel
      </div>
    </div>
  );
}
