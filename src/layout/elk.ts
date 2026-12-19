/**
 * Layout with ELK (CLAUDE.md §6.5): one layered graph per lane, left → right,
 * nodes and edges in source order, fixed seed. Saved positions always win;
 * cards without one are laid out by ELK into free space to the right of the
 * lane's saved cards. Lanes are stacked in contact order.
 *
 * Pure apart from the injected ELK instance (a Web Worker in the browser,
 * the bundled build in tests).
 */
import type { Size } from './sizes';

export interface ElkNodeIn {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  children?: ElkNodeIn[];
  edges?: Array<{ id: string; sources: string[]; targets: string[] }>;
  layoutOptions?: Record<string, string>;
}

export interface ElkLike {
  layout(graph: ElkNodeIn): Promise<ElkNodeIn>;
}

export interface LayoutInput {
  /** Lanes in display order, each with its cards in source order. */
  lanes: Array<{ id: string; cards: string[] }>;
  sizes: ReadonlyMap<string, Size>;
  /** Edges in source order. */
  edges: ReadonlyArray<{ id: string; source: string; target: string; back: boolean }>;
  saved: ReadonlyMap<string, { x: number; y: number }>;
}

export interface Point {
  x: number;
  y: number;
}

export interface LaneRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutResult {
  positions: Map<string, Point>;
  lanes: LaneRect[];
}

export const LANE_HEADER = 44;
export const LANE_PAD = 32;
export const LANE_GAP = 48;
export const FREE_SPACE_GAP = 100;

export const ELK_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.randomSeed': '1',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.spacing.nodeNode': '48',
  'elk.layered.spacing.nodeNodeBetweenLayers': '110',
  'elk.spacing.edgeNode': '24',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.edgeRouting': 'ORTHOGONAL',
};

/** The ELK graph for one lane: only cards without a saved position, forward edges only. */
export function buildLaneGraph(
  laneId: string,
  cards: string[],
  input: Pick<LayoutInput, 'sizes' | 'edges'>,
): ElkNodeIn {
  const inLane = new Set(cards);
  const seen = new Set<string>();
  const edges: NonNullable<ElkNodeIn['edges']> = [];
  for (const e of input.edges) {
    if (e.back || e.source === e.target || !inLane.has(e.source) || !inLane.has(e.target)) continue;
    const pair = `${e.source}\u0000${e.target}`;
    if (seen.has(pair)) continue;
    seen.add(pair);
    edges.push({ id: e.id, sources: [e.source], targets: [e.target] });
  }
  return {
    id: `lane:${laneId}`,
    layoutOptions: ELK_OPTIONS,
    children: cards.map((id) => {
      const s = input.sizes.get(id) ?? { width: 280, height: 80 };
      return { id, width: s.width, height: s.height };
    }),
    edges,
  };
}

/** Cache key over everything that affects the layout. */
export function layoutKey(input: LayoutInput): string {
  return JSON.stringify([
    input.lanes,
    [...input.sizes].map(([k, s]) => [k, s.width, s.height]),
    input.edges.map((e) => [e.source, e.target, e.back]),
    [...input.saved].map(([k, p]) => [k, p.x, p.y]),
  ]);
}

export async function computeLayout(input: LayoutInput, elk: ElkLike): Promise<LayoutResult> {
  const positions = new Map<string, Point>();
  const bands: Array<{ id: string; top: number; bottom: number; minX: number; maxX: number }> = [];
  const size = (id: string) => input.sizes.get(id) ?? { width: 280, height: 80 };
  let cursorY = 0;

  for (const lane of input.lanes) {
    const saved = lane.cards.filter((id) => input.saved.has(id));
    const free = lane.cards.filter((id) => !input.saved.has(id));
    for (const id of saved) positions.set(id, { ...input.saved.get(id)! });

    if (free.length > 0) {
      const result = await elk.layout(buildLaneGraph(lane.id, free, input));
      const offsetX =
        saved.length > 0
          ? Math.max(...saved.map((id) => positions.get(id)!.x + size(id).width)) + FREE_SPACE_GAP
          : 0;
      const offsetY = cursorY + LANE_HEADER + LANE_PAD;
      for (const child of result.children ?? []) {
        positions.set(child.id, {
          x: Math.round((child.x ?? 0) + offsetX),
          y: Math.round((child.y ?? 0) + offsetY),
        });
      }
    }

    let top = cursorY;
    let bottom = cursorY + LANE_HEADER + LANE_PAD * 2 + 40;
    let minX = 0;
    let maxX = 0;
    for (const id of lane.cards) {
      const p = positions.get(id)!;
      const s = size(id);
      top = Math.min(top, p.y - LANE_HEADER - LANE_PAD);
      bottom = Math.max(bottom, p.y + s.height + LANE_PAD);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x + s.width);
    }
    bands.push({ id: lane.id, top, bottom, minX, maxX });
    cursorY = bottom + LANE_GAP;
  }

  const minX = Math.min(0, ...bands.map((b) => b.minX)) - LANE_PAD;
  const maxX = Math.max(600, ...bands.map((b) => b.maxX)) + LANE_PAD;
  return {
    positions,
    lanes: bands.map((b) => ({
      id: b.id,
      x: minX,
      y: b.top,
      width: maxX - minX,
      height: b.bottom - b.top,
    })),
  };
}
