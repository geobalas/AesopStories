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
  useUpdateNodeInternals,
  type EdgeTypes,
  type FinalConnectionState,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canInsertAt, slugify } from '../../edits';
import { layoutInWorker } from '../../layout/elkClient';
import { estimateCardSize } from '../../layout/sizes';
import { editContextOf, findItem } from '../../state/editing';
import { useStore } from '../../state/store';
import { buildFlow, type StoryFlowEdge, type StoryFlowNode } from '../../view/flow';
import { deepEqual } from '../../view/equal';
import { insertAt } from '../cards/insert';
import { SceneCard } from '../cards/SceneCard';
import { NewScenePopover, type NewSceneRequest } from './NewScenePopover';
import { FocusSceneContext } from './focus';
import { LaneNode } from './LaneNode';
import { StoryEdge } from './StoryEdge';
import { FindBar } from './FindBar';

/** How the whole story is fitted on screen (on open, the F key and the Fit view button). */
const FIT_VIEW = { padding: 0.06, duration: 0 };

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
  const sceneCount = useStore((s) => s.derived?.analysis.story.knots.length ?? 0);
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
  const [edges, setEdges, onEdgesChange] = useEdgesState<StoryFlowEdge>([]);
  // Before paint, so a new draft or editor exists before the next key press.
  // Rebuilt nodes keep their last measured size: React Flow hides a node it
  // hasn't measured, and a hidden card's text box doesn't take typing.
  // A card or link whose content didn't change keeps its old object, so it
  // isn't redrawn or re-measured (an edit usually touches one card).
  useLayoutEffect(
    () =>
      setNodes((prev) => {
        const byId = new Map(prev.map((n) => [n.id, n]));
        return flow.nodes.map((n) => {
          const old = byId.get(n.id);
          if (!old) return n;
          if (
            old.position.x === n.position.x &&
            old.position.y === n.position.y &&
            old.width === n.width &&
            old.type === n.type &&
            deepEqual(old.data, n.data)
          )
            return old;
          const m = old.measured;
          return m?.width !== undefined && m.height !== undefined ? { ...n, measured: m } : n;
        });
      }),
    [flow.nodes, setNodes],
  );
  useLayoutEffect(
    () =>
      setEdges((prev) => {
        const byId = new Map(prev.map((e) => [e.id, e]));
        return flow.edges.map((e) => {
          const old = byId.get(e.id);
          return old &&
            old.source === e.source &&
            old.target === e.target &&
            old.sourceHandle === e.sourceHandle &&
            old.targetHandle === e.targetHandle &&
            deepEqual(old.data, e.data)
            ? old
            : e;
        });
      }),
    [flow.edges, setEdges],
  );

  // React Flow caches each card's handle positions until the card resizes.
  // Inserting or removing lines renumbers the items after them, so a card can
  // keep its size while its handle ids change: re-read those cards' handles.
  const updateNodeInternals = useUpdateNodeInternals();
  const handleSigs = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    const sigs = new Map<string, string[]>();
    for (const e of flow.edges) {
      const list = sigs.get(e.source);
      const h = e.sourceHandle ?? '';
      if (list) list.push(h);
      else sigs.set(e.source, [h]);
    }
    const changed: string[] = [];
    const next = new Map<string, string>();
    for (const [id, hs] of sigs) {
      const sig = hs.join(' ');
      next.set(id, sig);
      if (handleSigs.current.get(id) !== sig) changed.push(id);
    }
    handleSigs.current = next;
    if (changed.length > 0) updateNodeInternals(changed);
  }, [flow.edges, updateNodeInternals]);

  // Fit once per opened story, after React Flow has measured the cards.
  const initialized = useNodesInitialized();
  useEffect(() => {
    if (initialized && storyKey && fitted.current !== storyKey && nodes.length > 0) {
      fitted.current = storyKey;
      void rf.fitView(FIT_VIEW);
    }
  }, [initialized, storyKey, nodes.length, rf]);

  // Dropping card(s) saves their positions. Cards without a saved position are
  // pinned where they are at the same time, so nothing else moves.
  const onNodeDragStop = useCallback(
    (_e: unknown, _node: StoryFlowNode, dragged: StoryFlowNode[]) => {
      const movedIds = new Set(dragged.filter((n) => n.type === 'card').map((n) => n.id));
      if (movedIds.size === 0) return;
      const cards = rf.getNodes().filter((n) => n.type === 'card');
      const moves = cards.filter((n) => movedIds.has(n.id)).map(cardAt);
      useStore.getState().dispatch({ type: 'moveCards', moves, pin: unpinned(rf, movedIds) });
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
  const [newScene, setNewScene] = useState<NewSceneRequest | null>(null);
  useItemKeys(rf, setNewScene);

  // Dragging from a reply's (or divert's) handle: onto a card sets where it
  // goes; onto empty canvas opens the "New scene" popover there.
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
      const handle = state.fromHandle?.id;
      if (!handle || !/^h\d+$/.test(handle)) return;
      const cstId = Number(handle.slice(1));
      const point = 'changedTouches' in event ? event.changedTouches[0] : event;
      if (!point) return;
      const st = useStore.getState();
      const flowPoint = rf.screenToFlowPosition({ x: point.clientX, y: point.clientY });
      // Snapping counts only onto a card's "in" handle (not another reply's).
      const snapped =
        state.toNode?.type === 'card' && state.toHandle?.type === 'target'
          ? state.toNode.id
          : undefined;
      const target = snapped ?? cardAtPoint(rf, flowPoint)?.id;
      if (target) {
        st.dispatch({ type: 'setTarget', cstId, target });
        return;
      }
      const under = document.elementFromPoint(point.clientX, point.clientY);
      // Empty canvas (or a link drawn over it) opens "New scene"; a drop on the
      // controls, the minimap or outside the canvas cancels.
      if (!under?.closest('.react-flow__pane, .react-flow__edges, .react-flow__edge')) return;
      const item = st.derived ? findItem(st.derived.analysis.story, cstId) : undefined;
      const label = item?.t === 'choice' ? item.label : '';
      setNewScene({
        screen: { x: point.clientX, y: point.clientY },
        pos: flowPoint,
        suggested: slugify(label),
        ...(state.fromNode ? { after: state.fromNode.id } : {}),
        wire: cstId,
        pin: unpinned(rf),
      });
    },
    [rf],
  );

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
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onNodeDragStop}
        onPaneClick={() => select(null)}
        onEdgeClick={() => select(null)}
        onConnectEnd={onConnectEnd}
        connectionRadius={24}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        nodesConnectable
        deleteKeyCode={null}
        zoomOnDoubleClick={false}
        edgesFocusable={false}
        minZoom={0.05}
        maxZoom={2}
        panOnScroll={false}
      >
        <Background gap={24} size={1} />
        <Controls showInteractive={false} fitViewOptions={FIT_VIEW} />
        {minimap ? (
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => (n.type === 'lane' ? 'transparent' : '#9aa1ab')}
          />
        ) : null}
      </ReactFlow>
      {sceneCount === 0 && !newScene ? (
        <div className="canvas-empty" data-testid="canvas-empty">
          <h3>No scenes yet</h3>
          <p className="muted">
            A scene is one part of a conversation. Press N, or start with the button below.
          </p>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              const req = centreRequest(rf);
              if (req) setNewScene(req);
            }}
          >
            New scene…
          </button>
        </div>
      ) : null}
      {layout.status === 'running' && nodes.length === 0 ? (
        <div className="status">Laying out scenes…</div>
      ) : null}
      {layout.status === 'error' ? (
        <div className="status">Layout failed: {layout.error}</div>
      ) : null}
      {newScene ? <NewScenePopover request={newScene} onClose={() => setNewScene(null)} /> : null}
    </FocusSceneContext.Provider>
  );
}

