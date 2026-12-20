/**
 * Condition-block ops (docs/INK_FORMAT.md §6 templates): wrap items, add /
 * remove / move branches, edit a branch condition, convert to "1st visit /
 * later", unwrap. Each op is one set of non-overlapping patches; when an op
 * needs the multi-branch form (`{` / `- c:` …), the `{cond:` line is rewritten
 * in the same op.
 *
 * inkjs rejects an empty `- else:` branch and a block with nothing in it, so a
 * new "otherwise" (or "later") branch starts as a copy of the first branch.
 */
import type { CondBlockNode, CondBranchNode, CstNode, KnotNode, NodeId } from '../../syntax';
import type { TextPatch } from '../patch';
import type { EditContext } from './context';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

const oneLine = (s: string) => s.replace(/\r\n|\r|\n/g, ' ').trim();
/** A condition the forms can write: one line, no braces, not empty. */
const okCondition = (c: string) => c !== '' && !/[{}]/.test(c) && c !== 'else';

function blockOf(ctx: EditContext, id: NodeId): CondBlockNode | undefined {
  const n = ctx.node(id);
  return n?.kind === 'CondBlock' ? n : undefined;
}

/** The block and index of a branch (by the branch's node id). */
function branchOf(
  ctx: EditContext,
  id: NodeId,
): { block: CondBlockNode; branch: CondBranchNode; index: number } | undefined {
  const branch = ctx.node(id);
  if (branch?.kind !== 'CondBranch') return undefined;
  const block = ctx.parent(branch.id);
  if (block?.kind !== 'CondBlock') return undefined;
  return { block, branch, index: block.branches.indexOf(branch) };
}

/** Whether a `{…` or `- …:` line carries content after its colon (kept as is; ops refuse). */
const hasTail = (n: {
  inline: unknown[];
  divert?: unknown;
  rawDivert?: unknown;
  tags: unknown[];
}) =>
  n.inline.length > 0 || n.divert !== undefined || n.rawDivert !== undefined || n.tags.length > 0;

function blockIndent(ctx: EditContext, block: CondBlockNode): string {
  return ctx.indent(block);
}

/** The text of a branch's body lines (without its `- …:` line). */
function bodyText(ctx: EditContext, branch: CondBranchNode): string {
  const start = branch.head ? branch.head.span.end : branch.span.start;
  return ctx.src.slice(start, ctx.ownEnd(branch) > start ? ctx.ownEnd(branch) : start);
}

/** Whether a branch has any item (not just blank or comment lines). */
const hasItems = (ctx: EditContext, branch: CondBranchNode) => ctx.items(branch).length > 0;

/**
 * Replacement for the `{cond:` line of a header-form block that turns it into
 * the multi-branch form: `{` then `- cond:` (the implicit branch's head).
 */
function multiOpen(ctx: EditContext, block: CondBlockNode): TextPatch | undefined {
  const { open } = block;
  if (block.headerCond === undefined || hasTail(open)) return undefined;
  const I = blockIndent(ctx, block);
  const comment = open.comment ? ` ${ctx.text(open.comment)}` : '';
  return {
    file: 'ink',
    start: open.span.start,
    end: ctx.contentEnd(open),
    text: `${I}{${comment}${ctx.eol}${I}- ${block.headerCond.trim()}:`,
  };
}

/** Where new branch lines go: before the `- else:` branch, else before `}`. */
function beforeElseOrClose(block: CondBlockNode): number {
  const last = block.branches.at(-1);
  if (last && last.isElse && !last.implicit) return last.span.start;
  return block.close.span.start;
}

/** `I- else:` then a copy of the first branch's body, inserted before `}`. */
function elseCopy(ctx: EditContext, block: CondBlockNode): TextPatch | undefined {
  const first = block.branches[0];
  if (!first || !hasItems(ctx, first)) return undefined;
  const I = blockIndent(ctx, block);
  const body = bodyText(ctx, first);
  return {
    file: 'ink',
    start: block.close.span.start,
    end: block.close.span.start,
    text: `${I}- else:${ctx.eol}${body}`,
  };
}

// ── wrap ────────────────────────────────────────────────────────────────────

