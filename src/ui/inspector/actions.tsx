import { useStore } from '../../state/store';

/** Move up / down and Delete for the selected item. */
export function ItemActions() {
  const id = useStore((s) => s.selection?.cstId);
  const dispatch = useStore((s) => s.dispatch);
  if (id === undefined) return null;
  return (
    <div className="actions">
      <button
        type="button"
        className="btn small"
        title="Alt+↑"
        onClick={() => dispatch({ type: 'moveItem', cstId: id, dir: -1 })}
      >
        ↑ Move up
      </button>
      <button
        type="button"
        className="btn small"
        title="Alt+↓"
        onClick={() => dispatch({ type: 'moveItem', cstId: id, dir: 1 })}
      >
        ↓ Move down
      </button>
      <button
        type="button"
        className="btn small danger"
        title="Delete"
        onClick={() => dispatch({ type: 'deleteItem', cstId: id })}
      >
        Delete
      </button>
    </div>
  );
}