/**
 * The card under a canvas point, by its box (so links drawn over it don't
 * matter). Cards sit inside lane nodes, so this uses absolute positions.
 */
function cardAtPoint(
  rf: ReactFlowInstance<StoryFlowNode, StoryFlowEdge>,
  p: { x: number; y: number },
): StoryFlowNode | undefined {
  return rf
    .getIntersectingNodes({ x: p.x, y: p.y, width: 1, height: 1 }, true)
    .find((n) => n.type === 'card');
}

const cardAt = (n: StoryFlowNode) => ({
  knot: n.id,
  x: Math.round(n.position.x),
  y: Math.round(n.position.y),
});

/** Where the cards without a saved position are now (except `skip`). */
function unpinned(
  rf: ReactFlowInstance<StoryFlowNode, StoryFlowEdge>,
  skip: ReadonlySet<string> = new Set(),
) {
  const saved = useStore.getState().derived?.analysis.story.layout.positions;
  return rf
    .getNodes()
    .filter((n) => n.type === 'card' && !skip.has(n.id) && !saved?.has(n.id))
    .map(cardAt);
}

/** "New scene" at the centre of the canvas (the N key and the empty canvas). */
function centreRequest(
  rf: ReactFlowInstance<StoryFlowNode, StoryFlowEdge>,
  after?: string,
): NewSceneRequest | undefined {
  const box = document.querySelector('.canvas')?.getBoundingClientRect();
  if (!box) return undefined;
  return {
    screen: { x: box.x + box.width / 2 - 120, y: box.y + box.height / 2 - 40 },
    pos: rf.screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 }),
    suggested: 'new_scene',
    ...(after ? { after } : {}),
    pin: unpinned(rf),
  };
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Keys (UI_SPEC §11): Enter edits a message, Delete removes the item (or the
 * selected link), Alt+↑/↓ moves it, Esc clears the selection, M / R / W insert
 * a message / reply / wait after the selection, N opens "New scene", P
 * toggles the preview, F fits the view.
 */
