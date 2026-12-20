/**
 * The scene graph (CLAUDE.md §6.4, §7.2): edges between knots, roots, lanes,
 * back-edges (ordered DFS) and reachability.
 */
import { resolveRoots, type ResolvedRoot } from '../format/contract';
import type { NodeId } from '../syntax';
import {
  forEachItem,
  knotItems,
  type DivertTarget,
  type Item,
  type Story,
  type Tag,
} from './model';

export type EdgeKind = 'choice' | 'divert' | 'unlock';

export interface Edge {
  /** `e<index>`; stable for a given source. */
  id: string;
  index: number;
  from: string;
  /** The choice that owns the divert, or the item itself. */
  fromItem: NodeId;
  /** The line (or reply) the divert is written on; undefined for unlock edges. */
  divertItem?: NodeId;
  /** Target knot, `END`, `DONE`, or the unresolved name when `missing`. */
  to: string;
  kind: EdgeKind;
  /** Inside a condition (drawn dashed). */
  conditional: boolean;
  /** The enclosing conditions (`else` for else branches), joined with ` and `. */
  label?: string;
  /** For choice edges: the reply's own `{…}` condition. */
  choiceCondition?: string;
  target?: DivertTarget;
  /** Target doesn't resolve to any knot (FLOW001). */
  missing: boolean;
  /** A divert to a stitch or label inside the same knot. */
  internal: boolean;
  /** Source and target are in different lanes. */
  crossLane: boolean;
  backEdge: boolean;
}

export interface Graph {
  /** Knot names in source order. */
  nodes: string[];
  edges: Edge[];
  /** Roots in characters.json order. */
  roots: ResolvedRoot[];
  /** Existing knots the story can start from: the top-level divert target and roots. */
  entries: string[];
  /** Knot → lane (contact id), or null for "Unassigned". */
  lanes: Map<string, string | null>;
  outgoing: Map<string, Edge[]>;
  incoming: Map<string, Edge[]>;
  reachable: Set<string>;
  /** Knots not reachable from any entry, in source order. */
  unreachable: string[];
}

export interface GraphOptions {
  /** characters.json entries; when undefined (file broken), every sender counts as a lane. */
  characters?: ReadonlyArray<{ id: string; startsUnlocked: boolean }>;
}

type EdgeDraft = Omit<Edge, 'id' | 'index' | 'crossLane' | 'backEdge'>;

function collectEdges(story: Story, roots: ResolvedRoot[], knots: Set<string>): EdgeDraft[] {
  const rootOf = new Map(roots.map((r) => [r.contact, r.knot]));
  const out: EdgeDraft[] = [];

  for (const knot of story.knots) {
    const divertEdge = (
      target: DivertTarget,
      fromItem: NodeId,
      kind: EdgeKind,
      conds: string[],
      divertItem: NodeId,
      choiceCondition?: string,
    ) => {
      let to: string;
      if (target.kind === 'end') to = 'END';
      else if (target.kind === 'done') to = 'DONE';
      else if (target.knot !== undefined) to = target.knot;
      else to = target.raw;
      out.push({
        from: knot.name,
        fromItem,
        divertItem,
        to,
        kind,
        conditional: conds.length > 0,
        label: conds.length > 0 ? conds.join(' and ') : undefined,
        choiceCondition,
        target,
        missing: target.kind === 'unknown',
        internal:
          (target.kind === 'stitch' || target.kind === 'label') && target.knot === knot.name,
      });
    };
    const unlockEdges = (tags: Tag[], fromItem: NodeId, conds: string[]) => {
      for (const t of tags) {
        if (t.name !== 'unlock') continue;
        const root = t.args[0] !== undefined ? rootOf.get(t.args[0]) : undefined;
        if (root === undefined) continue;
        out.push({
          from: knot.name,
          fromItem,
          to: root,
          kind: 'unlock',
          conditional: conds.length > 0,
          label: conds.length > 0 ? conds.join(' and ') : undefined,
          missing: !knots.has(root),
          internal: false,
        });
      }
    };

    const walk = (items: Item[], owner: NodeId | undefined, conds: string[]) => {
      const kind: EdgeKind = owner !== undefined ? 'choice' : 'divert';
      for (const it of items) {
        switch (it.t) {
          case 'message':
            unlockEdges(it.tags, it.cstId, conds);
            if (it.divert) divertEdge(it.divert, owner ?? it.cstId, kind, conds, it.cstId);
            break;
          case 'tagline':
            unlockEdges(it.tags, it.cstId, conds);
            break;
          case 'divert':
            divertEdge(it.target, owner ?? it.cstId, kind, conds, it.cstId);
            break;
          case 'choice':
            unlockEdges(it.tags, it.cstId, conds);
            if (it.divert) {
              divertEdge(it.divert, it.cstId, 'choice', [], it.cstId, it.condition?.text);
            }
            walk(it.body, it.cstId, []);
            break;
          case 'cond':
            for (const b of it.branches) {
              const label = b.isElse ? 'else' : (b.condition?.text ?? 'always');
              walk(b.body, owner, [...conds, label]);
            }
            break;
          default:
            break;
        }
      }
    };
    walk(knotItems(knot), undefined, []);
  }
  return out;
}

