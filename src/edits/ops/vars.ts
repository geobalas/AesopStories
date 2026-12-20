/**
 * Story fact (VAR) ops (CLAUDE.md §6.6 "Variables"): add, rename (with every
 * reference in expressions), change the default, delete (refused while used),
 * and edit a `~ fact = value` line. References are found in expressions only:
 * strings, message text, comments and raw Ink are never touched.
 */
import { buildSymbolTable } from '../../semantics';
import type { CstNode, NodeId, VarDeclNode } from '../../syntax';
import type { EditContext } from './context';
import type { OpResult } from './messages';
import { factChangeOf, type FactChangeMode } from '../../semantics';
import type { TextPatch } from '../patch';
import { isInkName } from './scenes';

const NONE: OpResult = { patches: [] };
type Span = { start: number; end: number };

/** An Ink literal the forms write: true/false, a number, or a "string". */
export const isLiteral = (v: string) =>
  /^(?:true|false|-?\d+(?:\.\d+)?|"(?:[^"\\\r\n]|\\.)*")$/.test(v.trim());

/** The expression spans of a node (conditions, logic, interpolations, VAR values). */
function exprSpans(n: CstNode): Span[] {
  switch (n.kind) {
    case 'ChoiceCond':
      return [n.exprSpan];
    case 'CondOpen':
      return n.headerCondSpan ? [n.headerCondSpan] : [];
    case 'CondBranchHead':
      return n.isElse ? [] : [n.conditionSpan];
    case 'InlineCond':
      return [n.conditionSpan];
    case 'Interp':
      return [n.nameSpan];
    case 'LogicLine':
      return [n.codeSpan];
    case 'VarDecl':
    case 'ConstDecl':
      return [n.valueSpan];
    default:
      return [];
  }
}

const IDENT = /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g;

/** Spans of `name` used as a plain identifier in an expression (not in strings, not a call). */
function identSpans(src: string, span: Span, name: string): Span[] {
  const text = src.slice(span.start, span.end);
  const blanked = text.replace(/"(?:[^"\\]|\\.)*"?/g, (m) => ' '.repeat(m.length));
  const out: Span[] = [];
  IDENT.lastIndex = 0;
  for (let m = IDENT.exec(blanked); m; m = IDENT.exec(blanked)) {
    const prev = blanked[m.index - 1];
    if (prev !== undefined && /[\w.]/.test(prev)) continue;
    if (m[0] !== name) continue;
    if (
      blanked
        .slice(m.index + name.length)
        .trimStart()
        .startsWith('(')
    )
      continue;
    out.push({ start: span.start + m.index, end: span.start + m.index + name.length });
  }
  return out;
}

export interface VarRef {
  span: Span;
  /** The node the reference is in (for "used in" lists). */
  node: CstNode;
}

/** Every use of story fact `name` (its declaration's name excluded). */
export function varRefs(ctx: EditContext, name: string): VarRef[] {
  const refs: VarRef[] = [];
  const walk = (n: CstNode) => {
    if (n.kind === 'LayoutBlock' || n.kind === 'Trivia' || n.kind === 'Raw') return;
    for (const s of exprSpans(n)) {
      for (const span of identSpans(ctx.src, s, name)) refs.push({ span, node: n });
    }
    for (const c of n.children) walk(c);
  };
  walk(ctx.doc);
  return refs;
}

function varDecl(ctx: EditContext, name: string): VarDeclNode | undefined {
  return ctx.doc.children.find((n): n is VarDeclNode => n.kind === 'VarDecl' && n.name === name);
}

/** Names a new story fact can't use: scenes, story facts and constants. */
function taken(ctx: EditContext): Set<string> {
  const t = buildSymbolTable(ctx.doc);
  return new Set([...t.knots.keys(), ...t.vars.keys()]);
}

/** `VAR name = value` after the last VAR, else before the first line of story. */
export function addVar(ctx: EditContext, name: string, value: string): OpResult {
  if (!isInkName(name) || !isLiteral(value) || taken(ctx).has(name)) return NONE;
  const line = `VAR ${name} = ${value.trim()}`;
  const vars = ctx.doc.children.filter((n) => n.kind === 'VarDecl');
  const last = vars.at(-1);
  if (last) {
    const { patch, first } = ctx.insertLines(last.span.end, [line]);
    return { patches: [patch], select: first };
  }
  // Story notes stay first in the file; the fact goes below them.
  const firstStory = ctx.doc.children.find((n) => n.kind !== 'Trivia' && n.kind !== 'NotesBlock');
  const at = firstStory ? firstStory.span.start : ctx.src.length;
  const lines = firstStory ? [line, ''] : ctx.doc.notes ? ['', line] : [line];
  const { patch, first } = ctx.insertLines(at, lines);
  return {
    patches: [patch],
    select: firstStory || !ctx.doc.notes ? first : first + ctx.eol.length,
  };
}

export function renameVar(ctx: EditContext, from: string, to: string): OpResult {
  const decl = varDecl(ctx, from);
  if (!decl || from === to || !isInkName(to) || taken(ctx).has(to)) return NONE;
  const spans = [decl.nameSpan, ...varRefs(ctx, from).map((r) => r.span)];
  return {
    patches: spans.map((s) => ({ file: 'ink' as const, start: s.start, end: s.end, text: to })),
    select: decl.span.start,
  };
}

export function setVarDefault(ctx: EditContext, name: string, value: string): OpResult {
  const decl = varDecl(ctx, name);
  if (!decl || !isLiteral(value)) return NONE;
  return { patches: [{ file: 'ink', ...decl.valueSpan, text: value.trim() }] };
}

/** Refused while the story fact is read or changed anywhere. */
export function deleteVar(ctx: EditContext, name: string): OpResult {
  const decl = varDecl(ctx, name);
  if (!decl || varRefs(ctx, name).length > 0) return NONE;
  return { patches: [ctx.deleteLines(decl)] };
}

/** Changes a `~ fact = value` line: which fact, and/or the value (Ink). */
const MODE_OP: Record<FactChangeMode, string> = { set: '=', add: '+=', subtract: '-=' };

export function setFactChange(
  ctx: EditContext,
  cstId: NodeId,
  change: { name?: string; value?: string; mode?: FactChangeMode },
): OpResult {
  const n = ctx.node(cstId);
  const a = n?.kind === 'LogicLine' ? n.assign : undefined;
  if (!a) return NONE;
  const patches: TextPatch[] = [];
  if (change.name !== undefined && change.name !== a.name) {
    if (!isInkName(change.name)) return NONE;
    patches.push({ file: 'ink', ...a.nameSpan, text: change.name });
  }
  const now = factChangeOf(a.op, a.expr);
  const mode = change.mode ?? now.mode;
  let value = now.value;
  if (change.value !== undefined) {
    value = change.value.replace(/\r\n|\r|\n/g, ' ').trim();
    if (!value) return NONE;
  }
  if (mode === now.mode && value === now.value) return { patches };
  if (a.exprSpan && a.op === MODE_OP[mode]) {
    // Same kind of change: only the value.
    patches.push({ file: 'ink', ...a.exprSpan, text: value });
  } else {
    // A different operator (or `++`/`--`): rewrite from the operator to the end.
    const end = a.exprSpan?.end ?? a.opSpan.end;
    const before = ctx.src.slice(a.nameSpan.end, a.opSpan.start);
    patches.push({
      file: 'ink',
      start: a.nameSpan.end,
      end,
      text: `${before || ' '}${MODE_OP[mode]} ${value}`,
    });
  }
  return { patches };
}
