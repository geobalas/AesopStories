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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { layoutInWorker } from '../../layout/elkClient';
import { estimateCardSize } from '../../layout/sizes';
import { findItem } from '../../state/editing';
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
  const compact = useStore((s) => s.viewSettings.compact);
  const setLayout = useStore((s) => s.setLayout);
  const sizes = useMemo(
    () => new Map((view?.cards ?? []).map((c) => [c.id, estimateCardSize(c, { compact })])),
    [view, compact],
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
  const compact = useStore((s) => s.viewSettings.compact);
  const current = useStore((s) => s.derived?.view);
  const savedNow = useStore((s) => s.derived?.analysis.story.layout.positions);
  const sizes = useLayout();
  const rf = useReactFlow<StoryFlowNode, StoryFlowEdge>();
  const fitted = useRef<string | undefined>(undefined);

  // Card content comes from the current view as soon as every card has a
  // place (text edits show at once); otherwise from the view the layout was
  // computed for. Saved positions always win, so a dropped card doesn't jump
  // back while the next layout runs.
  const flow = useMemo(() => {
    if (!layout.view || !layout.result) return { nodes: [], edges: [] };
    const result = layout.result;
    const placed = (id: string) => result.positions.has(id) || savedNow?.has(id);
    const view = current && current.cards.every((c) => placed(c.id)) ? current : layout.view;
    const positions = new Map(result.positions);
    for (const [k, p] of savedNow ?? []) positions.set(k, { x: p.x, y: p.y });
    const sizesFor = new Map(
      view.cards.map((c) => [c.id, sizes.get(c.id) ?? estimateCardSize(c, { compact })]),
    );
    return buildFlow(view, { ...result, positions }, sizesFor, { backEdges }, condTabs);
  }, [layout.view, layout.result, current, savedNow, sizes, compact, backEdges, condTabs]);

  const [nodes, setNodes, onNodesChange] = useNodesState<StoryFlowNode>([]);
  const [edges, setEdges] = useEdgesState<StoryFlowEdge>([]);
  // Before paint, so a new draft or editor exists before the next key press.
  // Rebuilt nodes keep their last measured size: React Flow hides a node it
  // hasn't measured, and a hidden card's text box doesn't take typing.
  useLayoutEffect(
    () =>
      setNodes((prev) => {
        const measured = new Map(prev.map((n) => [n.id, n.measured]));
        return flow.nodes.map((n) => {
          const m = measured.get(n.id);
          return m?.width !== undefined && m.height !== undefined ? { ...n, measured: m } : n;
        });
      }),
    [flow.nodes, setNodes],
  );
  useLayoutEffect(() => setEdges(flow.edges), [flow.edges, setEdges]);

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
  useItemKeys();

  return (
    <FocusSceneContext.Provider value={focusScene}>
      {selection?.cstId !== undefined ? (
        <style>{`.card [data-cst~="${selection.cstId}"] { outline: 2px solid var(--accent); outline-offset: 2px; }
.card.compact [data-cst~="${selection.cstId}"] :is(.text, .label) { -webkit-line-clamp: unset; }`}</style>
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
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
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

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Keys for the selected item (UI_SPEC §11): Enter edits a message, Delete
 * removes the item, Alt+↑/↓ moves it, Esc clears the selection.
 */
function useItemKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey) return;
      const st = useStore.getState();
      const sel = st.selection;
      if (e.key === 'Escape') {
        if (sel) st.select(null);
        return;
      }
      if (!sel || sel.cstId === undefined || !st.derived) return;
      const id = sel.cstId;
      if (e.key === 'Enter' && !e.altKey) {
        const it = findItem(st.derived.analysis.story, id);
        if (it?.t === 'message') {
          e.preventDefault();
          st.setEditing({ mode: 'text', cstId: id });
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey) {
        e.preventDefault();
        st.dispatch({ type: 'deleteItem', cstId: id });
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        st.dispatch({ type: 'moveItem', cstId: id, dir: e.key === 'ArrowUp' ? -1 : 1 });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