/** Dominant sender per knot (most messages; ties → first sender in source order). */
function dominantSenders(story: Story, known: Set<string> | undefined): Map<string, string> {
  const result = new Map<string, string>();
  for (const knot of story.knots) {
    const counts = new Map<string, number>();
    forEachItem(knotItems(knot), (it) => {
      if (it.t === 'message' && it.from && (!known || known.has(it.from))) {
        counts.set(it.from, (counts.get(it.from) ?? 0) + 1);
      }
    });
    let best: string | undefined;
    let bestCount = 0;
    for (const [contact, n] of counts) {
      if (n > bestCount) {
        best = contact;
        bestCount = n;
      }
    }
    if (best !== undefined && !result.has(knot.name)) result.set(knot.name, best);
  }
  return result;
}

export function buildGraph(story: Story, options: GraphOptions = {}): Graph {
  const nodes: string[] = [];
  const order = new Map<string, number>();
  for (const k of story.knots) {
    if (!order.has(k.name)) {
      order.set(k.name, nodes.length);
      nodes.push(k.name);
    }
  }
  const knots = new Set(nodes);

  const roots = resolveRoots({
    characters: options.characters ?? [],
    knots,
    explicitRoots: story.layout.roots,
    topDivert: story.topDivert,
  });

  const edges: Edge[] = collectEdges(story, roots, knots).map((e, index) => ({
    ...e,
    id: `e${index}`,
    index,
    crossLane: false,
    backEdge: false,
  }));

  const outgoing = new Map<string, Edge[]>(nodes.map((n) => [n, []]));
  const incoming = new Map<string, Edge[]>(nodes.map((n) => [n, []]));
  for (const e of edges) {
    outgoing.get(e.from)?.push(e);
    incoming.get(e.to)?.push(e);
  }

  // Entry points, in source order.
  const entrySet = new Set<string>();
  if (story.topDivert !== undefined && knots.has(story.topDivert)) entrySet.add(story.topDivert);
  for (const r of roots) if (knots.has(r.knot)) entrySet.add(r.knot);
  const entries = [...entrySet].sort((a, b) => order.get(a)! - order.get(b)!);

  // Back-edges: iterative DFS from the entries, then from any knot not yet visited,
  // following flow edges (not unlock, not internal) in source order.
  const flow = (e: Edge) => e.kind !== 'unlock' && !e.internal && knots.has(e.to);
  const state = new Map<string, 1 | 2>(); // 1 = on stack, 2 = done
  for (const start of [...entries, ...nodes]) {
    if (state.has(start)) continue;
    state.set(start, 1);
    const stack: Array<{ knot: string; i: number }> = [{ knot: start, i: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const out = outgoing.get(top.knot)!;
      if (top.i < out.length) {
        const e = out[top.i++]!;
        if (!flow(e)) continue;
        const s = state.get(e.to);
        if (s === 1) e.backEdge = true;
        else if (s === undefined) {
          state.set(e.to, 1);
          stack.push({ knot: e.to, i: 0 });
        }
      } else {
        state.set(top.knot, 2);
        stack.pop();
      }
    }
  }

  // Lanes: dominant sender, else the lane of the first incoming flow edge.
  const known = options.characters ? new Set(options.characters.map((c) => c.id)) : undefined;
  const dominant = dominantSenders(story, known);
  const lanes = new Map<string, string | null>();
  const laneOf = (knot: string, visiting: Set<string>): string | null => {
    const cached = lanes.get(knot);
    if (cached !== undefined) return cached;
    const own = dominant.get(knot);
    if (own !== undefined) return own;
    if (visiting.has(knot)) return null;
    visiting.add(knot);
    const first = incoming.get(knot)!.find((e) => flow(e) && e.from !== knot);
    return first ? laneOf(first.from, visiting) : null;
  };
  for (const n of nodes) lanes.set(n, laneOf(n, new Set()));
  for (const e of edges) {
    if (knots.has(e.to) && e.from !== e.to) e.crossLane = lanes.get(e.from) !== lanes.get(e.to);
  }

  // Reachability: every edge, conditions ignored.
  const reachable = new Set<string>(entries);
  const queue = [...entries];
  while (queue.length > 0) {
    const k = queue.shift()!;
    for (const e of outgoing.get(k)!) {
      if (knots.has(e.to) && !reachable.has(e.to)) {
        reachable.add(e.to);
        queue.push(e.to);
      }
    }
  }

  return {
    nodes,
    edges,
    roots,
    entries,
    lanes,
    outgoing,
    incoming,
    reachable,
    unreachable: nodes.filter((n) => !reachable.has(n)),
  };
}
