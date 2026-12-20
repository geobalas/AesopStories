/**
 * Message and item ops (CLAUDE.md §6.6 "Messages"): set text / sender, add,
 * delete, move up/down, split, merge. Ops that can't apply safely return no
 * patches (the UI doesn't offer them).
 */
import { tagSpec } from '../../format/contract';
import type { CstNode, GatherNode, NodeId } from '../../syntax';
import { eolLength, escapeText, tagText, unescapeText } from '../format';
import type { TextPatch } from '../patch';
import { EditContext, isItemNode, isPlainItem, tail } from './context';
import { addTagPatches, orderTags, setTagPatches } from './tags';

/** Where a new item goes: next to an item, or at the start/end of a container. */
export type ItemAnchor =
  | { cstId: NodeId; where: 'before' | 'after' }
  /** A knot, stitch, reply (choice) or condition branch. */
  | { container: NodeId; where: 'start' | 'end' };

export type NewItem =
  /** `tags` are tag bodies (`delay:5m`); `from` is written first. */
  | { kind: 'message'; text: string; from?: string; tags?: string[] }
  | { kind: 'tags'; tags: string[] }
  /** `-> target` (a scene, END or DONE). */
  | { kind: 'divert'; target: string }
  /** `{condition: -> target}`; the condition is written as Ink. */
  | { kind: 'condDivert'; condition: string; target: string }
  /** `# ending:<id>` then `-> END`. */
  | { kind: 'ending'; ending: string }
  /**
   * A condition block holding its first message (inkjs rejects an empty
   * block): `{condition:` / `    text # from:x` / `}`.
   */
  | { kind: 'condition'; condition: string; text: string; from?: string }
  /** `~ name = value` (a story fact change); `value` is Ink. */
  | { kind: 'set'; name: string; value: string };

/** Items that leave the scene: nothing may follow them in their container. */
const LEAVES = new Set<NewItem['kind']>(['divert', 'ending']);
const isTargetName = (t: string) => /^(?:[A-Za-z_]\w*)(?:\.[A-Za-z_]\w*)*$/.test(t);

export interface OpResult {
  patches: TextPatch[];
  /** Offset in the new source of the item to select afterwards. */
  select?: number;
}

const NONE: OpResult = { patches: [] };

/** The plain text of a line made only of text runs, or undefined if it has other Ink in it. */
export function plainLineText(n: CstNode): string | undefined {
  const { inline } = tail(n);
  if (!inline.every((i) => i.kind === 'Text')) return undefined;
  return unescapeText(inline.map((i) => (i.kind === 'Text' ? i.text : '')).join(''));
}

/** End of a gather's `-` markers and `(label)`. */
function gatherHeadEnd(n: GatherNode): number {
  const label = n.children.find((c) => c.kind === 'Tok' && c.role === 'label');
  return (label ?? n.markers).span.end;
}

// ─── Text and sender ──────────────────────────────────────────────────────────

/**
 * Replaces a message's text. `ink: true` writes the text as Ink (for messages
 * with `{…}` constructs, shown as written); otherwise it's escaped.
 */
export function setMessageText(
  ctx: EditContext,
  cstId: NodeId,
  text: string,
  ink = false,
): OpResult {
  const n = ctx.node(cstId);
  if (!n || (n.kind !== 'ContentLine' && n.kind !== 'Gather' && n.kind !== 'TagLine')) return NONE;
  const value = ink ? text.replace(/\r\n|\r|\n/g, ' ').trim() : escapeText(text.trim());
  const { inline, tags, divert } = tail(n);
  const first = inline[0];
  const last = inline.at(-1);
  if (first && last) {
    if (ctx.src.slice(first.span.start, last.span.end) === value) return NONE;
    if (value === '') {
      // Remove the text and the space after it.
      const next = divert ?? tags[0];
      const end = next ? next.span.start : last.span.end;
      return { patches: [{ file: 'ink', start: first.span.start, end, text: '' }] };
    }
    return { patches: [{ file: 'ink', start: first.span.start, end: last.span.end, text: value }] };
  }
  if (value === '') return NONE;
  if (n.kind === 'TagLine') {
    const at = tags[0]!.span.start;
    return { patches: [{ file: 'ink', start: at, end: at, text: value + ctx.tagStyle.before }] };
  }
  if (n.kind === 'Gather') {
    const at = gatherHeadEnd(n);
    return { patches: [{ file: 'ink', start: at, end: at, text: ' ' + value }] };
  }
  // A content line with only a divert and/or tags.
  const at = (divert ?? tags[0])?.span.start;
  if (at === undefined) return NONE;
  return { patches: [{ file: 'ink', start: at, end: at, text: value + ' ' }] };
}

