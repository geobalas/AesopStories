/**
 * Inline parser for the content part of a line: text runs, glue, `{…}` constructs,
 * a trailing divert, tags, and the trailing comment (docs/INK_FORMAT.md §4.1).
 */
import type {
  ChoiceTextNode,
  CstNode,
  Diagnostic,
  GlueNode,
  InlineCondNode,
  InlineDivertNode,
  InterpNode,
  SequenceNode,
  TextNode,
  InlineNode,
  InlineRawNode,
  SeqBranchNode,
  SequenceType,
  Severity,
  Span,
  TagNode,
  TailFields,
  TokNode,
  TokRole,
} from './cst';
import {
  findTopArrow,
  findTopChar,
  isBlank,
  matchBrace,
  skipWs,
  splitTop,
  trimEndPos,
} from './scan';

export interface Ctx {
  src: string;
  nextId: number;
  diags: Diagnostic[];
}

export function newCtx(src: string): Ctx {
  return { src, nextId: 1, diags: [] };
}

export function make<N extends CstNode>(ctx: Ctx, n: Omit<N, 'id'>): N {
  return { id: ctx.nextId++, ...n } as N;
}

export function tok(ctx: Ctx, role: TokRole, start: number, end: number): TokNode {
  return make<TokNode>(ctx, {
    kind: 'Tok',
    role,
    span: { start, end },
    children: [],
    text: ctx.src.slice(start, end),
  });
}

export function diag(ctx: Ctx, severity: Severity, message: string, span: Span, nodeId?: number) {
  ctx.diags.push({ code: 'SYN001', severity, message, span, nodeId });
}

/**
 * Accumulates nodes that tile a range. Any gap before a pushed node is filled
 * with a whitespace token (or a `gap` token if it isn't whitespace), so the
 * tiling invariant holds by construction.
 */
export class Seq {
  readonly nodes: CstNode[] = [];
  constructor(
    private readonly ctx: Ctx,
    public pos: number,
  ) {}

  push<N extends CstNode>(n: N): N {
    if (n.span.start < this.pos) throw new Error('internal: overlapping CST nodes');
    this.gap(n.span.start);
    this.nodes.push(n);
    this.pos = n.span.end;
    return n;
  }

  tok(role: TokRole, start: number, end: number): TokNode {
    return this.push(tok(this.ctx, role, start, end));
  }

  gap(to: number): void {
    if (to <= this.pos) return;
    const role: TokRole = isBlank(this.ctx.src, this.pos, to) ? 'ws' : 'gap';
    this.nodes.push(tok(this.ctx, role, this.pos, to));
    this.pos = to;
  }
}

const TARGET_RE = /^[A-Za-z_]\w*(?:\.\w+)*$/;
const INTERP_RE = /^\s*([A-Za-z_]\w*(?:\.\w+)*)\s*$/;

function inlineRaw(ctx: Ctx, start: number, end: number): InlineRawNode {
  return make<InlineRawNode>(ctx, {
    kind: 'InlineRaw',
    span: { start, end },
    children: [],
    text: ctx.src.slice(start, end),
  });
}

/** Parses [s, e) into text runs, glue and `{…}` constructs. Tiles [s, e) exactly. */
export function parseInline(ctx: Ctx, s: number, e: number): InlineNode[] {
  const { src } = ctx;
  const out: InlineNode[] = [];
  let textStart = s;
  const flush = (to: number) => {
    if (to > textStart) {
      out.push(
        make<TextNode>(ctx, {
          kind: 'Text',
          span: { start: textStart, end: to },
          children: [],
          text: src.slice(textStart, to),
        }),
      );
    }
  };
  let i = s;
  while (i < e) {
    const c = src[i];
    if (c === '\\') {
      i = Math.min(i + 2, e);
      continue;
    }
    if (c === '<' && src[i + 1] === '>' && i + 2 <= e) {
      flush(i);
      out.push(
        make<GlueNode>(ctx, {
          kind: 'Glue',
          span: { start: i, end: i + 2 },
          children: [],
          text: '<>',
        }),
      );
      i += 2;
      textStart = i;
      continue;
    }
    if (c === '{') {
      const j = matchBrace(src, i, e);
      flush(i);
      if (j < 0) {
        const raw = inlineRaw(ctx, i, e);
        diag(ctx, 'warning', 'Unclosed "{" kept as raw text', raw.span, raw.id);
        out.push(raw);
        textStart = e;
        break;
      }
      out.push(parseBraced(ctx, i, j + 1));
      i = j + 1;
      textStart = i;
      continue;
    }
    if (c === '}') {
      flush(i);
      const raw = inlineRaw(ctx, i, i + 1);
      diag(ctx, 'warning', 'Stray "}" kept as raw text', raw.span, raw.id);
      out.push(raw);
      i += 1;
      textStart = i;
      continue;
    }
    i++;
  }
  flush(e);
  return out;
}

