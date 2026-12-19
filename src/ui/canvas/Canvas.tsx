import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { layoutInWorker } from '../../layout/elkClient';
import { estimateCardSize } from '../../layout/sizes';
import { useStore } from '../../state/store';
import { buildFlow, type StoryFlowEdge, type StoryFlowNode } from '../../view/flow';
import { SceneCard } from '../cards/SceneCard';
import { FocusSceneContext } from './focus';
import { LaneNode } from './LaneNode';
import { StoryEdge } from './StoryEdge';

const nodeTypes: NodeTypes = { card: SceneCard, lane: LaneNode };
const edgeTypes: EdgeTypes = { story: StoryEdge };
const defaultEdgeOptions = { markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 } };

/** Runs the layout whenever the view changes (cached by content). */
function useLayout() {
  const view = useStore((s) => s.derived?.view);
  const saved = useStore((s) => s.derived?.analysis.story.layout.positions);
  const setLayout = useStore((s) => s.setLayout);
  const sizes = useMemo(
    () => new Map((view?.cards ?? []).map((c) => [c.id, estimateCardSize(c)])),
    [view],
  );
  useEffect(() => {
    if (!view || !saved) return;
    let cancelled = false;
    setLayout({ ...useStore.getState().layout, status: 'running' });
    const input = {
      lanes: view.lanes.map((l) => ({ id: l.id, cards: l.cards })),
      sizes,
      edges: view.edges,
      saved: new Map([...saved].map(([k, p]) => [k, { x: p.x, y: p.y }])),
    };
    layoutInWorker(input).then(
      ({ key, result }) => {
        if (!cancelled) setLayout({ status: 'ready', key, result });
      },
      (e: unknown) => {
        if (!cancelled) setLayout({ status: 'error', error: String(e) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [view, saved, sizes, setLayout]);
  return sizes;
}

function Flow() {
  const view = useStore((s) => s.derived?.view);
  const layout = useStore((s) => s.layout);
  const backEdges = useStore((s) => s.viewSettings.backEdges);
  const minimap = useStore((s) => s.viewSettings.minimap);
  const condTabs = useStore((s) => s.condTabs);
  const sizes = useLayout();
  const rf = useReactFlow<StoryFlowNode, StoryFlowEdge>();
  const fitted = useRef<string | undefined>(undefined);

  const flow = useMemo(() => {
    if (!view || !layout.result) return { nodes: [], edges: [] };
    return buildFlow(view, layout.result, sizes, { backEdges }, condTabs);
  }, [view, layout.result, sizes, backEdges, condTabs]);

  // Dragging works, but positions reset when the layout changes (read-only stage).
  const [nodes, setNodes, onNodesChange] = useNodesState<StoryFlowNode>([]);
  const [edges, setEdges] = useEdgesState<StoryFlowEdge>([]);
  useEffect(() => setNodes(flow.nodes), [flow.nodes, setNodes]);
  useEffect(() => setEdges(flow.edges), [flow.edges, setEdges]);

  // Fit once per new layout, after React Flow has measured the cards.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (initialized && layout.key && fitted.current !== layout.key && nodes.length > 0) {
      fitted.current = layout.key;
      void rf.fitView({ padding: 0.06, duration: 0 });
    }
  }, [initialized, layout.key, nodes.length, rf]);

  const focusScene = useCallback(
    (scene: string) => {
      const node = rf.getNode(scene);
      if (!node) return;
      const w = node.measured?.width ?? 280;
      const h = Math.min(node.measured?.height ?? 200, 400);
      void rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, {
        zoom: Math.max(rf.getZoom(), 0.8),
        duration: 400,
      });
      const el = document.querySelector(`[data-scene="${CSS.escape(scene)}"]`);
      el?.classList.remove('flash');
      void (el as HTMLElement | null)?.offsetWidth;
      el?.classList.add('flash');
    },
    [rf],
  );

  return (
    <FocusSceneContext.Provider value={focusScene}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        nodesConnectable={false}
        edgesFocusable={false}
        minZoom={0.05}
        maxZoom={2}
        panOnScroll={false}
      >
        <Background gap={24} size={1} />
        <Controls showInteractive={false} />
        {minimap ? (
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => (n.type === 'lane' ? 'transparent' : '#9aa1ab')}
          />
        ) : null}
      </ReactFlow>
      {layout.status === 'running' && nodes.length === 0 ? (
        <div className="status">Laying out scenes…</div>
      ) : null}
      {layout.status === 'error' ? (
        <div className="status">Layout failed: {layout.error}</div>
      ) : null}
    </FocusSceneContext.Provider>
  );
}

export function Canvas() {
  return (
    <div className="canvas" data-testid="canvas">
      <ReactFlowProvider>
        <Flow />
      </ReactFlowProvider>
    </div>
  );
}
