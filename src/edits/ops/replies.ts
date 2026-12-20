/**
 * Reply (choice) ops and divert targets (CLAUDE.md §6.6 "Choices", "Flow"):
 * label, once/sticky, condition, target, add. Ops that can't apply safely
 * return no patches.
 */
import type { ChoiceHeadNode, ChoiceNode, CstNode, InlineDivertNode, NodeId } from '../../syntax';
import { escapeText } from '../format';
import type { TextPatch } from '../patch';
import { EditContext, isItemNode } from './context';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

/** Where a reply's own divert is written. */
type ChoiceDivert =
  | { where: 'head'; node: InlineDivertNode }
  /** The last line of the body: a divert line, or a line ending in a divert. */
  | { where: 'body'; line: CstNode; node: InlineDivertNode | CstNode };

function choiceOf(ctx: EditContext, id: NodeId): ChoiceNode | undefined {
  const n = ctx.node(id);
  return n?.kind === 'Choice' ? n : undefined;
}

/** The divert that decides where a reply goes, if it has one of its own. */
export function choiceDivert(ctx: EditContext, c: ChoiceNode): ChoiceDivert | undefined {
  if (c.head.divert) return { where: 'head', node: c.head.divert };
  const last = ctx.items(c).at(-1);
  if (last?.kind === 'DivertLine') return { where: 'body', line: last, node: last };
  if (last?.kind === 'ContentLine' && last.divert) {
    return { where: 'body', line: last, node: last.divert };
  }
  return undefined;
}

/** The span of a divert's target name. */
function targetSpan(n: InlineDivertNode | CstNode): { start: number; end: number } | undefined {
  if (n.kind === 'InlineDivert' || n.kind === 'DivertLine') return n.targetSpan;
  return undefined;
}

/** Removes ` -> target` from a line, with the whitespace in front of it. */
function removeInlineDivert(ctx: EditContext, d: InlineDivertNode): TextPatch {
  let start = d.span.start;
  while (start > 0 && (ctx.src[start - 1] === ' ' || ctx.src[start - 1] === '\t')) start--;
  return { file: 'ink', start, end: d.span.end, text: '' };
}

/** End of the visible part of a choice line: markers, label name, conditions and text. */
function headTextEnd(h: ChoiceHeadNode): number {
  const parts: CstNode[] = [h.markers, ...h.conditions];
  const label = h.children.find((c) => c.kind === 'Tok' && c.role === 'label');
  if (label) parts.push(label);
  if (h.text) parts.push(h.text);
  return Math.max(...parts.map((p) => p.span.end));
}

// ─── Label, marker, condition ────────────────────────────────────────────────

/**
 * Sets a reply's label. A bracketed label `[…]` keeps its brackets; a plain
 * label (echoed by Ink as a message) stays plain. `ink: true` writes the text
 * as Ink, for labels with `{…}` or mixed `a [b] c` text (shown as written).
 */
export function setReplyLabel(ctx: EditContext, id: NodeId, text: string, ink = false): OpResult {
  const c = choiceOf(ctx, id);
  if (!c) return NONE;
  const h = c.head;
  const one = text.replace(/\r\n|\r|\n/g, ' ').trim();
  const t = h.text;
  if (ink) {
    if (!t) return NONE;
    if (ctx.text(t) === one) return NONE;
    return { patches: [{ file: 'ink', start: t.span.start, end: t.span.end, text: one }] };
  }
  const label = escapeText(one, { label: true });
  if (t?.labelStyle === 'bracketed' && t.bracketSpan) {
    const { start, end } = t.bracketSpan;
    if (ctx.src.slice(start, end) === label) return NONE;
    return { patches: [{ file: 'ink', start, end, text: label }] };
  }
  if (t?.labelStyle === 'plain') {
    if (ctx.text(t) === label) return NONE;
    return { patches: [{ file: 'ink', start: t.span.start, end: t.span.end, text: label }] };
  }
  if (t) return NONE; // mixed labels are edited as Ink
  // No text yet (`* -> x`): add a bracketed label.
  const at = headTextEnd(h);
  return { patches: [{ file: 'ink', start: at, end: at, text: ` [${label}]` }] };
}