/** Parses a balanced `{…}` at [a, b). */
export function parseBraced(ctx: Ctx, a: number, b: number): InlineNode {
  const { src } = ctx;
  const innerS = a + 1;
  const innerE = b - 1;
  const inner = src.slice(innerS, innerE);

  const interp = INTERP_RE.exec(inner);
  if (interp) {
    const nameStart = innerS + inner.indexOf(interp[1]!);
    const nameEnd = nameStart + interp[1]!.length;
    const seq = new Seq(ctx, a);
    seq.tok('punct', a, a + 1);
    seq.tok('name', nameStart, nameEnd);
    seq.tok('punct', innerE, b);
    return make<InterpNode>(ctx, {
      kind: 'Interp',
      span: { start: a, end: b },
      children: seq.nodes,
      name: interp[1]!,
      nameSpan: { start: nameStart, end: nameEnd },
    });
  }

  const marker = src[innerS];
  const seqType: SequenceType | undefined =
    marker === '&' ? 'cycle' : marker === '~' ? 'shuffle' : marker === '!' ? 'once' : undefined;
  if (seqType) return sequence(ctx, a, b, seqType, innerS + 1);

  const colon = findTopChar(src, innerS, innerE, ':', { strings: true, parens: true });
  const pipe = findTopChar(src, innerS, innerE, '|');
  if (colon >= 0 && (pipe < 0 || colon < pipe)) {
    const condS = skipWs(src, innerS, colon);
    const condE = trimEndPos(src, condS, colon);
    const parts = splitTop(src, colon + 1, innerE, '|');
    if (condE > condS && parts.length <= 2) {
      const seq = new Seq(ctx, a);
      seq.tok('punct', a, a + 1);
      seq.tok('expr', condS, condE);
      seq.tok('punct', colon, colon + 1);
      const branches: SeqBranchNode[] = [];
      parts.forEach(([ps, pe], k) => {
        if (k > 0) seq.tok('punct', ps - 1, ps);
        branches.push(seq.push(parseBranch(ctx, ps, pe)));
      });
      seq.tok('punct', innerE, b);
      return make<InlineCondNode>(ctx, {
        kind: 'InlineCond',
        span: { start: a, end: b },
        children: seq.nodes,
        condition: src.slice(condS, condE),
        conditionSpan: { start: condS, end: condE },
        branches,
      });
    }
  } else if (pipe >= 0) {
    return sequence(ctx, a, b, 'stopping', innerS);
  }

  const raw = inlineRaw(ctx, a, b);
  diag(ctx, 'info', 'Inline expression kept as raw text', raw.span, raw.id);
  return raw;
}

function sequence(
  ctx: Ctx,
  a: number,
  b: number,
  seqType: SequenceType,
  bodyStart: number,
): SequenceNode {
  const seq = new Seq(ctx, a);
  seq.tok('punct', a, a + 1);
  if (bodyStart > a + 1) seq.tok('mark', a + 1, bodyStart);
  const branches: SeqBranchNode[] = [];
  splitTop(ctx.src, bodyStart, b - 1, '|').forEach(([ps, pe], k) => {
    if (k > 0) seq.tok('punct', ps - 1, ps);
    branches.push(seq.push(parseBranch(ctx, ps, pe)));
  });
  seq.tok('punct', b - 1, b);
  return make<SequenceNode>(ctx, {
    kind: 'Sequence',
    span: { start: a, end: b },
    children: seq.nodes,
    seqType,
    branches,
  });
}

/** One alternative: leading/trailing whitespace become tokens; may end with a divert. */
export function parseBranch(ctx: Ctx, s: number, e: number): SeqBranchNode {
  const { src } = ctx;
  const seq = new Seq(ctx, s);
  const cs = skipWs(src, s, e);
  const ce = trimEndPos(src, cs, e);
  const arrow = findTopArrow(src, cs, ce);
  const inlineEnd = arrow < 0 ? ce : trimEndPos(src, cs, arrow);
  const inline = parseInline(ctx, cs, inlineEnd);
  for (const n of inline) seq.push(n);
  let divert: InlineDivertNode | undefined;
  if (arrow >= 0) {
    const d = seq.push(parseDivert(ctx, arrow, ce));
    if (d.kind === 'InlineDivert') divert = d;
    else inline.push(d);
  }
  seq.gap(e);
  return make<SeqBranchNode>(ctx, {
    kind: 'SeqBranch',
    span: { start: s, end: e },
    children: seq.nodes,
    inline,
    divert,
  });
}

/** `-> target` at [a, b) (b trimmed). Unmodelled forms become InlineRaw. */
export function parseDivert(ctx: Ctx, a: number, b: number): InlineDivertNode | InlineRawNode {
  const { src } = ctx;
  const ts = skipWs(src, a + 2, b);
  const target = src.slice(ts, b);
  if (!TARGET_RE.test(target)) {
    const raw = inlineRaw(ctx, a, b);
    diag(ctx, 'info', 'Divert form not modelled; kept as raw text', raw.span, raw.id);
    return raw;
  }
  const seq = new Seq(ctx, a);
  seq.tok('mark', a, a + 2);
  seq.tok('name', ts, b);
  return make<InlineDivertNode>(ctx, {
    kind: 'InlineDivert',
    span: { start: a, end: b },
    children: seq.nodes,
    target,
    targetSpan: { start: ts, end: b },
  });
}

