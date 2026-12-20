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

/**
 * Compact cards: bubbles show one line with tighter spacing, rejoining
 * replies stack, and reply bodies collapse to one "n messages" line.
 */
export const COMPACT_LINES = 1;
export const COMPACT_LINE_HEIGHT = 15;
export const COMPACT_BUBBLE_PAD_Y = 3;
export const COMPACT_ITEM_GAP = 3;
export const COLLAPSED_BODY = 16;
export const COMPACT_REJOIN = 10;
/** The row after a reply's messages when it has no target (just the drag handle). */
export const REPLY_END = 10;

export interface SizeOptions {
  compact?: boolean;
}

const metrics = (o: SizeOptions) =>
  o.compact
    ? { line: COMPACT_LINE_HEIGHT, padY: COMPACT_BUBBLE_PAD_Y, gap: COMPACT_ITEM_GAP }
    : { line: LINE_HEIGHT, padY: BUBBLE_PAD_Y, gap: ITEM_GAP };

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

const textLines = (text: string, width: number, o: SizeOptions) => {
  const n = wrapLines(text, (width * BUBBLE_MAX - 2 * BUBBLE_PAD_X) / CHAR_WIDTH);
  return o.compact ? Math.min(n, COMPACT_LINES) : n;
};

function chipsHeight(n: number): number {
  return n > 0 ? 22 : 0;
}

function replyHeight(r: ReplyView, width: number, o: SizeOptions): number {
  const m = metrics(o);
  let h = 2 * m.padY + textLines(r.label, width, o) * m.line;
  if (r.condition) h += 20;
  if (r.target) h += 18;
  h += chipsHeight(r.chips.length);
  if (r.body.length > 0) {
    h += o.compact ? COLLAPSED_BODY : 8 + itemsHeight(r.body, width - 16, o);
    if (!r.target) h += REPLY_END; // the empty row that carries the handle
  }
  return h;
}

export function itemHeight(item: ItemView, width: number, o: SizeOptions = {}): number {
  switch (item.kind) {
    case 'message': {
      const m = metrics(o);
      let h = 2 * m.padY + textLines(item.text, width, o) * m.line;
      if (item.showSender) h += 14;
      if (item.target) h += 18;
      return h + chipsHeight(item.chips.length);
    }
    case 'wait':
      return 20;
    case 'reply':
      return replyHeight(item, width, o);
    case 'fork': {
      const rejoin = o.compact ? COMPACT_REJOIN : 18;
      if (item.layout === 'stacked' || o.compact) {
        const gap = metrics(o).gap;
        return item.replies.reduce((s, r) => s + replyHeight(r, width, o) + gap, 0) + rejoin;
      }
      const colWidth = (width - (item.replies.length - 1) * 6) / item.replies.length;
      return Math.max(...item.replies.map((r) => replyHeight(r, colWidth, o))) + rejoin;
    }
    case 'cond': {
      const inner = width - 12;
      const tallest = Math.max(0, ...item.tabs.map((t) => itemsHeight(t.items, inner, o)));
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

export function itemsHeight(items: ItemView[], width: number, o: SizeOptions = {}): number {
  if (items.length === 0) return 0;
  const gap = metrics(o).gap;
  return items.reduce((s, it) => s + itemHeight(it, width, o), 0) + (items.length - 1) * gap;
}

/** Estimated size of a scene card. The width is fixed. */
export function estimateCardSize(card: CardView, o: SizeOptions = {}): Size {
  const inner = CARD_WIDTH - 2 * CARD_PAD_X;
  const body = itemsHeight(card.items, inner, o);
  return {
    width: CARD_WIDTH,
    height: Math.ceil(CARD_HEADER + 2 * CARD_PAD_Y + Math.max(body, 18)),
  };
}