/** "Disappears after use" (`*`) ↔ "Always available" (`+`). */
export function toggleSticky(ctx: EditContext, id: NodeId): OpResult {
  const c = choiceOf(ctx, id);
  if (!c) return NONE;
  const m = c.head.markers;
  const text = ctx.text(m).replace(c.sticky ? /\+/g : /\*/g, c.sticky ? '*' : '+');
  return { patches: [{ file: 'ink', start: m.span.start, end: m.span.end, text }] };
}

/**
 * Sets a reply's condition to one `{expr}` (written as Ink, verbatim), in
 * place of any it had. An empty `expr` removes the conditions.
 */
export function setReplyCondition(ctx: EditContext, id: NodeId, expr: string): OpResult {
  const c = choiceOf(ctx, id);
  if (!c) return NONE;
  const h = c.head;
  const value = expr.replace(/\r\n|\r|\n/g, ' ').trim();
  const first = h.conditions[0];
  const last = h.conditions.at(-1);
  if (first && last) {
    if (value === '') {
      let end = last.span.end;
      while (ctx.src[end] === ' ' || ctx.src[end] === '\t') end++;
      return { patches: [{ file: 'ink', start: first.span.start, end, text: '' }] };
    }
    const text = `{${value}}`;
    if (ctx.src.slice(first.span.start, last.span.end) === text) return NONE;
    return { patches: [{ file: 'ink', start: first.span.start, end: last.span.end, text }] };
  }
  if (value === '') return NONE;
  // After the markers (and a `(label)`): `* [x]` → `* {cond} [x]`.
  const label = h.children.find((x) => x.kind === 'Tok' && x.role === 'label');
  const at = (label ?? h.markers).span.end;
  const next = ctx.src[at];
  const gap = next === undefined || /[ \t\r\n]/.test(next) ? '' : ' ';
  return { patches: [{ file: 'ink', start: at, end: at, text: ` {${value}}${gap}` }] };
}

// ─── Targets ─────────────────────────────────────────────────────────────────

const isTarget = (t: string) => /^(?:[A-Za-z_]\w*)(?:\.[A-Za-z_]\w*)*$/.test(t);

/**
 * Points a reply, a divert line, or a line ending in a divert at `target`
 * (a scene name, `END` or `DONE`). A reply without a divert gets one: inline
 * when it has no body, otherwise as the last line of its body.
 */
export function setTarget(ctx: EditContext, id: NodeId, target: string): OpResult {
  if (!isTarget(target)) return NONE;
  const n = ctx.node(id);
  if (!n) return NONE;
  const replace = (span: { start: number; end: number } | undefined): OpResult => {
    if (!span) return NONE;
    if (ctx.src.slice(span.start, span.end) === target) return NONE;
    return {
      patches: [{ file: 'ink', start: span.start, end: span.end, text: target }],
      select: n.span.start,
    };
  };
  if (n.kind === 'Choice') {
    if (n.head.rawDivert) return NONE;
    const d = choiceDivert(ctx, n);
    if (d) return replace(targetSpan(d.node));
    const body = ctx.items(n);
    const last = body.at(-1);
    if (!last) {
      const at = headTextEnd(n.head);
      return {
        patches: [{ file: 'ink', start: at, end: at, text: ` -> ${target}` }],
        select: n.span.start,
      };
    }
    // A line after nested replies would join the last of them.
    if (last.kind === 'Choice') return NONE;
    const { patch } = ctx.insertLines(ctx.ownEnd(last), [ctx.indent(last) + `-> ${target}`]);
    return { patches: [patch], select: n.span.start };
  }
  if (n.kind === 'DivertLine') return replace(n.targetSpan);
  const inline = lineDivert(n);
  if (inline) return replace(inline.targetSpan);
  if (n.kind === 'ContentLine' && n.inline.length > 0 && !n.rawDivert) {
    // A message without a divert: add one after its text.
    const at = n.inline.at(-1)!.span.end;
    return {
      patches: [{ file: 'ink', start: at, end: at, text: ` -> ${target}` }],
      select: n.span.start,
    };
  }
  return NONE;
}

/** The single divert written on a line: trailing, or alone in a `{cond: -> x}`. */
function lineDivert(n: CstNode): InlineDivertNode | undefined {
  if (
    n.kind === 'ContentLine' ||
    n.kind === 'Gather' ||
    n.kind === 'CondOpen' ||
    n.kind === 'CondBranchHead'
  ) {
    if (n.divert) return n.divert;
    if (n.kind === 'ContentLine') {
      const cond = condDivertOf(n);
      const ds = cond?.branches.flatMap((b) => (b.divert ? [b.divert] : [])) ?? [];
      if (ds.length === 1) return ds[0];
    }
  }
  return undefined;
}