/** Positions of unescaped `#` in [s, e). */
function hashes(src: string, s: number, e: number): number[] {
  const out: number[] = [];
  for (let i = s; i < e; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === '#') out.push(i);
  }
  return out;
}

/** Tags in [s, e) where `src[s] === '#'`. Pushes tags (and whitespace) to `seq`. */
export function parseTags(ctx: Ctx, seq: Seq, s: number, e: number): TagNode[] {
  const { src } = ctx;
  const hs = hashes(src, s, e);
  const tags: TagNode[] = [];
  hs.forEach((h, k) => {
    const next = hs[k + 1] ?? e;
    const vs = skipWs(src, h + 1, next);
    const ve = trimEndPos(src, vs, next);
    const ts = new Seq(ctx, h);
    ts.tok('mark', h, h + 1);
    if (ve > vs) ts.tok('value', vs, ve);
    tags.push(
      seq.push(
        make<TagNode>(ctx, {
          kind: 'Tag',
          span: { start: h, end: ts.pos },
          children: ts.nodes,
          text: src.slice(vs, ve),
          textSpan: { start: vs, end: ve },
        }),
      ),
    );
  });
  return tags;
}

export type TailMode = 'content' | 'choice';

export interface TailResult extends TailFields {
  choiceText?: ChoiceTextNode;
}

/**
 * Parses the content part of a line, [from, to) with `to` the end of the code
 * (before a trailing comment). Pushes nodes to `seq`.
 */
export function parseTail(
  ctx: Ctx,
  seq: Seq,
  from: number,
  to: number,
  mode: TailMode,
): TailResult {
  const { src } = ctx;
  const end = trimEndPos(src, from, to);
  const start = skipWs(src, from, end);
  const tagStart = findTopChar(src, start, end, '#');
  const contentEnd = trimEndPos(src, start, tagStart < 0 ? end : tagStart);
  const arrow = findTopArrow(src, start, contentEnd);
  const inlineEnd = arrow < 0 ? contentEnd : trimEndPos(src, start, arrow);

  const result: TailResult = { inline: [], tags: [] };
  if (inlineEnd > start) {
    if (mode === 'choice') {
      result.choiceText = seq.push(choiceText(ctx, start, inlineEnd));
    } else {
      result.inline = parseInline(ctx, start, inlineEnd);
      for (const n of result.inline) seq.push(n);
    }
  }
  if (arrow >= 0) {
    const d = seq.push(parseDivert(ctx, arrow, contentEnd));
    if (d.kind === 'InlineDivert') result.divert = d;
    else result.rawDivert = d;
  }
  if (tagStart >= 0) result.tags = parseTags(ctx, seq, tagStart, end);
  return result;
}

/** `before [bracketed] after` at [a, b), both ends non-whitespace. */
function choiceText(ctx: Ctx, a: number, b: number): ChoiceTextNode {
  const { src } = ctx;
  const seq = new Seq(ctx, a);
  const lb = findTopChar(src, a, b, '[');
  const rb = lb >= 0 ? findTopChar(src, lb + 1, b, ']') : -1;
  if (lb < 0 || rb < 0) {
    const before = parseInline(ctx, a, b);
    for (const n of before) seq.push(n);
    return make<ChoiceTextNode>(ctx, {
      kind: 'ChoiceText',
      span: { start: a, end: b },
      children: seq.nodes,
      labelStyle: 'plain',
      before,
      after: [],
    });
  }
  const beforeEnd = trimEndPos(src, a, lb);
  const before = parseInline(ctx, a, beforeEnd);
  for (const n of before) seq.push(n);
  seq.tok('punct', lb, lb + 1);
  const bracketed = parseInline(ctx, lb + 1, rb);
  for (const n of bracketed) seq.push(n);
  seq.tok('punct', rb, rb + 1);
  const afterStart = skipWs(src, rb + 1, b);
  const after = parseInline(ctx, afterStart, b);
  for (const n of after) seq.push(n);
  const style = before.length === 0 && after.length === 0 ? 'bracketed' : 'mixed';
  return make<ChoiceTextNode>(ctx, {
    kind: 'ChoiceText',
    span: { start: a, end: b },
    children: seq.nodes,
    labelStyle: style,
    before,
    bracketed,
    bracketSpan: { start: lb + 1, end: rb },
    after,
  });
}

/** Adds the trailing comment (if any) and the line terminator to `seq`. */
export function finishLine(
  seq: Seq,
  line: { end: number; eolEnd: number; commentStart?: number },
): TokNode | undefined {
  let comment: TokNode | undefined;
  if (line.commentStart !== undefined && line.commentStart >= seq.pos) {
    comment = seq.tok('comment', line.commentStart, line.end);
  }
  seq.gap(line.end);
  if (line.eolEnd > line.end) seq.tok('eol', line.end, line.eolEnd);
  return comment;
}
