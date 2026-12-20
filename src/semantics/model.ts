/**
 * The Story model: a UI- and validation-friendly view of the CST (CLAUDE.md §6.3).
 * Every model object keeps the `cstId` of the node it came from so edits can find
 * spans. The model is derived; it is never serialised back to Ink.
 */
import { parseTagText, type TagSpec } from '../format/contract';
import { readLayout, type LayoutData } from '../layout/positions';
import type {
  ChoiceNode,
  CondBlockNode,
  ContentLineNode,
  CstNode,
  DocumentNode,
  InlineNode,
  InlineDivertNode,
  NodeId,
  SeqBranchNode,
  SequenceType,
  TagNode,
  TailFields,
} from '../syntax';
import { exprRefs, resolveTarget, type Scope, type SymbolTable } from './symbols';

export interface Condition {
  text: string;
  /** Identifiers the condition reads (variables, visit counts, divert targets). */
  refs: string[];
}

export type DivertKind = 'knot' | 'stitch' | 'label' | 'end' | 'done' | 'unknown';

export interface DivertTarget {
  raw: string;
  kind: DivertKind;
  /** The knot that contains the target (for knot, stitch and label targets). */
  knot?: string;
  stitch?: string;
  label?: string;
}

export interface Tag {
  cstId: NodeId;
  name: string;
  args: string[];
  /** The tag body as written, trimmed (`busy:sam:hiding`). */
  raw: string;
  spec?: TagSpec;
  /** Index of the matching TAG_SPECS variant; undefined if arity/format don't match. */
  variant?: number;
}

export type Segment =
  | { k: 'text'; cstId: NodeId; text: string }
  | { k: 'glue'; cstId: NodeId }
  | { k: 'interp'; cstId: NodeId; name: string }
  | { k: 'seq'; cstId: NodeId; seqType: SequenceType; variants: InlineText[] }
  | { k: 'cond'; cstId: NodeId; condition: Condition; branches: InlineText[] }
  | { k: 'raw'; cstId: NodeId; text: string };

export interface InlineText {
  segments: Segment[];
  /** Readable flattening: unescaped text, `{…}` constructs as written. */
  plain: string;
}

export interface MessageItem {
  t: 'message';
  cstId: NodeId;
  text: InlineText;
  from?: string;
  tags: Tag[];
  /** A trailing `-> target` on the same line. */
  divert?: DivertTarget;
}
export interface TagLineItem {
  t: 'tagline';
  cstId: NodeId;
  tags: Tag[];
}
export interface ChoiceItem {
  t: 'choice';
  cstId: NodeId;
  sticky: boolean;
  depth: number;
  /** Display label: the bracketed text, or the whole text for mixed/plain labels. */
  label: string;
  labelText: InlineText;
  labelStyle: 'bracketed' | 'mixed' | 'plain' | 'none';
  /** All `{…}` conditions combined with `and`. */
  condition?: Condition;
  conditions: Condition[];
  labelName?: string;
  body: Item[];
  divert?: DivertTarget;
  tags: Tag[];
}
export interface GatherItem {
  t: 'gather';
  cstId: NodeId;
  depth: number;
  labelName?: string;
}
export interface SetItem {
  t: 'set';
  cstId: NodeId;
  varName: string;
  op: '=' | '+=' | '-=' | '++' | '--';
  /** Right-hand side ('' for ++/--). */
  expr: string;
}
export interface LogicItem {
  t: 'logic';
  cstId: NodeId;
  code: string;
}
export interface DivertItem {
  t: 'divert';
  cstId: NodeId;
  target: DivertTarget;
}
export interface Branch {
  cstId: NodeId;
  condition?: Condition;
  isElse: boolean;
  body: Item[];
}
export interface CondItem {
  t: 'cond';
  cstId: NodeId;
  kind: 'if' | 'switch' | 'visit';
  /** For visit conditionals: whether the first branch is the first visit or later visits. */
  visitFirst?: 'first' | 'later';
  /** True for a one-line `{cond: -> target}` conditional divert. */
  inline: boolean;
  branches: Branch[];
}
export interface RawItem {
  t: 'raw';
  cstId: NodeId;
  text: string;
}

export type Item =
  | MessageItem
  | TagLineItem
  | ChoiceItem
  | GatherItem
  | SetItem
  | LogicItem
  | DivertItem
  | CondItem
  | RawItem;

export interface VarDef {
  name: string;
  value: string;
  cstId: NodeId;
  isConst: boolean;
}

export interface Stitch {
  name: string;
  cstId: NodeId;
  hasParams: boolean;
  body: Item[];
}

export interface Knot {
  name: string;
  cstId: NodeId;
  hasParams: boolean;
  body: Item[];
  stitches: Stitch[];
}

export interface Story {
  vars: VarDef[];
  includes: string[];
  /** Items before the first knot. */
  topItems: Item[];
  /** Target of the first top-level divert (`-> start`). */
  topDivert?: string;
  knots: Knot[];
  layout: LayoutData;
  /** Story notes from the block at the top of the file; undefined without one. */
  notes?: string;
}

// ─── Building ──────────────────────────────────────────────────────────────────

