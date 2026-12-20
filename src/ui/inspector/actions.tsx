import { useStore } from '../../state/store';
import { defaultCondition } from './model';

/** Move up / down, Add condition and Delete for the selected item. */
export function ItemActions() {
  const id = useStore((s) => s.selection?.cstId);
  const knot = useStore((s) => s.selection?.knot);
  const dispatch = useStore((s) => s.dispatch);
  const wrappable = useStore((s) => {
    const n = id !== undefined ? s.derived?.nodes.get(id) : undefined;
    return n !== undefined && n.kind !== 'Gather';
  });
  if (id === undefined) return null;
  return (
    <div className="actions wrap">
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
      {wrappable ? (
        <button
          type="button"
          className="btn small"
          data-testid="add-condition"
          title="Show this only when a condition is true"
          onClick={() => {
            const story = useStore.getState().derived?.analysis.story;
            if (!story || knot === undefined) return;
            dispatch({
              type: 'wrapInCondition',
              from: id,
              to: id,
              condition: defaultCondition(story, knot),
            });
          }}
        >
          Add condition
        </button>
      ) : null}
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
