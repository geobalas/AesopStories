import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { computeLayout, estimateCardSize, type ElkLike } from '../../src/layout';
import { DEFAULT_SOURCE_HANDLE, buildFlow, resolveSourceHandle } from '../../src/view';
import { deriveFixture } from './helpers';

describe('flow mapping', () => {
  it('routes handles inside hidden condition tabs to the enclosing block', () => {
    const anc = new Map([
      [
        'h9',
        [
          { tabKey: 'k#0', tab: 1, handle: 'h1' },
          { tabKey: 'k#1', tab: 0, handle: 'h2' },
        ],
      ],
      ['h3', []],
    ]);
    expect(resolveSourceHandle('h9', anc, {})).toBe('h1');
    expect(resolveSourceHandle('h9', anc, { 'k#0': 1 })).toBe('h9');
    expect(resolveSourceHandle('h9', anc, { 'k#0': 1, 'k#1': 1 })).toBe('h2');
    expect(resolveSourceHandle('h3', anc, {})).toBe('h3');
    expect(resolveSourceHandle('unknown', anc, {})).toBe(DEFAULT_SOURCE_HANDLE);
  });

  it('builds lane and card nodes; back-edges only in arrows mode', async () => {
    const { view } = deriveFixture('fixtures/anna');
    const sizes = new Map(view.cards.map((c) => [c.id, estimateCardSize(c)]));
    const layout = await computeLayout(
      { lanes: view.lanes, sizes, edges: view.edges, saved: new Map() },
      new ELK() as unknown as ElkLike,
    );
    const chips = buildFlow(view, layout, sizes, { backEdges: 'chips' }, {});
    expect(chips.nodes.filter((n) => n.type === 'card')).toHaveLength(28);
    expect(chips.nodes.filter((n) => n.type === 'lane')).toHaveLength(1);
    expect(chips.edges).toHaveLength(42);
    const arrows = buildFlow(view, layout, sizes, { backEdges: 'arrows' }, {});
    expect(arrows.edges).toHaveLength(49);
    expect(arrows.edges.filter((e) => e.data?.faint)).toHaveLength(7);
    const jEvent = chips.edges.find(
      (e) => e.source === 'after_barricade' && e.target === 'j_event',
    )!;
    expect(jEvent.sourceHandle).toMatch(/^h\d+$/);
  });
});