const unescape = (s: string) => s.replace(/\\(.)/g, '$1');

export function condition(text: string): Condition {
  return { text, refs: exprRefs(text) };
}

class Builder {
  constructor(
    private readonly src: string,
    private readonly table: SymbolTable,
  ) {}

  private slice(n: CstNode): string {
    return this.src.slice(n.span.start, n.span.end);
  }

  tags(nodes: TagNode[]): Tag[] {
    return nodes.map((n) => {
      const p = parseTagText(n.text);
      return {
        cstId: n.id,
        name: p.name,
        args: p.args,
        raw: n.text,
        spec: p.spec,
        variant: p.variant,
      };
    });
  }

  inline(nodes: InlineNode[]): InlineText {
    const segments: Segment[] = [];
    let plain = '';
    for (const n of nodes) {
      switch (n.kind) {
        case 'Text': {
          const text = unescape(n.text);
          segments.push({ k: 'text', cstId: n.id, text });
          plain += text;
          break;
        }
        case 'Glue':
          segments.push({ k: 'glue', cstId: n.id });
          plain += '<>';
          break;
        case 'Interp':
          segments.push({ k: 'interp', cstId: n.id, name: n.name });
          plain += this.slice(n);
          break;
        case 'Sequence':
          segments.push({
            k: 'seq',
            cstId: n.id,
            seqType: n.seqType,
            variants: n.branches.map((b) => this.branchText(b)),
          });
          plain += this.slice(n);
          break;
        case 'InlineCond':
          segments.push({
            k: 'cond',
            cstId: n.id,
            condition: condition(n.condition),
            branches: n.branches.map((b) => this.branchText(b)),
          });
          plain += this.slice(n);
          break;
        case 'InlineRaw':
          segments.push({ k: 'raw', cstId: n.id, text: n.text });
          plain += n.text;
          break;
      }
    }
    return { segments, plain };
  }

  private branchText(b: SeqBranchNode): InlineText {
    const text = this.inline(b.inline);
    if (b.divert) {
      text.segments.push({ k: 'raw', cstId: b.divert.id, text: this.slice(b.divert) });
      text.plain += (text.plain ? ' ' : '') + this.slice(b.divert);
    }
    return text;
  }

  target(d: InlineDivertNode | { target: string }, scope: Scope): DivertTarget {
    return resolveTarget(this.table, d.target, scope);
  }

  /** Items for the content part of a line that also has structure (gather, branch head…). */
  private tailItems(node: CstNode & TailFields, scope: Scope): Item[] {
    if (node.inline.length > 0) {
      return [this.message(node, scope)];
    }
    const out: Item[] = [];
    if (node.tags.length > 0)
      out.push({ t: 'tagline', cstId: node.id, tags: this.tags(node.tags) });
    if (node.divert)
      out.push({ t: 'divert', cstId: node.id, target: this.target(node.divert, scope) });
    return out;
  }

  private message(node: CstNode & TailFields, scope: Scope): Item {
    const tags = this.tags(node.tags);
    return {
      t: 'message',
      cstId: node.id,
      text: this.inline(node.inline),
      from: tags.find((t) => t.name === 'from')?.args[0],
      tags,
      divert: node.divert ? this.target(node.divert, scope) : undefined,
    };
  }

  /** `{cond: -> a}` or `{cond: -> a|-> b}` alone on a line → conditional divert. */
  private conditionalDivert(node: ContentLineNode, scope: Scope): Item | undefined {
    const only = node.inline[0];
    if (
      node.inline.length !== 1 ||
      only?.kind !== 'InlineCond' ||
      node.divert ||
      node.tags.length
    ) {
      return undefined;
    }
    const ok = only.branches.every((b) => b.inline.length === 0);
    if (!ok || !only.branches.some((b) => b.divert)) return undefined;
    const branches: Branch[] = only.branches.map((b, i) => ({
      cstId: b.id,
      condition: i === 0 ? condition(only.condition) : undefined,
      isElse: i > 0,
      body: b.divert
        ? [{ t: 'divert', cstId: node.id, target: this.target(b.divert, scope) } as Item]
        : [],
    }));
    return { t: 'cond', cstId: node.id, kind: 'if', inline: true, branches };
  }

  items(nodes: CstNode[], scope: Scope): Item[] {
    const out: Item[] = [];
    for (const n of nodes) {
      switch (n.kind) {
        case 'Raw':
          out.push({ t: 'raw', cstId: n.id, text: n.text });
          break;
        case 'ContentLine':
          out.push(this.conditionalDivert(n, scope) ?? this.message(n, scope));
          break;
        case 'TagLine':
          out.push({ t: 'tagline', cstId: n.id, tags: this.tags(n.tags) });
          break;
        case 'Choice':
          out.push(this.choice(n, scope));
          break;
        case 'Gather':
          out.push({ t: 'gather', cstId: n.id, depth: n.depth, labelName: n.labelName });
          out.push(...this.tailItems(n, scope));
          break;
        case 'LogicLine':
          if (n.assign) {
            out.push({
              t: 'set',
              cstId: n.id,
              varName: n.assign.name,
              op: n.assign.op,
              expr: n.assign.expr ?? '',
            });
          } else out.push({ t: 'logic', cstId: n.id, code: n.code });
          break;
        case 'DivertLine':
          out.push({ t: 'divert', cstId: n.id, target: this.target(n, scope) });
          break;
        case 'CondBlock':
          out.push(this.cond(n, scope));
          break;
        default:
          break; // trivia, declarations, headers
      }
    }
    return out;
  }