/** For a `{cond: -> a}` / `{cond: -> a | -> b}` line, its inline conditional. */
function condDivertOf(n: CstNode) {
  if (n.kind !== 'ContentLine' || n.inline.length !== 1 || n.divert || n.tags.length) {
    return undefined;
  }
  const only = n.inline[0]!;
  if (only.kind !== 'InlineCond') return undefined;
  if (!only.branches.every((b) => b.inline.length === 0)) return undefined;
  if (!only.branches.some((b) => b.divert)) return undefined;
  return only;
}

/**
 * Removes where a reply or line goes: a reply's own divert (inline, or the
 * divert line ending its body), a divert line, a `{cond: -> x}` line, or the
 * divert at the end of a message. The reply or message itself stays.
 */
export function clearTarget(ctx: EditContext, id: NodeId): OpResult {
  const n = ctx.node(id);
  if (!n) return NONE;
  if (n.kind === 'Choice') {
    const d = choiceDivert(ctx, n);
    if (!d) return NONE;
    if (d.where === 'head')
      return { patches: [removeInlineDivert(ctx, d.node)], select: n.span.start };
    if (d.line.kind === 'DivertLine')
      return { patches: [ctx.deleteLines(d.line)], select: n.span.start };
    return { patches: [removeInlineDivert(ctx, d.node as InlineDivertNode)], select: n.span.start };
  }
  if (n.kind === 'DivertLine' || condDivertOf(n)) return removeLine(ctx, n);
  const d = lineDivert(n);
  if (!d) return NONE;
  return { patches: [removeInlineDivert(ctx, d)], select: n.span.start };
}

/**
 * Deletes a whole line that only diverts. Ink rejects a condition branch left
 * empty, so a line that is a branch's only content is kept (the writer can
 * remove the branch instead).
 */
function removeLine(ctx: EditContext, n: CstNode): OpResult {
  const parent = ctx.parent(n.id);
  if (parent?.kind === 'CondBranch' && ctx.items(parent).length === 1) {
    const block = ctx.parent(parent.id);
    const headed = parent.children.some((c) => c.kind === 'CondBranchHead');
    const others = block?.kind === 'CondBlock' ? block.branches.length > 1 : false;
    if (headed || !others) return NONE;
  }
  const { items, index } = ctx.siblings(n);
  const prev = items[index - 1];
  return { patches: [ctx.deleteLines(n)], ...(prev ? { select: prev.span.start } : {}) };
}

// ─── Adding replies ──────────────────────────────────────────────────────────

/** Where a new reply goes: next to a reply or item, or at the end of a container. */
export type ReplyAnchor =
  { cstId: NodeId; where: 'before' | 'after' } | { container: NodeId; where: 'end' };

export interface NewReply {
  label: string;
  target?: string;
}

/** Whether nothing follows `at` in its container but replies or a rejoin point. */
const okNext = (n: CstNode | undefined) => !n || n.kind === 'Choice' || n.kind === 'Gather';

/** Weave depth for a reply placed among `items` before index `i` in `container`. */
function depthAt(
  container: CstNode,
  items: CstNode[],
  i: number,
): { depth: number; sibling?: ChoiceNode } {
  const near = [items[i - 1], items[i]].find((x): x is ChoiceNode => x?.kind === 'Choice');
  if (near) return { depth: near.depth, sibling: near };
  for (let j = i - 1; j >= 0; j--) {
    const g = items[j]!;
    if (g.kind === 'Gather') return { depth: g.depth };
  }
  return { depth: container.kind === 'Choice' ? container.depth + 1 : 1 };
}