export function setSender(ctx: EditContext, cstId: NodeId, contact: string): OpResult {
  const n = ctx.node(cstId);
  if (!n || !['ContentLine', 'Gather', 'TagLine'].includes(n.kind)) return NONE;
  const from = tail(n).tags.find((t) => t.text.split(':')[0]!.trim() === 'from');
  if (from) return setTagPatches(ctx, from.id, `from:${contact}`);
  return addTagPatches(ctx, cstId, `from:${contact}`);
}

// ─── Adding ───────────────────────────────────────────────────────────────────

function newLines(ctx: EditContext, indent: string, item: NewItem): string[] | undefined {
  switch (item.kind) {
    case 'divert':
      return isTargetName(item.target) ? [`${indent}-> ${item.target}`] : undefined;
    case 'condDivert': {
      const cond = item.condition.replace(/\r\n|\r|\n/g, ' ').trim();
      if (!cond || !isTargetName(item.target)) return undefined;
      return [`${indent}{${cond}: -> ${item.target}}`];
    }
    case 'condition': {
      const cond = oneLine(item.condition);
      const msg = newLine(ctx, indent + ctx.indentUnit, {
        kind: 'message',
        text: item.text,
        ...(item.from ? { from: item.from } : {}),
      });
      if (!cond || /[{}]/.test(cond) || msg === undefined) return undefined;
      return [`${indent}{${cond}:`, msg, `${indent}}`];
    }
    case 'set': {
      const value = oneLine(item.value);
      if (!/^[A-Za-z_]\w*$/.test(item.name) || !value) return undefined;
      return [`${indent}~ ${item.name} = ${value}`];
    }
    case 'ending': {
      const id = item.ending.trim();
      if (!/^[^\s#:]+$/.test(id)) return undefined;
      return [`${indent}#${ctx.tagStyle.after}ending:${id}`, `${indent}-> END`];
    }
    default: {
      const line = newLine(ctx, indent, item);
      return line === undefined ? undefined : [line];
    }
  }
}

const oneLine = (s: string) => s.replace(/\r\n|\r|\n/g, ' ').trim();

function newLine(
  ctx: EditContext,
  indent: string,
  item: Extract<NewItem, { kind: 'message' | 'tags' }>,
): string | undefined {
  if (item.kind === 'tags') {
    if (item.tags.length === 0) return undefined;
    const [first, ...rest] = orderTags(item.tags);
    return `${indent}#${ctx.tagStyle.after}${first}${rest.map((t) => tagText(ctx.tagStyle, t)).join('')}`;
  }
  const text = escapeText(item.text.trim());
  if (text === '') return undefined; // an empty message would be a tag-only line
  const tags = orderTags([...(item.from ? [`from:${item.from}`] : []), ...(item.tags ?? [])]);
  return indent + text + tags.map((t) => tagText(ctx.tagStyle, t)).join('');
}

/**
 * Whether the story always leaves at the end of this line (`-> END`,
 * `-> scene`, or text ending in a divert): a line after it would never be shown.
 * Tunnels and threads aren't modelled diverts (they're raw), so they don't count.
 */
function leavesFlow(n: CstNode | undefined): boolean {
  if (!n) return false;
  if (n.kind === 'DivertLine') return true;
  return (n.kind === 'ContentLine' || n.kind === 'Gather') && n.divert !== undefined;
}

/** Where a line inserted at `anchor` goes, and its indentation. */
function insertionPoint(
  ctx: EditContext,
  anchor: ItemAnchor,
): { at: number; indent: string } | undefined {
  if ('cstId' in anchor) {
    const n = ctx.node(anchor.cstId);
    if (!n || !isItemNode(n)) return undefined;
    const { items, index } = ctx.siblings(n);
    if (anchor.where === 'before') {
      // Before a rejoin point the line would join the reply above it; between
      // two replies it would become the first reply's body.
      if (n.kind === 'Gather') return undefined;
      if (n.kind === 'Choice' && items[index - 1]?.kind === 'Choice') return undefined;
      if (leavesFlow(items[index - 1])) return undefined; // never reached
      return { at: n.span.start, indent: ctx.indent(n) };
    }
    if (n.kind === 'Choice') return undefined; // it would become the reply's body
    if (leavesFlow(n)) return undefined; // never reached
    return { at: n.span.end, indent: ctx.indent(n) };
  }
  const c = ctx.node(anchor.container);
  if (!c) return undefined;
  let head: CstNode | undefined;
  let inner: string;
  switch (c.kind) {
    case 'Knot':
      head = c.header;
      inner = '';
      break;
    case 'Stitch':
      head = c.header;
      inner = '';
      break;
    case 'Choice':
      head = c.head;
      inner = ctx.indent(c) + ctx.indentUnit;
      break;
    case 'CondBranch': {
      head = c.children.find((x) => x.kind === 'CondBranchHead');
      const block = ctx.parent(c.id)!;
      inner = ctx.indent(block) + ctx.indentUnit;
      break;
    }
    default:
      return undefined;
  }
  const items = c.children.filter(isItemNode);
  const first = items[0];
  const indent = first ? ctx.indent(first) : inner;
  if (anchor.where === 'start' || !items.length) {
    const at = head ? head.span.end : c.span.start;
    // A rejoin point or reply first: a message there would be fine, but a knot
    // or stitch header must stay first, which `at` already guarantees.
    return { at, indent };
  }
  const last = items.at(-1)!;
  if (last.kind === 'Choice' || leavesFlow(last)) return undefined;
  return { at: last.span.end, indent: ctx.indent(last) };
}

/** The container an item inserted at `anchor` goes into, and the item after it. */
function insertionPlace(
  ctx: EditContext,
  anchor: ItemAnchor,
): { container?: CstNode; next?: CstNode } {
  if ('cstId' in anchor) {
    const n = ctx.node(anchor.cstId);
    if (!n) return {};
    const { items, index } = ctx.siblings(n);
    return { container: ctx.parent(n.id), next: anchor.where === 'before' ? n : items[index + 1] };
  }
  const c = ctx.node(anchor.container);
  if (!c) return {};
  return { container: c, next: anchor.where === 'start' ? ctx.items(c)[0] : undefined };
}

export function addItem(ctx: EditContext, anchor: ItemAnchor, item: NewItem): OpResult {
  const point = insertionPoint(ctx, anchor);
  if (!point) return NONE;
  const { container, next } = insertionPlace(ctx, anchor);
  // A divert or ending leaves the scene: only replies' rejoin points may follow.
  if (LEAVES.has(item.kind) && next && next.kind !== 'Gather') return NONE;
  const lines = newLines(ctx, point.indent, item);
  if (lines === undefined) return NONE;
  const select = (first: number) => first + point.indent.length;
  // A reply that jumps on its own line (`* [x] -> y`) would jump before the
  // new line: the jump moves to the end of its body (`* [x]` / text / `-> y`).
  if (container?.kind === 'Choice' && container.head.divert && !LEAVES.has(item.kind)) {
    const d = container.head.divert;
    let start = d.span.start;
    while (start > 0 && (ctx.src[start - 1] === ' ' || ctx.src[start - 1] === '\t')) start--;
    const remove: TextPatch = { file: 'ink', start, end: d.span.end, text: '' };
    const body = ctx.items(container);
    const bodyEnd = body.length ? ctx.ownEnd(body.at(-1)!) : container.head.span.end;
    const divertLine = point.indent + ctx.text(d);
    if (point.at === bodyEnd) {
      const { patch, first } = ctx.insertLines(point.at, [...lines, divertLine]);
      return { patches: [remove, patch], select: select(first) };
    }
    const { patch, first } = ctx.insertLines(point.at, lines);
    const { patch: tailPatch } = ctx.insertLines(bodyEnd, [divertLine]);
    return { patches: [remove, patch, tailPatch], select: select(first) };
  }
  const { patch, first } = ctx.insertLines(point.at, lines);
  return { patches: [patch], select: select(first) };
}

// ─── Deleting and moving ──────────────────────────────────────────────────────

export function deleteItem(ctx: EditContext, cstId: NodeId): OpResult {
  const n = ctx.node(cstId);
  if (!n) return NONE;
  if (n.kind === 'Gather') {
    // Keep the rejoin point; remove its text, divert and tags.
    const { inline, tags, divert } = tail(n);
    const parts = [...inline, ...(divert ? [divert] : []), ...tags];
    if (parts.length === 0) return NONE;
    const start = gatherHeadEnd(n);
    const end = parts.at(-1)!.span.end;
    return { patches: [{ file: 'ink', start, end, text: '' }], select: n.span.start };
  }
  if (!isPlainItem(n) && n.kind !== 'Choice') return NONE;
  const { items, index } = ctx.siblings(n);
  // Ink rejects an empty `- …:` branch, and a block with nothing in it. Only
  // the first branch of a block with other branches may be empty.
  const parent = ctx.parent(n.id);
  if (parent?.kind === 'CondBranch' && items.length === 1) {
    const block = ctx.parent(parent.id);
    const headed = parent.children.some((c) => c.kind === 'CondBranchHead');
    const others = block?.kind === 'CondBlock' ? block.branches.length > 1 : false;
    if (headed || !others) return NONE;
  }
  const prev = items[index - 1];
  const next = items[index + 1];
  // A reply goes with its body, but not with trailing comments (they usually
  // introduce what follows).
  const patch =
    n.kind === 'Choice' ? ctx.deleteRange(n.span.start, ctx.ownEnd(n)) : ctx.deleteLines(n);
  const select = prev ? prev.span.start : next ? patch.start : undefined;
  return { patches: [patch], ...(select !== undefined ? { select } : {}) };
}

export function moveItem(ctx: EditContext, cstId: NodeId, dir: -1 | 1): OpResult {
  const n = ctx.node(cstId);
  if (!n) return NONE;
  const { items, index } = ctx.siblings(n);
  const other = items[index + dir];
  if (!other) return NONE;
  // Lines swap with lines, and replies (with their bodies) with replies.
  const ok =
    (isPlainItem(n) && isPlainItem(other)) || (n.kind === 'Choice' && other.kind === 'Choice');
  if (!ok) return NONE;
  const [a, b] = dir < 0 ? [other, n] : [n, other];
  const end = (x: CstNode) => {
    const own = ctx.ownEnd(x);
    return own - eolLength(ctx.src.slice(x.span.start, own));
  };
  const aEnd = end(a);
  const bEnd = end(b);
  const aText = ctx.src.slice(a.span.start, aEnd);
  const bText = ctx.src.slice(b.span.start, bEnd);
  const patches: TextPatch[] = [
    { file: 'ink', start: a.span.start, end: aEnd, text: bText },
    { file: 'ink', start: b.span.start, end: bEnd, text: aText },
  ];
  const select = dir < 0 ? a.span.start : a.span.start + bText.length + (b.span.start - aEnd);
  return { patches, select };
}

// ─── Split and merge ──────────────────────────────────────────────────────────

/** Tags that stay on the first part when a message is split. */
const KEEP_ON_FIRST = new Set(['from', 'delay', 'typing']);

const tagName = (body: string) => body.split(':')[0]!.trim();

/**
 * Splits a message at `at` (an index into its plain text). The first part keeps
 * the sender, wait-before and typing time; the second gets the sender, the
 * other tags (what happens after the message) and any divert.
 */
export function splitMessage(ctx: EditContext, cstId: NodeId, at: number): OpResult {
  const n = ctx.node(cstId);
  if (n?.kind !== 'ContentLine') return NONE;
  const plain = plainLineText(n);
  if (plain === undefined) return NONE;
  const first = plain.slice(0, at).trimEnd();
  const second = plain.slice(at).trimStart();
  if (!first || !second) return NONE;
  const { tags, divert, comment } = tail(n);
  const bodies = tags.map((t) => t.text);
  const from = bodies.filter((b) => tagName(b) === 'from');
  const t1 = bodies.filter((b) => KEEP_ON_FIRST.has(tagName(b)));
  const t2 = [...from, ...bodies.filter((b) => !KEEP_ON_FIRST.has(tagName(b)))];
  const indent = ctx.indent(n);
  const st = ctx.tagStyle;
  const line1 = indent + escapeText(first) + t1.map((b) => tagText(st, b)).join('');
  const line2 =
    indent +
    escapeText(second) +
    (divert ? ' ' + ctx.text(divert) : '') +
    t2.map((b) => tagText(st, b)).join('') +
    (comment ? ' ' + comment.text : '');
  const end = ctx.contentEnd(n);
  const text = line1 + ctx.eol + line2;
  return {
    patches: [{ file: 'ink', start: n.span.start, end, text }],
    select: n.span.start + line1.length + ctx.eol.length + indent.length,
  };
}

/** Merges a message with the message on the next line (text joined with a space). */
export function mergeMessage(ctx: EditContext, cstId: NodeId): OpResult {
  const a = ctx.node(cstId);
  if (a?.kind !== 'ContentLine') return NONE;
  const { items, index } = ctx.siblings(a);
  const b = items[index + 1];
  if (b?.kind !== 'ContentLine' || b.span.start !== a.span.end) return NONE;
  const pa = plainLineText(a);
  const pb = plainLineText(b);
  if (pa === undefined || pb === undefined || !pa || !pb) return NONE;
  const ta = tail(a);
  const tb = tail(b);
  const names = new Set(ta.tags.map((t) => tagName(t.text)));
  const bodies = [
    ...ta.tags.map((t) => t.text),
    ...tb.tags
      .map((t) => t.text)
      .filter(
        (x) => !(tagSpec(tagName(x)) && names.has(tagName(x)) && KEEP_ON_FIRST.has(tagName(x))),
      ),
  ];
  const divert = tb.divert ?? ta.divert;
  const comment = ta.comment ?? tb.comment;
  const line =
    ctx.indent(a) +
    escapeText(`${pa} ${pb}`) +
    (divert ? ' ' + ctx.text(divert) : '') +
    bodies.map((x) => tagText(ctx.tagStyle, x)).join('') +
    (comment ? ' ' + comment.text : '');
  return {
    patches: [{ file: 'ink', start: a.span.start, end: ctx.contentEnd(b), text: line }],
    select: a.span.start,
  };
}

// ─── Queries for the UI ───────────────────────────────────────────────────────

/** Whether a new line can be inserted at `anchor`. */
/** Whether `item` can be added at `anchor` (dry run). */
export const canAddItem = (ctx: EditContext, anchor: ItemAnchor, item: NewItem): boolean =>
  addItem(ctx, anchor, item).patches.length > 0;

export const canInsertAt = (ctx: EditContext, anchor: ItemAnchor): boolean =>
  insertionPoint(ctx, anchor) !== undefined;

/**
 * The text the writer edits for a message: plain (unescaped) text, or the Ink
 * as written when the line has `{…}`, glue or other constructs (`ink: true`).
 */
export function messageEditText(
  ctx: EditContext,
  cstId: NodeId,
): { text: string; ink: boolean } | undefined {
  const n = ctx.node(cstId);
  if (!n || (n.kind !== 'ContentLine' && n.kind !== 'Gather')) return undefined;
  const plain = plainLineText(n);
  if (plain !== undefined) return { text: plain, ink: false };
  const { inline } = tail(n);
  return { text: ctx.src.slice(inline[0]!.span.start, inline.at(-1)!.span.end), ink: true };
}

/** The item before or after `cstId` in the same container. */
export function neighbourItem(
  ctx: EditContext,
  cstId: NodeId,
  dir: -1 | 1,
): { cstId: NodeId; kind: string } | undefined {
  const n = ctx.node(cstId);
  if (!n) return undefined;
  const { items, index } = ctx.siblings(n);
  const other = items[index + dir];
  return other ? { cstId: other.id, kind: other.kind } : undefined;
}