  private choice(n: ChoiceNode, scope: Scope): ChoiceItem {
    const h = n.head;
    const conditions = h.conditions.map((c) => condition(c.expr));
    const t = h.text;
    let labelText: InlineText = { segments: [], plain: '' };
    let label = '';
    if (t?.labelStyle === 'bracketed') {
      labelText = this.inline(t.bracketed ?? []);
      label = labelText.plain;
    } else if (t) {
      labelText = this.inline([...t.before, ...(t.bracketed ?? []), ...t.after]);
      label = unescape(this.slice(t));
    }
    return {
      t: 'choice',
      cstId: n.id,
      sticky: n.sticky,
      depth: n.depth,
      label,
      labelText,
      labelStyle: h.labelStyle,
      condition:
        conditions.length === 0
          ? undefined
          : conditions.length === 1
            ? conditions[0]
            : condition(conditions.map((c) => `(${c.text})`).join(' and ')),
      conditions,
      labelName: h.labelName,
      body: this.items(n.children.slice(1), scope),
      divert: h.divert ? this.target(h.divert, scope) : undefined,
      tags: this.tags(h.tags),
    };
  }

  private cond(n: CondBlockNode, scope: Scope): CondItem {
    const branches: Branch[] = [];
    for (const b of n.branches) {
      const headItems = b.implicit ? this.tailItems(n.open, scope) : this.tailItems(b.head!, scope);
      const body = [...headItems, ...this.items(b.head ? b.children.slice(1) : b.children, scope)];
      if (b.implicit && b.condition === undefined && body.length === 0) continue; // only trivia
      branches.push({
        cstId: b.id,
        condition: b.condition !== undefined ? condition(b.condition) : undefined,
        isElse: b.isElse,
        body,
      });
    }
    const item: CondItem = {
      t: 'cond',
      cstId: n.id,
      kind: n.headerCond !== undefined ? 'if' : 'switch',
      inline: false,
      branches,
    };
    const visit = visitTest(branches, scope.knot);
    if (visit) {
      item.kind = 'visit';
      item.visitFirst = visit;
    }
    return item;
  }
}

/** `{knot == 1: … - else: …}` → 'first'; `{knot > 1: … - else: …}` → 'later'. */
function visitTest(branches: Branch[], knot: string | undefined): 'first' | 'later' | undefined {
  if (!knot || branches.length !== 2 || !branches[1]!.isElse) return undefined;
  const m = /^\s*(\w+)\s*(==|>)\s*1\s*$/.exec(branches[0]!.condition?.text ?? '');
  if (!m || m[1] !== knot) return undefined;
  return m[2] === '==' ? 'first' : 'later';
}

export function buildStory(doc: DocumentNode, src: string, table: SymbolTable): Story {
  const b = new Builder(src, table);
  const vars: VarDef[] = [];
  const includes: string[] = [];
  for (const n of doc.children) {
    if (n.kind === 'VarDecl' || n.kind === 'ConstDecl') {
      vars.push({ name: n.name, value: n.value, cstId: n.id, isConst: n.kind === 'ConstDecl' });
    } else if (n.kind === 'Include') includes.push(n.path);
  }
  const topNodes = doc.children.filter((n) => n.kind !== 'Knot' && n.kind !== 'LayoutBlock');
  const topItems = b.items(topNodes, {});
  const firstDivert = topItems.find((i) => i.t === 'divert');
  const knots: Knot[] = doc.knots.map((k) => ({
    name: k.name,
    cstId: k.id,
    hasParams: k.header.hasParams,
    body: b.items(
      k.children.filter((c) => c.kind !== 'Stitch'),
      { knot: k.name },
    ),
    stitches: k.stitches.map((s) => ({
      name: s.name,
      cstId: s.id,
      hasParams: s.header.hasParams,
      body: b.items(s.children, { knot: k.name, stitch: s.name }),
    })),
  }));
  return {
    vars,
    includes,
    topItems,
    topDivert: firstDivert?.t === 'divert' ? firstDivert.target.raw : undefined,
    knots,
    layout: readLayout(doc),
    notes: doc.notes?.notes,
  };
}

/** Calls `visit` for every item, depth-first in source order. */
export function forEachItem(items: Item[], visit: (item: Item) => void): void {
  for (const it of items) {
    visit(it);
    if (it.t === 'choice') forEachItem(it.body, visit);
    else if (it.t === 'cond') for (const b of it.branches) forEachItem(b.body, visit);
  }
}

/** All items of a knot, including its stitches, in source order. */
export function knotItems(knot: Knot): Item[] {
  return [...knot.body, ...knot.stitches.flatMap((s) => s.body)];
}
