/**
 * Shared helpers for edit ops: node lookup, parents, item siblings, and the
 * file's formatting style.
 */
import type { Story } from '../../semantics';
import type {
  CstNode,
  DocumentNode,
  GatherNode,
  InlineNode,
  NodeId,
  TagNode,
  TailFields,
  TokNode,
} from '../../syntax';
import {
  detectEol,
  detectIndentUnit,
  detectTagStyle,
  eolLength,
  indentAt,
  type TagStyle,
} from '../format';
import type { TextPatch } from '../patch';

/** CST kinds that are items in a container (one model item each, or a block). */
const ITEM_KINDS = new Set([
  'ContentLine',
  'TagLine',
  'Choice',
  'Gather',
  'LogicLine',
  'DivertLine',
  'CondBlock',
  'Raw',
]);
export const isItemNode = (n: CstNode) => ITEM_KINDS.has(n.kind);

/** Items that are whole lines (or blocks) with no weave structure: these can move and be deleted. */
const PLAIN_KINDS = new Set(['ContentLine', 'TagLine', 'LogicLine', 'DivertLine', 'CondBlock']);
export const isPlainItem = (n: CstNode) => PLAIN_KINDS.has(n.kind);

/** Nodes made of several lines whose last lines may be trailing trivia. */
const BLOCK_KINDS = new Set(['Knot', 'Stitch', 'Choice', 'CondBlock', 'CondBranch']);
const isBlockNode = (n: CstNode) => BLOCK_KINDS.has(n.kind);

export type LineWithTail = (CstNode & TailFields) | (GatherNode & TailFields);

export class EditContext {
  readonly eol: '\n' | '\r\n';
  private readonly nodes = new Map<NodeId, CstNode>();
  private readonly parents = new Map<NodeId, CstNode>();
  private style?: TagStyle;
  private unit?: string;

  constructor(
    readonly src: string,
    readonly doc: DocumentNode,
    readonly story: Story,
  ) {
    this.eol = detectEol(src);
    const visit = (n: CstNode, parent?: CstNode) => {
      this.nodes.set(n.id, n);
      if (parent) this.parents.set(n.id, parent);
      for (const c of n.children) visit(c, n);
    };
    visit(doc);
  }

  get tagStyle(): TagStyle {
    return (this.style ??= detectTagStyle(this.src, this.doc));
  }
  get indentUnit(): string {
    return (this.unit ??= detectIndentUnit(this.src, this.doc));
  }

  node(id: NodeId): CstNode | undefined {
    return this.nodes.get(id);
  }
  parent(id: NodeId): CstNode | undefined {
    return this.parents.get(id);
  }

  /** The item nodes of `n`'s container, and `n`'s index among them. */
  siblings(n: CstNode): { items: CstNode[]; index: number } {
    const p = this.parent(n.id);
    const items = p ? p.children.filter(isItemNode) : [];
    return { items, index: items.indexOf(n) };
  }

  indent(n: CstNode): string {
    return indentAt(this.src, n.span.start);
  }

  text(n: { span: { start: number; end: number } }): string {
    return this.src.slice(n.span.start, n.span.end);
  }

  /** End of `n` without its line terminator. */
  contentEnd(n: CstNode): number {
    return n.span.end - eolLength(this.text(n));
  }

  /**
   * Inserts whole lines at a line boundary `at` (or at the end of a file
   * without a final newline). Returns the patch and the offset of the first
   * inserted line.
   */
  insertLines(at: number, lines: string[]): { patch: TextPatch; first: number } {
    const atEofWithoutEol = at === this.src.length && at > 0 && eolLength(this.src) === 0;
    if (atEofWithoutEol) {
      const text = lines.map((l) => this.eol + l).join('');
      return { patch: { file: 'ink', start: at, end: at, text }, first: at + this.eol.length };
    }
    const text = lines.map((l) => l + this.eol).join('');
    return { patch: { file: 'ink', start: at, end: at, text }, first: at };
  }

  /** Patch that deletes the whole lines of `n` (keeping a missing final newline missing). */
  deleteLines(n: CstNode): TextPatch {
    return this.deleteRange(n.span.start, n.span.end);
  }

  /** Deletes whole lines `[start, end)`; at the end of a file without a final newline, the one before goes. */
  deleteRange(start: number, end: number): TextPatch {
    if (end === this.src.length && eolLength(this.src.slice(start, end)) === 0 && start > 0) {
      start -= this.src.slice(start - 2, start) === '\r\n' ? 2 : 1;
    }
    return { file: 'ink', start, end, text: '' };
  }

  /**
   * End of `n`'s own lines (with the terminator): the last line that isn't a
   * blank or comment line. A knot's or reply's trailing comments usually
   * introduce what comes next, so they aren't part of it.
   */
  ownEnd(n: CstNode): number {
    const last = [...n.children].reverse().find((c) => c.kind !== 'Trivia');
    if (!last || !isBlockNode(n)) return n.span.end;
    return this.ownEnd(last);
  }

  /** Item nodes directly inside a container (knot, stitch, reply, branch). */
  items(container: CstNode): CstNode[] {
    return container.children.filter(isItemNode);
  }
}

/** The line's inline text nodes, tags, divert and comment (ContentLine, Gather, TagLine). */
export function tail(n: CstNode): {
  inline: InlineNode[];
  tags: TagNode[];
  divert?: CstNode;
  comment?: TokNode;
} {
  if (n.kind === 'ContentLine' || n.kind === 'Gather')
    return { inline: n.inline, tags: n.tags, divert: n.divert ?? n.rawDivert, comment: n.comment };
  if (n.kind === 'TagLine') return { inline: [], tags: n.tags, comment: n.comment };
  return { inline: [], tags: [] };
}

/**
 * Maps an offset in the old source through patches to the new source. Text
 * inserted at the offset goes before it; an offset inside a replaced range
 * moves to the start of the replacement.
 */
export function mapOffset(offset: number, patches: readonly TextPatch[]): number {
  let delta = 0;
  const sorted = patches.filter((p) => p.file === 'ink').sort((a, b) => a.start - b.start);
  for (const p of sorted) {
    if (p.end <= offset) delta += p.text.length - (p.end - p.start);
    else if (p.start < offset) return p.start + delta;
    else break;
  }
  return offset + delta;
}
