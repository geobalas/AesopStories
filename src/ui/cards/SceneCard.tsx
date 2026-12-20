import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react';
import { memo, useContext, useEffect, useMemo } from 'react';
import { useStore } from '../../state/store';
import type { CardView, ItemView } from '../../view/cards';
import type { CardNode } from '../../view/flow';
import { ProblemsByKnotContext } from '../panels/useProblems';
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
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, tabSig, updateNodeInternals]);

  const problems = useContext(ProblemsByKnotContext).get(card.name);
  const worst = problems?.[0]?.severity;
  const rootNames = card.rootOf.map((c) => names?.find((l) => l.id === c)?.name ?? c);
  return (
    <div
      className="card"
      data-testid="card"
      data-scene={card.name}
      style={{ borderLeftColor: card.color }}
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
      </div>
      <div className="card-body">
        {card.items.length > 0 ? (
          <ItemList items={card.items} />
        ) : (
          <div className="wait">Empty scene</div>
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
  );
});