export function replyInsertionPoint(
  ctx: EditContext,
  anchor: ReplyAnchor,
): { at: number; indent: string; markers: string; takeover?: boolean } | undefined {
  let container: CstNode | undefined;
  let index: number; // the new reply goes before items[index]
  if ('cstId' in anchor) {
    const n = ctx.node(anchor.cstId);
    if (!n || !isItemNode(n)) return undefined;
    container = ctx.parent(n.id);
    if (!container) return undefined;
    const items = ctx.items(container);
    const i = items.indexOf(n);
    index = anchor.where === 'before' ? i : i + 1;
  } else {
    container = ctx.node(anchor.container);
    if (!container || !['Knot', 'Stitch', 'Choice', 'CondBranch'].includes(container.kind)) {
      return undefined;
    }
    index = ctx.items(container).length;
  }
  const items = ctx.items(container);
  const prev = items[index - 1];
  const next = items[index];
  // Replies go where nothing would become their body: before other replies, a
  // rejoin point, or the end; and not after a line that leaves the scene.
  if (prev && prev.kind !== 'Choice' && leaves(prev)) return undefined;
  const { depth, sibling } = depthAt(container, items, index);
  const markers = sibling ? ctx.text(sibling.head.markers).trimEnd() : '*'.repeat(depth);
  if (!okNext(next)) {
    // Before the container's final `-> x` line, the reply takes that divert
    // over (`* [label] -> x`): in Ink the line would be the reply's body anyway.
    if (next?.kind !== 'DivertLine' || index !== items.length - 1) return undefined;
    const at = next.span.start + ctx.indent(next).length;
    if (!ctx.src.startsWith('->', at)) return undefined;
    return { at, indent: '', markers, takeover: true };
  }
  let at: number;
  let indent: string;
  if (next) {
    at = next.span.start;
    indent = ctx.indent(next);
  } else if (prev) {
    at = prev.kind === 'Choice' ? prev.span.end : ctx.ownEnd(prev);
    indent = ctx.indent(prev);
  } else {
    const head =
      container.kind === 'Knot' || container.kind === 'Stitch'
        ? container.header
        : container.kind === 'Choice'
          ? container.head
          : container.children.find((x) => x.kind === 'CondBranchHead');
    at = head ? head.span.end : container.span.start;
    const block = container.kind === 'CondBranch' ? ctx.parent(container.id) : undefined;
    indent =
      container.kind === 'Choice'
        ? ctx.indent(container) + ctx.indentUnit
        : block
          ? ctx.indent(block) + ctx.indentUnit
          : '';
  }
  return { at, indent, markers };
}

function leaves(n: CstNode): boolean {
  if (n.kind === 'DivertLine') return true;
  return (n.kind === 'ContentLine' || n.kind === 'Gather') && n.divert !== undefined;
}

export function addReply(ctx: EditContext, anchor: ReplyAnchor, reply: NewReply): OpResult {
  const point = replyInsertionPoint(ctx, anchor);
  if (!point) return NONE;
  const label = escapeText(reply.label.trim(), { label: true });
  if (reply.target !== undefined && !isTarget(reply.target)) return NONE;
  if (point.takeover) {
    if (reply.target !== undefined) return NONE;
    const text = `${point.markers} [${label}] `;
    return { patches: [{ file: 'ink', start: point.at, end: point.at, text }], select: point.at };
  }
  const line =
    point.indent +
    `${point.markers} [${label}]` +
    (reply.target !== undefined ? ` -> ${reply.target}` : '');
  const { patch, first } = ctx.insertLines(point.at, [line]);
  return { patches: [patch], select: first + point.indent.length };
}

/**
 * Where a rejoin point (gather) goes after reply `cstId`: only after the last
 * reply of its block, so every reply above can continue there. At scene level
 * it is followed by `-> END` (like a new scene), so the scene still ends.
 */
export function rejoinPoint(
  ctx: EditContext,
  cstId: NodeId,
): { at: number; lines: string[]; indent: string } | undefined {
  const n = ctx.node(cstId);
  if (!n || n.kind !== 'Choice') return undefined;
  const container = ctx.parent(n.id);
  if (!container) return undefined;
  const items = ctx.items(container);
  if (items[items.indexOf(n) + 1] !== undefined) return undefined;
  const indent = ctx.indent(n);
  const markers = ctx.text(n.head.markers).trimEnd().replace(/[*+]/g, '-');
  const lines = [indent + markers];
  if (container.kind === 'Knot' || container.kind === 'Stitch') lines.push(indent + '-> END');
  return { at: ctx.ownEnd(n), lines, indent };
}

export function addRejoin(ctx: EditContext, cstId: NodeId): OpResult {
  const point = rejoinPoint(ctx, cstId);
  if (!point) return NONE;
  const { patch, first } = ctx.insertLines(point.at, point.lines);
  return { patches: [patch], select: first + point.indent.length };
}
