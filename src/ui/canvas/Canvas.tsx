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
        if (!cancelled) setLayout({ status: 'ready', key, result, view });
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
  const layout = useStore((s) => s.layout);
  const storyKey = useStore((s) => s.story?.key);
  const backEdges = useStore((s) => s.viewSettings.backEdges);
  const minimap = useStore((s) => s.viewSettings.minimap);
  const condTabs = useStore((s) => s.condTabs);
  const sizes = useLayout();
  const rf = useReactFlow<StoryFlowNode, StoryFlowEdge>();
  const fitted = useRef<string | undefined>(undefined);

  // Cards render from the view the layout was computed for, so a moved card
  // doesn't jump back while the next layout runs.
  const flow = useMemo(() => {
    if (!layout.view || !layout.result) return { nodes: [], edges: [] };
    const sizesFor = new Map(
      layout.view.cards.map((c) => [c.id, sizes.get(c.id) ?? estimateCardSize(c)]),
    );
    return buildFlow(layout.view, layout.result, sizesFor, { backEdges }, condTabs);
  }, [layout.view, layout.result, sizes, backEdges, condTabs]);

  const [nodes, setNodes, onNodesChange] = useNodesState<StoryFlowNode>([]);
  const [edges, setEdges] = useEdgesState<StoryFlowEdge>([]);
  useEffect(() => setNodes(flow.nodes), [flow.nodes, setNodes]);
  useEffect(() => setEdges(flow.edges), [flow.edges, setEdges]);

  // Fit once per opened story, after React Flow has measured the cards.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (initialized && storyKey && fitted.current !== storyKey && nodes.length > 0) {
      fitted.current = storyKey;
      void rf.fitView({ padding: 0.06, duration: 0 });
    }
  }, [initialized, storyKey, nodes.length, rf]);

  // Dropping card(s) saves their positions. Cards without a saved position are
  // pinned where they are at the same time, so nothing else moves.
  const onNodeDragStop = useCallback(
    (_e: unknown, _node: StoryFlowNode, dragged: StoryFlowNode[]) => {
      const saved = useStore.getState().derived?.analysis.story.layout.positions;
      const movedIds = new Set(dragged.filter((n) => n.type === 'card').map((n) => n.id));
      if (movedIds.size === 0) return;
      const cards = rf.getNodes().filter((n) => n.type === 'card');
      const at = (n: StoryFlowNode) => ({
        knot: n.id,
        x: Math.round(n.position.x),
        y: Math.round(n.position.y),
      });
      const moves = cards.filter((n) => movedIds.has(n.id)).map(at);
      const pin = cards.filter((n) => !movedIds.has(n.id) && !saved?.has(n.id)).map(at);
      useStore.getState().dispatch({ type: 'moveCards', moves, pin });
    },
    [rf],
  );

  const focusScene = useCallback(
    (scene: string, cstId?: number) => {
      const node = rf.getNode(scene);
      if (!node) return;
      const zoom = Math.max(rf.getZoom(), 0.8);
      const card = document.querySelector(`[data-scene="${CSS.escape(scene)}"]`);
      const item = cstId !== undefined ? card?.querySelector(`[data-cst~="${cstId}"]`) : undefined;
      if (item) {
        // Centre on the item itself (cards can be very tall).
        const r = item.getBoundingClientRect();
        const p = rf.screenToFlowPosition({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
        void rf.setCenter(p.x, p.y, { zoom, duration: 400 });
      } else {
        const w = node.measured?.width ?? 280;
        const h = Math.min(node.measured?.height ?? 200, 400);
        void rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, {
          zoom,
          duration: 400,
        });
      }
      card?.classList.remove('flash');
      void (card as HTMLElement | null)?.offsetWidth;
      card?.classList.add('flash');
    },
    [rf],
  );

  // Centre on what was selected from elsewhere (e.g. the Problems panel), after
  // any condition tabs it's in have switched.
  const focus = useStore((s) => s.focus);
  useEffect(() => {
    if (!focus) return;
    const id = requestAnimationFrame(() => focusScene(focus.knot, focus.cstId));
    return () => cancelAnimationFrame(id);
  }, [focus, focusScene]);
  const selection = useStore((s) => s.selection);
  const select = useStore((s) => s.select);

  return (
    <FocusSceneContext.Provider value={focusScene}>
      {selection?.cstId !== undefined ? (
        <style>{`.card [data-cst~="${selection.cstId}"] { outline: 2px solid var(--accent); outline-offset: 2px; }`}</style>
      ) : null}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onPaneClick={() => select(null)}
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
