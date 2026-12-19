/**
 * Deterministic card size estimates (CLAUDE.md §6.5). Never measures the DOM:
 * heights come from content with a fixed characters-per-line estimate. The card
 * CSS uses the same constants so estimates stay close to what is drawn.
 */
import type { CardView, ItemView, ReplyView } from '../view/cards';

export const CARD_WIDTH = 280;
export const CARD_HEADER = 36;
export const CARD_PAD_X = 10;
export const CARD_PAD_Y = 8;
export const ITEM_GAP = 6;
export const LINE_HEIGHT = 18;
export const MONO_LINE_HEIGHT = 16;
/** Average glyph width at the 13px UI font, used to estimate wrapping. */
export const CHAR_WIDTH = 7;
export const MONO_CHAR_WIDTH = 7.8;
export const BUBBLE_PAD_X = 8;
export const BUBBLE_PAD_Y = 6;
export const BUBBLE_MAX = 0.88;

export interface Size {
  width: number;
  height: number;
}

/** Greedy word wrap: number of lines `text` takes at `chars` characters per line. */
export function wrapLines(text: string, chars: number): number {
  const perLine = Math.max(4, Math.floor(chars));
  let lines = 0;
  for (const para of text.split('\n')) {
    let col = 0;
    let used = 1;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word.length;
      if (col > 0 && col + 1 + w > perLine) {
        used++;
        col = 0;
      }
      while (w > perLine) {
        used++;
        w -= perLine;
      }
      col += (col > 0 ? 1 : 0) + w;
    }
    lines += used;
  }
  return Math.max(1, lines);
}

const textLines = (text: string, width: number) =>
  wrapLines(text, (width * BUBBLE_MAX - 2 * BUBBLE_PAD_X) / CHAR_WIDTH);

function chipsHeight(n: number): number {
  return n > 0 ? 22 : 0;
}

function replyHeight(r: ReplyView, width: number): number {
  let h = 2 * BUBBLE_PAD_Y + textLines(r.label, width) * LINE_HEIGHT;
  if (r.condition) h += 20;
  if (r.target) h += 18;
  h += chipsHeight(r.chips.length);
  if (r.body.length > 0) h += 8 + itemsHeight(r.body, width - 16);
  return h;
}

export function itemHeight(item: ItemView, width: number): number {
  switch (item.kind) {
    case 'message': {
      let h = 2 * BUBBLE_PAD_Y + textLines(item.text, width) * LINE_HEIGHT;
      if (item.showSender) h += 14;
      if (item.target) h += 18;
      return h + chipsHeight(item.chips.length);
    }
    case 'wait':
      return 20;
    case 'reply':
      return replyHeight(item, width);
    case 'fork': {
      const rejoin = 18;
      if (item.layout === 'stacked') {
        return item.replies.reduce((s, r) => s + replyHeight(r, width) + ITEM_GAP, 0) + rejoin;
      }
      const colWidth = (width - (item.replies.length - 1) * 6) / item.replies.length;
      return Math.max(...item.replies.map((r) => replyHeight(r, colWidth))) + rejoin;
    }
    case 'cond': {
      const inner = width - 12;
      const tallest = Math.max(0, ...item.tabs.map((t) => itemsHeight(t.items, inner)));
      return 28 + tallest + 12;
    }
    case 'fact':
    case 'logic':
      return 22;
    case 'divert':
    case 'end':
      return 24;
    case 'chips':
      return 24;
    case 'raw': {
      const chars = (width - 16) / MONO_CHAR_WIDTH;
      const lines = item.text.split('\n').reduce((s, l) => s + wrapLines(l, chars), 0);
      return lines * MONO_LINE_HEIGHT + 12;
    }
    case 'section':
      return 26;
    case 'rejoin':
      return 16;
  }
}

export function itemsHeight(items: ItemView[], width: number): number {
  if (items.length === 0) return 0;
  return items.reduce((s, it) => s + itemHeight(it, width), 0) + (items.length - 1) * ITEM_GAP;
}

/** Estimated size of a scene card. The width is fixed. */
export function estimateCardSize(card: CardView): Size {
  const inner = CARD_WIDTH - 2 * CARD_PAD_X;
  const body = itemsHeight(card.items, inner);
  return {
    width: CARD_WIDTH,
    height: Math.ceil(CARD_HEADER + 2 * CARD_PAD_Y + Math.max(body, 18)),
  };
}