/** Puts items `from`…`to` (siblings, in order) inside `{condition:` … `}`. */
export function wrapInCondition(
  ctx: EditContext,
  from: NodeId,
  to: NodeId,
  condition: string,
): OpResult {
  const cond = oneLine(condition);
  const a = ctx.node(from);
  const b = ctx.node(to);
  if (!a || !b || !okCondition(cond)) return NONE;
  const { items, index: i } = ctx.siblings(a);
  const j = items.indexOf(b);
  if (i < 0 || j < i || ctx.parent(a.id) !== ctx.parent(b.id)) return NONE;
  const range = items.slice(i, j + 1);
  // A rejoin point would change the replies around it; it can't move inside.
  if (range.some((n) => n.kind === 'Gather')) return NONE;
  const start = a.span.start;
  const end = ctx.ownEnd(b);
  const I = ctx.indent(a);
  const lines = ctx.src.slice(start, end);
  const indented = lines.replace(/^(?=[ \t]*\S)/gm, ctx.indentUnit);
  return {
    patches: [
      {
        file: 'ink',
        start,
        end,
        text: `${I}{${cond}:${ctx.eol}${indented}${I}}${ctx.eol}`,
      },
    ],
    select: start + I.length,
  };
}

// ── branch conditions ───────────────────────────────────────────────────────

/** Sets a branch's condition (`else` becomes a condition too). */
export function setBranchCondition(
  ctx: EditContext,
  branchId: NodeId,
  condition: string,
): OpResult {
  const cond = oneLine(condition);
  const at = branchOf(ctx, branchId);
  if (!at || !okCondition(cond)) return NONE;
  const { block, branch } = at;
  if (branch.implicit) {
    const span = block.open.headerCondSpan;
    if (!span) return NONE;
    return { patches: [{ file: 'ink', start: span.start, end: span.end, text: cond }] };
  }
  const head = branch.head;
  if (!head) return NONE;
  // In the `{cond:` form only `- else:` may follow; a second condition needs `{` / `- c:`.
  if (branch.isElse && block.headerCond !== undefined) {
    const open = multiOpen(ctx, block);
    if (!open) return NONE;
    return {
      patches: [open, { file: 'ink', ...head.conditionSpan, text: cond }],
    };
  }
  return { patches: [{ file: 'ink', ...head.conditionSpan, text: cond }] };
}

/** Sets the condition of a one-line conditional divert `{cond: -> x}`. */
export function setCondDivertCondition(
  ctx: EditContext,
  lineId: NodeId,
  condition: string,
): OpResult {
  const cond = oneLine(condition);
  const n = ctx.node(lineId);
  if (n?.kind !== 'ContentLine' || !okCondition(cond)) return NONE;
  const ic = n.inline.find((x) => x.kind === 'InlineCond');
  if (ic?.kind !== 'InlineCond') return NONE;
  return { patches: [{ file: 'ink', ...ic.conditionSpan, text: cond }] };
}

// ── add / remove / move branches ────────────────────────────────────────────

/** Adds a branch: a condition (empty body) or "otherwise" (a copy of the first branch). */
export function addBranch(
  ctx: EditContext,
  blockId: NodeId,
  branch: { condition: string } | { else: true },
): OpResult {
  const block = blockOf(ctx, blockId);
  if (!block) return NONE;
  const I = blockIndent(ctx, block);
  if ('else' in branch) {
    if (block.branches.some((b) => b.isElse)) return NONE;
    const copy = elseCopy(ctx, block);
    return copy ? { patches: [copy], select: copy.start + I.length } : NONE;
  }
  const cond = oneLine(branch.condition);
  if (!okCondition(cond)) return NONE;
  const at = beforeElseOrClose(block);
  const line: TextPatch = { file: 'ink', start: at, end: at, text: `${I}- ${cond}:${ctx.eol}` };
  if (block.headerCond === undefined) return { patches: [line], select: at + I.length };
  const open = multiOpen(ctx, block);
  if (!open) return NONE;
  return { patches: [open, line] };
}

/**
 * Removes a branch and its lines. Refused for the only branch, and when only
 * an "otherwise" would be left (inkjs rejects that; remove the condition instead).
 */
export function removeBranch(ctx: EditContext, branchId: NodeId): OpResult {
  const at = branchOf(ctx, branchId);
  if (!at) return NONE;
  const { block, branch } = at;
  const rest = block.branches.filter((b) => b !== branch);
  if (rest.length === 0 || rest.every((b) => b.isElse)) return NONE;
  if (!branch.implicit) return { patches: [ctx.deleteRange(branch.span.start, branch.span.end)] };
  // The `{cond:` branch: the block becomes `{` / `- next:` …
  if (block.headerCond === undefined || hasTail(block.open)) return NONE;
  const I = blockIndent(ctx, block);
  const comment = block.open.comment ? ` ${ctx.text(block.open.comment)}` : '';
  return {
    patches: [
      {
        file: 'ink',
        start: block.open.span.start,
        end: branch.span.end,
        text: `${I}{${comment}${ctx.eol}`,
      },
    ],
  };
}

