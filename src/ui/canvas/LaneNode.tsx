import type { NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { useStore } from '../../state/store';
import { UNASSIGNED_LANE } from '../../view/cards';
import type { LaneNode as LaneNodeType } from '../../view/flow';

export const LaneNode = memo(function LaneNode({ data }: NodeProps<LaneNodeType>) {
  const { lane, width, height } = data;
  return (
    <div
      className="lane"
      data-testid="lane"
      style={{ width, height, background: `color-mix(in srgb, ${lane.color} 6%, transparent)` }}
    >
      <div className="lane-header">
        <span className="dot" style={{ background: lane.color }} />
        {lane.id === UNASSIGNED_LANE ? (
          <span>{lane.name}</span>
        ) : (
          <button
            type="button"
            className="lane-name nodrag"
            title="Edit this character"
            onClick={() => useStore.getState().openSidebarItem({ kind: 'character', id: lane.id })}
          >
            {lane.name}
          </button>
        )}
        {lane.root ? <span className="root">starts here → {lane.root}</span> : null}
      </div>
    </div>
  );
});
