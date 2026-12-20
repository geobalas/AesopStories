/**
 * Scene (knot) ops (CLAUDE.md §6.6 "Knots"): create, rename, delete,
 * duplicate. Rename and delete find references by walking the CST: diverts
 * and visit counts in expressions, resolved the way Ink resolves them, so
 * message text, strings, comments and same-named labels are never touched.
 */
import { buildSymbolTable, resolveTarget, type Scope, type SymbolTable } from '../../semantics';
import type { CstNode, KnotNode, LayoutEntryNode, NodeId } from '../../syntax';
import { eolLength } from '../format';
import type { TextPatch } from '../patch';
import { EditContext } from './context';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

/** A name Ink accepts for a knot. */
export const isInkName = (s: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !/^\d/.test(s);

/** Slug for a new scene name: lowercase `[a-z0-9_]`, starting with a letter. */
export function slugify(text: string, fallback = 'scene'): string {
  const s = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)
    .replace(/_+$/, '');
  if (!s) return fallback;
  return /^[a-z]/.test(s) ? s : `${fallback}_${s}`;
}

/** `name`, or `name_2`, `name_3`… — the first that isn't taken. */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name}_${i}`)) return `${name}_${i}`;
}

/** Names a new scene can't use: scenes, variables and constants. */
export function takenNames(ctx: EditContext): Set<string> {
  const table = buildSymbolTable(ctx.doc);
  return new Set([...table.knots.keys(), ...table.vars.keys()]);
}

// ─── References ──────────────────────────────────────────────────────────────

export interface KnotRef {
  /** The span of the knot name inside the reference. */
  span: { start: number; end: number };
  kind: 'divert' | 'expr';
  /** The divert node (InlineDivert or DivertLine), for diverts. */
  node?: CstNode;
  /** The scene the reference is in (undefined at the top of the file). */
  inKnot?: string;
}

const IDENT = /[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g;

/** Identifier spans in an expression that name `knot` (strings blanked out). */
function exprRefSpans(
  src: string,
  span: { start: number; end: number },
  knot: string,
  table: SymbolTable,
  scope: Scope,
): Array<{ start: number; end: number }> {
  const text = src.slice(span.start, span.end);
  const blanked = text.replace(/"(?:[^"\\]|\\.)*"?/g, (m) => ' '.repeat(m.length));
  const out: Array<{ start: number; end: number }> = [];
  IDENT.lastIndex = 0;
  for (let m = IDENT.exec(blanked); m; m = IDENT.exec(blanked)) {
    const prev = blanked[m.index - 1];
    if (prev !== undefined && /[\w.]/.test(prev)) continue;
    const name = m[0];
    if (name.split('.')[0] !== knot) continue;
    if (
      blanked
        .slice(m.index + name.length)
        .trimStart()
        .startsWith('(')
    )
      continue; // a function
    if (table.vars.has(knot)) continue; // a variable shadows nothing here: leave it
    const t = resolveTarget(table, name, scope);
    if (t.kind === 'unknown' || t.knot !== knot) continue;
    if (!name.includes('.') && t.kind !== 'knot') continue; // a local label or stitch
    out.push({ start: span.start + m.index, end: span.start + m.index + knot.length });
  }
  return out;
}

/** Every reference to `knot` in the story (its own header excluded). */
export function knotRefs(ctx: EditContext, knot: string): KnotRef[] {
  const table = buildSymbolTable(ctx.doc);
  if (!table.knots.has(knot)) return [];
  const refs: KnotRef[] = [];
  const divert = (
    node: CstNode & { target: string; targetSpan: { start: number } },
    scope: Scope,
  ) => {
    const raw = node.target;
    if (raw.split('.')[0] !== knot) return;
    const t = resolveTarget(table, raw, scope);
    if (t.knot !== knot) return;
    if (!raw.includes('.') && t.kind !== 'knot') return;
    const start = node.targetSpan.start;
    refs.push({
      span: { start, end: start + knot.length },
      kind: 'divert',
      node,
      inKnot: scope.knot,
    });
  };
  const expr = (span: { start: number; end: number } | undefined, scope: Scope) => {
    if (!span) return;
    for (const s of exprRefSpans(ctx.src, span, knot, table, scope)) {
      refs.push({ span: s, kind: 'expr', inKnot: scope.knot });
    }
  };
  const walk = (n: CstNode, scope: Scope) => {
    switch (n.kind) {
      case 'Knot':
        scope = { knot: n.name };
        break;
      case 'Stitch':
        scope = { ...scope, stitch: n.name };
        break;
      case 'InlineDivert':
      case 'DivertLine':
        divert(n, scope);
        break;
      case 'ChoiceCond':
        expr(n.exprSpan, scope);
        break;
      case 'CondOpen':
        if (n.headerCond !== undefined) expr(n.headerCondSpan, scope);
        break;
      case 'CondBranchHead':
        if (!n.isElse) expr(n.conditionSpan, scope);
        break;
      case 'InlineCond':
        expr(n.conditionSpan, scope);
        break;
      case 'Interp':
        expr(n.nameSpan, scope);
        break;
      case 'LogicLine':
        expr(n.codeSpan, scope);
        break;
      case 'VarDecl':
      case 'ConstDecl':
        expr(n.valueSpan, scope);
        break;
      case 'LayoutBlock':
      case 'Trivia':
      case 'Raw':
        return;
      default:
        break;
    }
    for (const c of n.children) walk(c, scope);
  };
  walk(ctx.doc, {});
  return refs;
}

/** Layout lines naming `knot`: `@pos <knot> …` and `@root <contact> <knot>`. */
function layoutRefs(
  ctx: EditContext,
  knot: string,
): Array<{ entry: LayoutEntryNode; argIndex: number }> {
  const out: Array<{ entry: LayoutEntryNode; argIndex: number }> = [];
  for (const e of ctx.doc.layout?.entries ?? []) {
    if (e.directive === 'pos' && e.args[0] === knot) out.push({ entry: e, argIndex: 0 });
    if (e.directive === 'root' && e.args[1] === knot) out.push({ entry: e, argIndex: 1 });
  }
  return out;
}

/** The span of argument `i` of a layout line (`// @pos a 1 2`). */
function layoutArgSpan(ctx: EditContext, e: LayoutEntryNode, i: number) {
  const text = ctx.text(e);
  const re = /\S+/g;
  const words: Array<{ start: number; end: number }> = [];
  for (let m = re.exec(text); m; m = re.exec(text)) {
    words.push({ start: e.span.start + m.index, end: e.span.start + m.index + m[0].length });
  }
  // words: `//`, `@pos`, then the arguments.
  return words[i + 2];
}

