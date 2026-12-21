import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { computeLayout, estimateCardSize, type ElkLike } from '../../src/layout';
import { derive } from '../../src/view/derive';
import { generateStory } from '../helpers/generate';

const CHARACTERS = '[{"id":"anna","name":"Anna","avatarColor":"#112233","startsUnlocked":true}]';
const onCI = !!process.env.CI;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** Stage 12 performance pass (CLAUDE.md §6.1, PLAN stage 12) on a 3,000-line story. */
describe('performance, 3,000 lines', () => {
  const sources = { ink: generateStory(3000), characters: CHARACTERS, endings: '{}', intro: null };

  it('parse + analyse + validate + cards (everything after an edit) in under 50 ms', () => {
    for (let i = 0; i < 3; i++) derive(sources);
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t = performance.now();
      derive(sources);
      times.push(performance.now() - t);
    }
    const ms = median(times);
    console.log(`[bench] derive(3,000 lines): ${ms.toFixed(1)} ms (median of 9)`);
    if (!onCI) expect(ms).toBeLessThan(50);
  });

  it('lays out every scene in under 1 s', async () => {
    const { view } = derive(sources);
    const input = {
      lanes: view.lanes.map((l) => ({ id: l.id, cards: l.cards })),
      sizes: new Map(view.cards.map((c) => [c.id, estimateCardSize(c)])),
      edges: view.edges,
      saved: new Map<string, { x: number; y: number }>(),
    };
    await computeLayout(input, new ELK() as unknown as ElkLike); // warm up
    const t = performance.now();
    const result = await computeLayout(input, new ELK() as unknown as ElkLike);
    const ms = performance.now() - t;
    console.log(`[bench] layout of ${view.cards.length} scenes: ${ms.toFixed(0)} ms`);
    expect(result.positions.size).toBe(view.cards.length);
    if (!onCI) expect(ms).toBeLessThan(1000);
  }, 20_000);
});
