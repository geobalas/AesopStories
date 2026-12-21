import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { memo, useContext, useLayoutEffect, useMemo } from 'react';
import { useStore } from '../../state/store';
import type { CardView, ItemView } from '../../view/cards';
import type { CardNode } from '../../view/flow';
import { ProblemsByKnotContext } from '../panels/useProblems';
import { CardContext } from './CardContext';
import { CardMenu } from './CardMenu';
import { insertAt } from './insert';
import { ItemList } from './items';

function tabKeys(items: ItemView[], out: string[] = []): string[] {
  for (const it of items) {
    if (it.kind === 'cond') {
      out.push(it.tabKey);
      it.tabs.forEach((t) => tabKeys(t.items, out));
    } else if (it.kind === 'reply') tabKeys(it.body, out);
    else if (it.kind === 'fork') it.replies.forEach((r) => tabKeys(r.body, out));
  }
  return out;
}

function useTabSignature(card: CardView): string {
  const keys = useMemo(() => tabKeys(card.items), [card]);
  return useStore((s) => keys.map((k) => s.condTabs[k] ?? 0).join(','));
}

export const SceneCard = memo(function SceneCard({ id, data }: NodeProps<CardNode>) {
  const { card } = data;
  const names = useStore((s) => s.derived?.view.lanes);
  const updateNodeInternals = useUpdateNodeInternals();
  const tabSig = useTabSignature(card);
  // Handle ids follow item ids, which change with every edit: re-measure.
  const compactNow = useStore((s) => s.viewSettings.compact);
  useLayoutEffect(() => {
    updateNodeInternals(id);
  }, [id, card, tabSig, compactNow, updateNodeInternals]);

  const compact = useStore((s) => s.viewSettings.compact);
  const knotId = useStore(
    (s) => s.derived?.analysis.story.knots.find((k) => k.name === card.name)?.cstId,
  );
  const selected = useStore(
    (s) => s.selection?.knot === card.name && s.selection.cstId === undefined,
  );
  const playing = useStore((s) => s.playingKnot === card.name);
  const ctx = useMemo(() => ({ knot: card.name, knotId }), [card.name, knotId]);
  const problems = useContext(ProblemsByKnotContext).get(card.name);
  const worst = problems?.[0]?.severity;
  const rootNames = card.rootOf.map((c) => names?.find((l) => l.id === c)?.name ?? c);
  return (
    <CardContext.Provider value={ctx}>
      <div
        className={`card${compact ? ' compact' : ''}${selected ? ' selected' : ''}${playing ? ' playing' : ''}`}
        data-testid="card"
        data-scene={card.name}
        style={{ borderLeftColor: card.color }}
        onClick={(e) => {
          // Select the item under the pointer (its first model item), or the scene.
          const el = (e.target as Element).closest('[data-cst]');
          const first = el?.getAttribute('data-cst')?.split(' ')[0];
          const st = useStore.getState();
          if (first) st.select({ knot: card.name, cstId: Number(first) });
          else st.select({ knot: card.name });
        }}
      >
        <Handle
          type="target"
          position={Position.Left}
          id="in"
          className="card-in"
          isConnectable={false}
        />
        <div className="card-header">
          <span className="card-name" title={card.name}>
            {card.name}
          </span>
          {rootNames.map((n) => (
            <span key={n} className="badge root" title={`${n}'s conversation starts here`}>
              ⚑ {n}
            </span>
          ))}
          {worst ? (
            <span
              className={`problem-dot sev-${worst}`}
              data-testid="problem-dot"
              title={problems!.map((p) => p.message).join('\n')}
            />
          ) : null}
          {card.cycleVariants ? (
            <span className="badge" title="The opening line cycles through variants">
              ↻ {card.cycleVariants} variants
            </span>
          ) : null}
          <CardMenu name={card.name} />
        </div>
        <div className="card-body">
          {card.items.length > 0 ? (
            <ItemList items={card.items} top />
          ) : (
            <EmptyCard knotId={knotId} />
          )}
        </div>
        <Handle
          type="source"
          position={Position.Right}
          id="out"
          className="card-out"
          isConnectable={false}
        />
      </div>
    </CardContext.Provider>
  );
});

function EmptyCard({ knotId }: { knotId?: number }) {
  const editing = useStore((s) => s.editing);
  const { knot } = useContext(CardContext);
  if (knotId === undefined) return <div className="wait">Empty scene</div>;
  if (
    editing?.mode === 'draft' &&
    'container' in editing.anchor &&
    editing.anchor.container === knotId
  ) {
    return <ItemList items={[]} top />;
  }
  return (
    <button
      type="button"
      className="btn ghost add-first nodrag"
      onClick={(e) => {
        e.stopPropagation();
        insertAt(knot, { container: knotId, where: 'start' }, 'message');
      }}
    >
      + Add a message
    </button>
  );
}