function knotNode(ctx: EditContext, name: string): KnotNode | undefined {
  return ctx.doc.knots.find((k) => k.name === name);
}

// ─── Create ──────────────────────────────────────────────────────────────────

const isBlank = (line: string) => line.trim() === '';

/** The line before / at a line boundary `at`. */
function lineBefore(src: string, at: number): string | undefined {
  if (at === 0) return undefined;
  const end = at - eolLength(src.slice(0, at));
  const start = src.lastIndexOf('\n', end - 1) + 1;
  return src.slice(start, end);
}
function lineAt(src: string, at: number): string | undefined {
  if (at >= src.length) return undefined;
  const nl = src.indexOf('\n', at);
  return src.slice(at, nl < 0 ? src.length : nl).replace(/\r$/, '');
}

/**
 * Inserts a scene's lines (header first) at a line boundary, with one blank
 * line before it and, when something follows, one after it.
 */
function insertScene(ctx: EditContext, at: number, lines: string[]): OpResult {
  const before = lineBefore(ctx.src, at);
  const after = lineAt(ctx.src, at);
  const block = [
    ...(before !== undefined && !isBlank(before) ? [''] : []),
    ...lines,
    ...(after !== undefined && !isBlank(after) ? [''] : []),
  ];
  const { patch, first } = ctx.insertLines(at, block);
  const headerAt = first + (block[0] === '' ? ctx.eol.length : 0);
  return { patches: [patch], select: headerAt };
}

/** Where a new scene goes: after `after`'s own lines, else before the layout block, else at the end. */
function sceneInsertAt(ctx: EditContext, after?: string): number {
  const k = after !== undefined ? knotNode(ctx, after) : undefined;
  if (k) return ctx.ownEnd(k);
  return ctx.doc.layout ? ctx.doc.layout.span.start : ctx.src.length;
}

/**
 * A new scene after the scene `after`: `=== name ===` then `-> END`, since Ink
 * rejects an empty scene (messages added later go above the `-> END`).
 */
/** A new scene at the end, opening with a message from `contact` (a character's first scene). */
export function createContactScene(ctx: EditContext, name: string, contact: string): OpResult {
  if (!isInkName(name) || takenNames(ctx).has(name)) return NONE;
  const st = ctx.tagStyle;
  return insertScene(ctx, sceneInsertAt(ctx), [
    `=== ${name} ===`,
    `Hello?${st.before}#${st.after}from:${contact}`,
    '-> END',
  ]);
}

