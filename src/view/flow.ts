/**
 * Maps the view model and a layout to React Flow nodes and edges. Pure.
 */
import type { Edge as FlowEdge, Node as FlowNode } from '@xyflow/react';
import type { LayoutResult } from '../layout/elk';
import type { Size } from '../layout/sizes';
import type { CardView, EdgeView, HandleAncestors, LaneView, StoryView } from './cards';

export const DEFAULT_SOURCE_HANDLE = 'out';

export type CardNode = FlowNode<{ card: CardView; size: Size }, 'card'>;
export type LaneNode = FlowNode<{ lane: LaneView; width: number; height: number }, 'lane'>;
export type StoryFlowNode = CardNode | LaneNode;
export type StoryFlowEdge = FlowEdge<{ view: EdgeView; faint: boolean }, 'story'>;

export interface FlowSettings {
  backEdges: 'chips' | 'arrows';
}

/**
 * An edge leaving an item inside a condition tab that isn't selected is drawn
 * from the outermost hidden condition block instead.
 */
export function resolveSourceHandle(
  handle: string,
  ancestors: ReadonlyMap<string, HandleAncestors>,
  condTabs: Readonly<Record<string, number>>,
): string {
  const path = ancestors.get(handle);
  if (!path) return DEFAULT_SOURCE_HANDLE;
  for (const a of path) if ((condTabs[a.tabKey] ?? 0) !== a.tab) return a.handle;
  return handle;
}

export function buildFlow(
  view: StoryView,
  layout: LayoutResult,
  sizes: ReadonlyMap<string, Size>,
  settings: FlowSettings,
  condTabs: Readonly<Record<string, number>>,
): { nodes: StoryFlowNode[]; edges: StoryFlowEdge[] } {
  const nodes: StoryFlowNode[] = [];
  const laneById = new Map(view.lanes.map((l) => [l.id, l]));
  for (const rect of layout.lanes) {
    const lane = laneById.get(rect.id);
    if (!lane) continue;
    nodes.push({
      id: `lane:${lane.id}`,
      type: 'lane',
      position: { x: rect.x, y: rect.y },
      data: { lane, width: rect.width, height: rect.height },
      draggable: false,
      selectable: false,
      focusable: false,
      zIndex: -1,
      style: { pointerEvents: 'none' },
    });
  }
  const placed = new Set<string>();
  for (const card of view.cards) {
    const pos = layout.positions.get(card.id);
    const size = sizes.get(card.id);
    if (!pos || !size) continue;
    placed.add(card.id);
    nodes.push({
      id: card.id,
      type: 'card',
      position: { x: pos.x, y: pos.y },
      data: { card, size },
      width: size.width,
    });
  }
  const edges: StoryFlowEdge[] = [];
  for (const e of view.edges) {
    if (!placed.has(e.source) || !placed.has(e.target)) continue;
    if (e.back && settings.backEdges === 'chips') continue;
    edges.push({
      id: e.id,
      type: 'story',
      source: e.source,
      target: e.target,
      sourceHandle: resolveSourceHandle(e.sourceHandle, view.handleAncestors, condTabs),
      targetHandle: 'in',
      data: { view: e, faint: e.back },
      focusable: false,
    });
  }
  return { nodes, edges };
}