/** Moves a branch up (-1) or down (+1). "Otherwise" stays last. */
export function moveBranch(ctx: EditContext, branchId: NodeId, dir: -1 | 1): OpResult {
  const at = branchOf(ctx, branchId);
  if (!at) return NONE;
  const { block, index } = at;
  const a = block.branches[dir < 0 ? index - 1 : index];
  const b = block.branches[dir < 0 ? index : index + 1];
  if (!a || !b || a.isElse || b.isElse) return NONE;
  const bText = ctx.src.slice(b.span.start, b.span.end);
  if (!a.implicit) {
    const aText = ctx.src.slice(a.span.start, a.span.end);
    return {
      patches: [{ file: 'ink', start: a.span.start, end: b.span.end, text: bText + aText }],
    };
  }
  // Moving the `{cond:` branch: write the multi-branch form.
  if (block.headerCond === undefined || hasTail(block.open)) return NONE;
  const I = blockIndent(ctx, block);
  const comment = block.open.comment ? ` ${ctx.text(block.open.comment)}` : '';
  const aBody = ctx.src.slice(a.span.start, a.span.end);
  const text =
    `${I}{${comment}${ctx.eol}` + bText + `${I}- ${block.headerCond.trim()}:${ctx.eol}` + aBody;
  return { patches: [{ file: 'ink', start: block.open.span.start, end: b.span.end, text }] };
}

// ── visit variants ──────────────────────────────────────────────────────────

function enclosingKnot(ctx: EditContext, n: CstNode): KnotNode | undefined {
  let p: CstNode | undefined = n;
  while (p && p.kind !== 'Knot') p = ctx.parent(p.id);
  return p as KnotNode | undefined;
}

/**
 * "1st visit / later": `{scene == 1:` … `- else:` … `}`. Works on a block with
 * one condition (the later branch starts as a copy) or a condition and
 * "otherwise".
 */
export function convertToVisit(ctx: EditContext, blockId: NodeId): OpResult {
  const block = blockOf(ctx, blockId);
  const knot = block && enclosingKnot(ctx, block);
  if (!block || !knot) return NONE;
  const visit = `${knot.name} == 1`;
  const [first, second, third] = block.branches;
  if (!first || third || first.isElse || (second && !second.isElse)) return NONE;
  const patches: TextPatch[] = [];
  if (first.implicit) {
    const span = block.open.headerCondSpan;
    if (!span) return NONE;
    patches.push({ file: 'ink', start: span.start, end: span.end, text: visit });
  } else {
    // `{` / `- c:` → `{scene == 1:`
    if (hasTail(block.open) || !first.head || hasTail(first.head)) return NONE;
    const I = blockIndent(ctx, block);
    patches.push({
      file: 'ink',
      start: block.open.span.start,
      end: first.head.span.end,
      text: `${I}{${visit}:${ctx.eol}`,
    });
  }
  if (!second) {
    const copy = elseCopy(ctx, block);
    if (!copy) return NONE;
    patches.push(copy);
  }
  return { patches };
}

// ── unwrap ──────────────────────────────────────────────────────────────────

/**
 * Removes the condition and keeps one branch's lines (one indent level out);
 * the other branches are dropped.
 */
export function unwrapCondition(ctx: EditContext, blockId: NodeId, keep: number): OpResult {
  const block = blockOf(ctx, blockId);
  const branch = block?.branches[keep];
  if (!block || !branch) return NONE;
  if (hasTail(block.open) || (branch.head && hasTail(branch.head))) return NONE;
  const unit = ctx.indentUnit;
  const body = bodyText(ctx, branch);
  const dedented = body.replace(new RegExp(`^${unit.replace(/\t/g, '\\t')}`, 'gm'), '');
  return {
    patches: [{ file: 'ink', start: block.span.start, end: ctx.ownEnd(block), text: dedented }],
    ...(dedented ? { select: block.span.start + (/^[ \t]*/.exec(dedented)?.[0].length ?? 0) } : {}),
  };
}