export function createScene(ctx: EditContext, name: string, after?: string): OpResult {
  if (!isInkName(name) || takenNames(ctx).has(name)) return NONE;
  return insertScene(ctx, sceneInsertAt(ctx, after), [`=== ${name} ===`, '-> END']);
}

// ─── Rename ──────────────────────────────────────────────────────────────────

/** Renames a scene and every divert, visit count and layout line that names it. */
export function renameScene(ctx: EditContext, from: string, to: string): OpResult {
  const k = knotNode(ctx, from);
  if (!k || from === to || !isInkName(to) || takenNames(ctx).has(to)) return NONE;
  const patches: TextPatch[] = [
    { file: 'ink', start: k.header.nameSpan.start, end: k.header.nameSpan.end, text: to },
  ];
  for (const r of knotRefs(ctx, from)) patches.push({ file: 'ink', ...r.span, text: to });
  for (const { entry, argIndex } of layoutRefs(ctx, from)) {
    const span = layoutArgSpan(ctx, entry, argIndex);
    if (span) patches.push({ file: 'ink', ...span, text: to });
  }
  return { patches, select: k.span.start };
}

// ─── Delete ──────────────────────────────────────────────────────────────────

/** References from outside the scene (its own diverts to itself don't count). */
export function incomingRefs(ctx: EditContext, name: string): KnotRef[] {
  return knotRefs(ctx, name).filter((r) => r.inKnot !== name);
}

/**
 * Deletes a scene's own lines (not the comments after it, which usually
 * introduce the next scene) and its layout lines. Refused while something
 * else refers to it; see `clearIncoming` for force.
 */
export function deleteScene(ctx: EditContext, name: string, force = false): OpResult {
  const k = knotNode(ctx, name);
  if (!k || (!force && incomingRefs(ctx, name).length > 0)) return NONE;
  // Its lines, and the blank lines after them.
  let end = ctx.ownEnd(k);
  while (end < k.span.end) {
    const line = lineAt(ctx.src, end) ?? '';
    if (!isBlank(line)) break;
    const nl = ctx.src.indexOf('\n', end);
    end = nl < 0 ? ctx.src.length : nl + 1;
  }
  const patches: TextPatch[] = [ctx.deleteRange(k.span.start, end)];
  for (const { entry } of layoutRefs(ctx, name)) patches.push(ctx.deleteLines(entry));
  const prev = ctx.doc.knots[ctx.doc.knots.indexOf(k) - 1];
  return { patches, ...(prev ? { select: prev.span.start } : {}) };
}

// ─── Duplicate ───────────────────────────────────────────────────────────────

/**
 * Copies a scene, as `newName`, right after it. Diverts inside the copy are
 * kept as written (one back to the original scene still goes there). A saved
 * position is copied with an offset so the copy is visible.
 */
export function duplicateScene(ctx: EditContext, name: string, newName: string): OpResult {
  const k = knotNode(ctx, name);
  if (!k || !isInkName(newName) || takenNames(ctx).has(newName)) return NONE;
  const own = ctx.src.slice(k.span.start, ctx.ownEnd(k));
  const { start, end } = k.header.nameSpan;
  const copy = own.slice(0, start - k.span.start) + newName + own.slice(end - k.span.start);
  const lines = copy.replace(/(\r?\n|\r)$/, '').split(/\r?\n|\r/);
  return insertScene(ctx, ctx.ownEnd(k), lines);
}

/** The knot whose header is at or contains `offset`, by name. */
export function knotAt(ctx: EditContext, offset: number): string | undefined {
  return ctx.doc.knots.find((k) => k.span.start <= offset && offset < k.span.end)?.name;
}

export type { NodeId };

/** The text the raw Ink editor shows for a scene: its own lines (header included). */
export function sceneText(ctx: EditContext, name: string): string | undefined {
  const k = knotNode(ctx, name);
  return k ? ctx.src.slice(k.span.start, ctx.ownEnd(k)) : undefined;
}

/**
 * Replaces a scene's own lines with `text` from the raw Ink editor, in the
 * file's line endings and ending with one. References elsewhere are not updated.
 */
export function replaceSceneText(ctx: EditContext, name: string, text: string): OpResult {
  const k = knotNode(ctx, name);
  if (!k) return NONE;
  let t = text.replace(/\r\n|\r|\n/g, ctx.eol);
  if (t !== '' && !t.endsWith(ctx.eol)) t += ctx.eol;
  const end = ctx.ownEnd(k);
  if (ctx.src.slice(k.span.start, end) === t) return NONE;
  return { patches: [{ file: 'ink', start: k.span.start, end, text: t }], select: k.span.start };
}
