import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import {
  buildLaneGraph,
  computeLayout,
  estimateCardSize,
  layoutKey,
  type ElkLike,
  type LayoutInput,
} from '../../src/layout';
import type { StoryView } from '../../src/view';
import { deriveFixture, deriveSrc } from '../view/helpers';

const elk = new ELK() as unknown as ElkLike;

function input(view: StoryView, saved = new Map<string, { x: number; y: number }>()): LayoutInput {
  return {
    lanes: view.lanes.map((l) => ({ id: l.id, cards: l.cards })),
    sizes: new Map(view.cards.map((c) => [c.id, estimateCardSize(c)])),
    edges: view.edges,
    saved,
  };
}

describe('layout', () => {
  it('is identical across runs (exact coordinates)', async () => {
    const view = deriveFixture('fixtures/anna').view;
    const a = await computeLayout(input(view), elk);
    const b = await computeLayout(input(view), new ELK() as unknown as ElkLike);
    expect([...a.positions]).toEqual([...b.positions]);
    expect(a.lanes).toEqual(b.lanes);
    expect(a.positions.size).toBe(28);
    expect(
      [...a.positions.values()].every((p) => Number.isInteger(p.x) && Number.isInteger(p.y)),
    ).toBe(true);
  });

  it('reads left to right and keeps source order within a layer', async () => {
    const view = deriveSrc(
      '=== k ===\n* [1] -> a\n* [2] -> b\n* [3] -> c\n=== a ===\n=== b ===\n=== c ===\n',
    ).view;
    const { positions } = await computeLayout(input(view), elk);
    const p = (id: string) => positions.get(id)!;
    expect(p('a').x).toBeGreaterThan(p('k').x);
    expect(p('a').x).toBe(p('b').x);
    expect(p('a').y).toBeLessThan(p('b').y);
    expect(p('b').y).toBeLessThan(p('c').y);
  });

  it('feeds ELK nodes and edges in source order, without back-edges or duplicates', () => {
    const view = deriveFixture('fixtures/anna').view;
    const lane = view.lanes[0]!;
    const g = buildLaneGraph(lane.id, lane.cards, input(view));
    expect(g.children!.map((c) => c.id)).toEqual(lane.cards);
    expect(g.layoutOptions).toMatchObject({
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.randomSeed': '1',
      'elk.direction': 'RIGHT',
    });
    const back = new Set(view.edges.filter((e) => e.back).map((e) => e.id));
    expect(g.edges!.some((e) => back.has(e.id))).toBe(false);
    const pairs = g.edges!.map((e) => `${e.sources[0]}>${e.targets[0]}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it('keeps saved positions exactly and puts other cards to the right of them', async () => {
    const d = deriveFixture('fixtures/two-characters');
    const saved = new Map(
      [...d.analysis.story.layout.positions].map(([k, p]) => [k, { x: p.x, y: p.y }]),
    );
    const { positions, lanes } = await computeLayout(input(d.view, saved), elk);
    expect(positions.get('start')).toEqual({ x: 0, y: 40 });
    expect(positions.get('anna_wait')).toEqual({ x: 340, y: 40 });
    expect(positions.get('anna_relief')!.x).toBeGreaterThanOrEqual(340 + 280);
    expect(lanes.map((l) => l.id)).toEqual(['anna', 'marek']);
    expect(lanes[1]!.y).toBeGreaterThan(lanes[0]!.y + lanes[0]!.height - 1);
    expect(positions.get('marek_start')!.y).toBeGreaterThan(lanes[1]!.y);
  });

  it('adding a knot does not move positioned knots', async () => {
    const src = '=== a ===\nA # from:x\n-> b\n=== b ===\nB # from:x\n';
    const saved = new Map([
      ['a', { x: 10, y: 20 }],
      ['b', { x: 400, y: 20 }],
    ]);
    const before = await computeLayout(input(deriveSrc(src).view, saved), elk);
    const after = await computeLayout(
      input(deriveSrc(`${src}-> c\n=== c ===\nC # from:x\n`).view, saved),
      elk,
    );
    expect(after.positions.get('a')).toEqual(before.positions.get('a'));
    expect(after.positions.get('b')).toEqual(before.positions.get('b'));
    expect(after.positions.get('c')!.x).toBeGreaterThan(400);
  });

  it('cache key changes only when layout-relevant data changes', () => {
    const v = deriveSrc('=== a ===\nHi\n-> b\n=== b ===\n').view;
    const k1 = layoutKey(input(v));
    expect(layoutKey(input(deriveSrc('=== a ===\nHi\n-> b\n=== b ===\n').view))).toBe(k1);
    expect(layoutKey(input(deriveSrc('=== a ===\nHo\n-> b\n=== b ===\n').view))).toBe(k1);
    expect(layoutKey(input(deriveSrc('=== a ===\nHi\n=== b ===\n').view))).not.toBe(k1);
  });
});
