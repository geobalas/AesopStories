import { BaseEdge, getBezierPath, useStore, type EdgeProps } from '@xyflow/react';
import { memo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { StoryFlowEdge } from '../../view/flow';

const MAX_LABEL = 24;

/** The label layer of each canvas, found once. */
const labelLayers = new WeakMap<HTMLDivElement, Element>();

/**
 * Like React Flow's EdgeLabelRenderer, but finds the label layer once per
 * canvas: that one looks it up in the DOM on every canvas change, once per
 * labelled link, which is slow on big stories.
 */
function EdgeLabel({ children }: { children: ReactNode }) {
  const dom = useStore((s) => s.domNode);
  if (!dom) return null;
  let layer = labelLayers.get(dom);
  if (!layer) {
    layer = dom.querySelector('.react-flow__edgelabel-renderer') ?? undefined;
    if (layer) labelLayers.set(dom, layer);
  }
  return layer ? createPortal(children, layer) : null;
}

export const StoryEdge = memo(function StoryEdge(props: EdgeProps<StoryFlowEdge>) {
  const {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    markerEnd,
    selected,
  } = props;
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const view = data?.view;
  const colored = view && (view.crossLane || view.kind === 'unlock');
  const stroke = colored ? view.color : view?.conditional ? 'var(--amber)' : 'var(--edge)';
  const dashed = view && (view.conditional || colored);
  const label = view?.label;
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={14}
        style={{
          stroke: selected ? 'var(--accent)' : stroke,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: dashed ? '6 4' : undefined,
          opacity: data?.faint ? 0.3 : 1,
        }}
      />
      {label ? (
        <EdgeLabel>
          <div
            className="edge-label"
            title={label}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              opacity: data?.faint ? 0.4 : 1,
            }}
          >
            {label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label}
          </div>
        </EdgeLabel>
      ) : null}
    </>
  );
});
