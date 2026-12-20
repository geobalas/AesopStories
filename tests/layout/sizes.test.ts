import { describe, expect, it } from 'vitest';
import { CARD_WIDTH, estimateCardSize, itemHeight, wrapLines } from '../../src/layout';
import type { CardView } from '../../src/view';
import { deriveFixture } from '../view/helpers';

describe('card sizes', () => {
  it('wraps words greedily', () => {
    expect(wrapLines('', 10)).toBe(1);
    expect(wrapLines('hello world', 11)).toBe(1);
    expect(wrapLines('hello world', 10)).toBe(2);
    expect(wrapLines('a'.repeat(25), 10)).toBe(3);
    expect(wrapLines('one\ntwo', 40)).toBe(2);
  });

  it('is deterministic and uses the fixed card width', () => {
    const a = deriveFixture('fixtures/anna').view.cards.map((c) => estimateCardSize(c));
    const b = deriveFixture('fixtures/anna').view.cards.map((c) => estimateCardSize(c));
    expect(a).toEqual(b);
    expect(new Set(a.map((s) => s.width))).toEqual(new Set([CARD_WIDTH]));
    expect(a.every((s) => Number.isInteger(s.height) && s.height > 40)).toBe(true);
  });

  it('grows with content and sizes condition blocks by their tallest tab', () => {
    const base: CardView = {
      id: 'k',
      name: 'k',
      lane: 'x',
      color: '#000',
      rootOf: [],
      items: [],
      hasParams: false,
    };
    const msg = (text: string) => ({
      key: text,
      kind: 'message' as const,
      cstId: 1,
      color: '#000',
      showSender: false,
      text,
      chips: [],
    });
    const short = estimateCardSize({ ...base, items: [msg('Hi')] }).height;
    const long = estimateCardSize({ ...base, items: [msg('word '.repeat(60))] }).height;
    expect(long).toBeGreaterThan(short);
    const cond = {
      key: 'c',
      kind: 'cond' as const,
      cstId: 2,
      tabKey: 'k#0',
      visit: false,
      handle: 'h2',
      tabs: [
        { label: 'a', title: 'a', items: [msg('Hi')] },
        { label: 'b', title: 'b', items: [msg('Hi'), msg('there'), msg('again')] },
      ],
    };
    const tallTab = itemHeight({ ...cond, tabs: [cond.tabs[1]!] }, 260);
    expect(itemHeight(cond, 260)).toBe(tallTab);
  });
});

describe('compact cards', () => {
  it('are deterministic and much shorter: anna start is under half its normal height', () => {
    const cards = deriveFixture('fixtures/anna').view.cards;
    const start = cards.find((c) => c.name === 'start')!;
    const full = estimateCardSize(start).height;
    const compact = estimateCardSize(start, { compact: true }).height;
    expect(compact).toBe(estimateCardSize(start, { compact: true }).height);
    expect(compact).toBeLessThan(full / 2);
    for (const c of cards) {
      expect(estimateCardSize(c, { compact: true }).height).toBeLessThanOrEqual(
        estimateCardSize(c).height,
      );
    }
  });
});