function useItemKeys(
  rf: ReactFlowInstance<StoryFlowNode, StoryFlowEdge>,
  openNewScene: (r: NewSceneRequest) => void,
) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey) return;
      const st = useStore.getState();
      const sel = st.selection;
      if (e.key === 'Escape') {
        if (sel) st.select(null);
        return;
      }
      const edge = rf.getEdges().find((x) => x.selected);
      if (edge && !sel && (e.key === 'Delete' || e.key === 'Backspace')) {
        const id = edge.data?.view.divertItem;
        e.preventDefault();
        if (id !== undefined) st.dispatch({ type: 'clearTarget', cstId: id });
        return;
      }
      if (e.altKey) {
        // only Alt+↑/↓ below
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        st.togglePlay();
        return;
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void rf.fitView(FIT_VIEW);
        return;
      } else if (e.key === 'n' || e.key === 'N') {
        const req = centreRequest(rf, sel?.knot);
        if (!req) return;
        e.preventDefault();
        openNewScene(req);
        return;
      } else if (sel && st.derived && ['m', 'M', 'r', 'R', 'w', 'W'].includes(e.key)) {
        const knotId = st.derived.analysis.story.knots.find((k) => k.name === sel.knot)?.cstId;
        const anchor =
          sel.cstId !== undefined
            ? { cstId: sel.cstId, where: 'after' as const }
            : knotId !== undefined
              ? { container: knotId, where: 'end' as const }
              : undefined;
        if (!anchor) return;
        e.preventDefault();
        const key = e.key.toLowerCase();
        if (key === 'r') {
          if (st.dispatch({ type: 'addReply', at: anchor, reply: { label: 'New reply' } })) {
            st.requestFocus('reply-label');
          }
        } else if (canInsertAt(editContextOf(st.derived), anchor)) {
          insertAt(sel.knot, anchor, key === 'm' ? 'message' : 'wait');
        }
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
  }, [rf, openNewScene]);
}

export function Canvas() {
  return (
    <div className="canvas" data-testid="canvas">
      <ReactFlowProvider>
        <Flow />
      </ReactFlowProvider>
      <FindBar />
    </div>
  );
}
