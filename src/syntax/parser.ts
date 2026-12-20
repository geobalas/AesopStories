/**
 * Parser: groups lexed lines into a lossless CST (docs/INK_FORMAT.md §4).
 *
 * Total: never throws. Anything not modelled becomes a Raw node with a SYN001
 * diagnostic. If an internal error ever happens, the whole file becomes one Raw
 * node so the source is still preserved.
 */
import type {
  ChoiceCondNode,
  ChoiceHeadNode,
  ChoiceNode,
  CondBlockNode,
  CondBranchHeadNode,
  CondBranchNode,
  CondCloseNode,
  CondOpenNode,
  ConstDeclNode,
  ContentLineNode,
  CstNode,
  Diagnostic,
  DivertLineNode,
  DocumentNode,
  GatherNode,
  IncludeNode,
  KnotHeaderNode,
  KnotNode,
  LayoutBlockNode,
  LayoutEntryNode,
  NotesBlockNode,
  LogicLineNode,
  RawNode,
  RawReason,
  Severity,
  StitchHeaderNode,
  StitchNode,
  TagLineNode,
  TokRole,
  TriviaKind,
  TriviaNode,
  VarDeclNode,
  AssignOp,
} from './cst';
import { type Ctx, Seq, diag, finishLine, make, newCtx, parseTags, parseTail } from './inline';
import { type LineToken, lex } from './lexer';
import { decodeNotes } from './notes';
import { findTopChar, matchBrace, skipWs, trimEndPos } from './scan';

export interface ParseResult {
  cst: DocumentNode;
  diagnostics: Diagnostic[];
  lines: LineToken[];
}

const RAW_INFO: Record<RawReason, [Severity, string]> = {
  list: ['info', 'LIST declaration kept as raw Ink'],
  external: ['info', 'EXTERNAL declaration kept as raw Ink'],
  function: ['info', 'Function kept as raw Ink'],
  thread: ['info', 'Thread kept as raw Ink'],
  tunnel: ['info', 'Tunnel kept as raw Ink'],
  inlineBlockComment: ['info', 'Line with a /* */ comment kept as raw Ink'],
  multilineSequence: ['info', 'Multi-line sequence kept as raw Ink'],
  invalidDivert: ['info', 'Divert form not modelled; kept as raw Ink'],
  invalidHeader: ['warning', 'Unrecognised scene or section header kept as raw Ink'],
  invalidDecl: ['warning', 'Malformed declaration kept as raw Ink'],
  unbalancedBraces: ['warning', 'Line with unbalanced braces kept as raw Ink'],
  strayClose: ['warning', 'Stray "}" kept as raw Ink'],
  unclosedBlock: ['warning', 'Unclosed "{" block kept as raw Ink'],
  dashInBlock: [
    'warning',
    'Line starting with "-" inside a condition (missing ":"?) kept as raw Ink',
  ],
  stitchOutsideKnot: ['warning', 'Section header outside a scene kept as raw Ink'],
  unexpected: ['warning', 'Unexpected line kept as raw Ink'],
  internalError: ['error', 'Internal parser error; the whole file is kept as raw Ink'],
};

const TRIVIA_KINDS = new Set<string>(['blank', 'comment', 'blockComment', 'todo']);

const SEQUENCE_KEYWORDS = new Set([
  'stopping',
  'cycle',
  'shuffle',
  'once',
  'shuffle once',
  'shuffle stopping',
]);

/** Parses an Ink source into a lossless CST. Never throws. */
export function parse(src: string): ParseResult {
  try {
    return new Parser(src).parseDocument();
  } catch (e) {
    const ctx = newCtx(src);
    const children: CstNode[] = [];
    if (src.length > 0) {
      const raw = make<RawNode>(ctx, {
        kind: 'Raw',
        span: { start: 0, end: src.length },
        children: [],
        text: src,
        reason: 'internalError',
      });
      diag(ctx, 'error', `${RAW_INFO.internalError[1]} (${String(e)})`, raw.span, raw.id);
      children.push(raw);
    }
    const cst = make<DocumentNode>(ctx, {
      kind: 'Document',
      span: { start: 0, end: src.length },
      children,
      knots: [],
    });
    return { cst, diagnostics: ctx.diags, lines: [] };
  }
}

function spanOf(children: CstNode[], fallback: number) {
  const first = children[0];
  const last = children[children.length - 1];
  return first && last
    ? { start: first.span.start, end: last.span.end }
    : { start: fallback, end: fallback };
}

class Parser {
  private readonly ctx: Ctx;
  private readonly lines: LineToken[];

  constructor(private readonly src: string) {
    this.ctx = newCtx(src);
    this.lines = lex(src);
  }

  private line(i: number): LineToken {
    const l = this.lines[i];
    if (!l) throw new Error(`internal: no line ${i}`);
    return l;
  }

  parseDocument(): ParseResult {
    const { lines } = this;
    const children: CstNode[] = [];
    let i = 0;
    if (lines[0]?.kind === 'bom') {
      children.push(this.trivia(lines[0], 'bom'));
      i = 1;
    }
    let notes: NotesBlockNode | undefined;
    const notesFirst = lines.findIndex((l) => l.kind === 'notes');
    if (notesFirst >= 0) {
      for (; i < notesFirst; i++) children.push(this.buildLine(lines[i]!));
      while (i < lines.length && lines[i]!.kind === 'notes') i++;
      notes = this.notesBlock(notesFirst, i);
      children.push(notes);
    }
    let layoutFirst = lines.findIndex((l) => l.kind === 'layout');
    if (layoutFirst < 0) layoutFirst = lines.length;

    const headers: number[] = [];
    for (let k = i; k < layoutFirst; k++) {
      const kind = lines[k]!.kind;
      if (kind === 'knot' || kind === 'functionHeader') headers.push(k);
    }
    children.push(...this.parseItems(i, headers[0] ?? layoutFirst));

    const knots: KnotNode[] = [];
    headers.forEach((h, n) => {
      const end = headers[n + 1] ?? layoutFirst;
      if (lines[h]!.kind === 'knot') {
        const knot = this.knot(h, end);
        knots.push(knot);
        children.push(knot);
      } else {
        children.push(this.rawLines(h, end, 'function'));
      }
    });

    let layout: LayoutBlockNode | undefined;
    if (layoutFirst < lines.length) {
      let k = layoutFirst;
      while (k < lines.length && lines[k]!.kind === 'layout') k++;
      layout = this.layoutBlock(layoutFirst, k);
      children.push(layout);
      for (; k < lines.length; k++) children.push(this.buildLine(lines[k]!));
    }

    const cst = make<DocumentNode>(this.ctx, {
      kind: 'Document',
      span: { start: 0, end: this.src.length },
      children,
      knots,
      layout,
      notes,
    });
    return { cst, diagnostics: this.ctx.diags, lines };
  }

  // ─── Containers ────────────────────────────────────────────────────────────

  /** Parses lines [from, to) applying the weave nesting rule. */
  private parseItems(from: number, to: number): CstNode[] {
    const out: CstNode[] = [];
    const stack: ChoiceNode[] = [];
    const container = () => stack[stack.length - 1]?.children ?? out;
    const close = (depth: number) => {
      while (stack.length > 0 && stack[stack.length - 1]!.depth >= depth) {
        const n = stack.pop()!;
        n.span = spanOf(n.children, n.span.start);
      }
    };
    // Trivia after the last item of a container (e.g. a banner comment before the
    // next scene) stays at this level instead of joining the last open choice.
    let end = to;
    while (end > from && TRIVIA_KINDS.has(this.line(end - 1).kind)) end--;
    let i = from;
    while (i < end) {
      const line = this.line(i);
      if (line.kind === 'choice') {
        const head = this.choiceHead(line);
        close(head.depth);
        const node = make<ChoiceNode>(this.ctx, {
          kind: 'Choice',
          span: { ...head.span },
          children: [head],
          head,
          sticky: head.sticky,
          depth: head.depth,
        });
        container().push(node);
        stack.push(node);
        i++;
      } else if (line.kind === 'gather') {
        const g = this.gather(line);
        close(g.depth);
        container().push(g);
        i++;
      } else if (line.kind === 'condOpen' && line.closeLine !== undefined && line.closeLine < end) {
        container().push(this.condBlock(i, line.closeLine));
        i = line.closeLine + 1;
      } else if (line.kind === 'stitch') {
        container().push(this.rawLines(i, i + 1, 'stitchOutsideKnot'));
        i++;
      } else {
        container().push(this.buildLine(line));
        i++;
      }
    }
    close(0);
    for (; i < to; i++) out.push(this.buildLine(this.line(i)));
    return out;
  }

  private knot(h: number, end: number): KnotNode {
    const header = this.knotHeader(this.line(h));
    const stitchLines: number[] = [];
    for (let k = h + 1; k < end; k++) if (this.line(k).kind === 'stitch') stitchLines.push(k);
    const children: CstNode[] = [header, ...this.parseItems(h + 1, stitchLines[0] ?? end)];
    const stitches = stitchLines.map((s, n) => this.stitch(s, stitchLines[n + 1] ?? end));
    children.push(...stitches);
    return make<KnotNode>(this.ctx, {
      kind: 'Knot',
      span: spanOf(children, header.span.start),
      children,
      name: header.name,
      header,
      stitches,
    });
  }

  private stitch(s: number, end: number): StitchNode {
    const header = this.stitchHeader(this.line(s));
    const children: CstNode[] = [header, ...this.parseItems(s + 1, end)];
    return make<StitchNode>(this.ctx, {
      kind: 'Stitch',
      span: spanOf(children, header.span.start),
      children,
      name: header.name,
      header,
    });
  }

  private condBlock(i: number, j: number): CstNode {
    const openLine = this.line(i);
    const open = this.condOpen(openLine);
    const headerCond = open.headerCond;
    if (headerCond !== undefined && SEQUENCE_KEYWORDS.has(headerCond.replace(/\s+/g, ' '))) {
      return this.rawLines(i, j + 1, 'multilineSequence');
    }
    const heads: number[] = [];
    for (let k = i + 1; k < j; k++) {
      const l = this.line(k);
      if (l.kind === 'condBranch' && l.openLine === i) heads.push(k);
    }
    const branches: CondBranchNode[] = [];
    const firstEnd = heads[0] ?? j;
    if (headerCond !== undefined || firstEnd > i + 1) {
      const children = this.parseItems(i + 1, firstEnd);
      branches.push(
        make<CondBranchNode>(this.ctx, {
          kind: 'CondBranch',
          span: spanOf(children, openLine.eolEnd),
          children,
          implicit: true,
          isElse: false,
          condition: headerCond,
          conditionSpan: open.headerCondSpan,
        }),
      );
    }
    heads.forEach((h, n) => {
      const head = this.condBranchHead(this.line(h));
      const children: CstNode[] = [head, ...this.parseItems(h + 1, heads[n + 1] ?? j)];
      branches.push(
        make<CondBranchNode>(this.ctx, {
          kind: 'CondBranch',
          span: spanOf(children, head.span.start),
          children,
          implicit: false,
          isElse: head.isElse,
          condition: head.isElse ? undefined : head.condition,
          conditionSpan: head.isElse ? undefined : head.conditionSpan,
          head,
        }),
      );
    });
    const close = this.condClose(this.line(j));
    const children: CstNode[] = [open, ...branches, close];
    return make<CondBlockNode>(this.ctx, {
      kind: 'CondBlock',
      span: spanOf(children, open.span.start),
      children,
      open,
      close,
      branches,
      headerCond,
    });
  }

  private notesBlock(from: number, to: number): NotesBlockNode {
    const span = { start: this.line(from).start, end: this.line(to - 1).eolEnd };
    const text = this.src.slice(span.start, span.end);
    return make<NotesBlockNode>(this.ctx, {
      kind: 'NotesBlock',
      span,
      children: [],
      text,
      notes: decodeNotes(text),
    });
  }

  private layoutBlock(from: number, to: number): LayoutBlockNode {
    const entries: LayoutEntryNode[] = [];
    for (let k = from; k < to; k++) {
      const l = this.line(k);
      const s = skipWs(this.src, l.start, l.end) + 2; // after `//`
      const body = this.src.slice(s, l.end).trim();
      const m = /^@(\S+)\s*(.*)$/.exec(body);
      entries.push(
        make<LayoutEntryNode>(this.ctx, {
          kind: 'LayoutEntry',
          span: { start: l.start, end: l.eolEnd },
          children: [],
          text: this.src.slice(l.start, l.eolEnd),
          isHeader: k === from,
          directive: k === from || !m ? undefined : m[1],
          args: k === from || !m || !m[2] ? [] : m[2].split(/\s+/),
        }),
      );
    }
    return make<LayoutBlockNode>(this.ctx, {
      kind: 'LayoutBlock',
      span: spanOf(entries, this.line(from).start),
      children: entries,
      entries,
    });
  }

  // ─── Single lines ──────────────────────────────────────────────────────────

  private buildLine(line: LineToken): CstNode {
    switch (line.kind) {
      case 'blank':
        return this.trivia(line, 'blank');
      case 'comment':
        return this.trivia(line, 'comment');
      case 'blockComment':
        return this.trivia(line, 'blockComment');
      case 'todo':
        return this.trivia(line, 'todo');
      case 'raw':
        return this.rawLines(line.index, line.index + 1, line.rawReason ?? 'unexpected');
      case 'var':
      case 'const':
        return this.decl(line);
      case 'include':
        return this.include(line);
      case 'content':
        return this.contentLine(line);
      case 'tagOnly':
        return this.tagLine(line);
      case 'logic':
        return this.logicLine(line);
      case 'divert':
        return this.divertLine(line);
      default:
        return this.rawLines(line.index, line.index + 1, 'unexpected');
    }
  }

  private trivia(line: LineToken, trivia: TriviaKind): TriviaNode {
    return make<TriviaNode>(this.ctx, {
      kind: 'Trivia',
      span: { start: line.start, end: line.eolEnd },
      children: [],
      trivia,
      text: this.src.slice(line.start, line.eolEnd),
    });
  }

  private rawLines(from: number, to: number, reason: RawReason): RawNode {
    const start = this.line(from).start;
    const end = this.line(to - 1).eolEnd;
    const raw = make<RawNode>(this.ctx, {
      kind: 'Raw',
      span: { start, end },
      children: [],
      text: this.src.slice(start, end),
      reason,
    });
    const [severity, message] = RAW_INFO[reason];
    diag(this.ctx, severity, message, raw.span, raw.id);
    return raw;
  }

  /** Starts a line: a Seq positioned at the line start with the indent token. */
  private begin(line: LineToken): Seq {
    const seq = new Seq(this.ctx, line.start);
    if (line.indentEnd > line.start) seq.tok('indent', line.start, line.indentEnd);
    return seq;
  }

  private codeEnd(line: LineToken): number {
    return trimEndPos(this.src, line.indentEnd, line.codeEnd);
  }

  /** Pushes tokens for consecutive regex groups starting at `base`. Null role = skip. */
  private groups(seq: Seq, base: number, parts: Array<[TokRole | null, string | undefined]>) {
    let p = base;
    const spans: Array<{ start: number; end: number }> = [];
    for (const [role, text] of parts) {
      const t = text ?? '';
      if (role && t.length > 0) seq.tok(role, p, p + t.length);
      spans.push({ start: p, end: p + t.length });
      p += t.length;
    }
    return spans;
  }

  private decl(line: LineToken): VarDeclNode | ConstDeclNode | RawNode {
    const ce = this.codeEnd(line);
    const code = this.src.slice(line.indentEnd, ce);
    const m = /^(VAR|CONST)(\s+)(\w+)(\s*)(=)(\s*)(.*)$/.exec(code);
    if (!m) return this.rawLines(line.index, line.index + 1, 'invalidDecl');
    const seq = this.begin(line);
    const spans = this.groups(seq, line.indentEnd, [
      ['keyword', m[1]],
      [null, m[2]],
      ['name', m[3]],
      [null, m[4]],
      ['punct', m[5]],
      [null, m[6]],
      ['value', m[7]],
    ]);
    finishLine(seq, line);
    const nameSpan = spans[2]!;
    const valueSpan = spans[6]!;
    return make<VarDeclNode | ConstDeclNode>(this.ctx, {
      kind: m[1] === 'VAR' ? 'VarDecl' : 'ConstDecl',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      name: m[3]!,
      nameSpan,
      value: m[7]!,
      valueSpan,
    });
  }

  private include(line: LineToken): IncludeNode {
    const ce = this.codeEnd(line);
    const code = this.src.slice(line.indentEnd, ce);
    const m = /^(INCLUDE)(\s+)(.*)$/.exec(code)!;
    const seq = this.begin(line);
    const spans = this.groups(seq, line.indentEnd, [
      ['keyword', m[1]],
      [null, m[2]],
      ['value', m[3]],
    ]);
    finishLine(seq, line);
    return make<IncludeNode>(this.ctx, {
      kind: 'Include',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      path: m[3] ?? '',
      pathSpan: spans[2]!,
    });
  }

  private knotHeader(line: LineToken): KnotHeaderNode {
    const ce = this.codeEnd(line);
    const code = this.src.slice(line.indentEnd, ce);
    const m = /^(={2,})(\s*)(\w+)(\s*)(\(.*\))?(\s*)(=*)$/.exec(code)!;
    const seq = this.begin(line);
    const spans = this.groups(seq, line.indentEnd, [
      ['mark', m[1]],
      [null, m[2]],
      ['name', m[3]],
      [null, m[4]],
      ['params', m[5]],
      [null, m[6]],
      ['mark', m[7]],
    ]);
    finishLine(seq, line);
    return make<KnotHeaderNode>(this.ctx, {
      kind: 'KnotHeader',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      name: m[3]!,
      nameSpan: spans[2]!,
      hasParams: m[5] !== undefined,
    });
  }

  private stitchHeader(line: LineToken): StitchHeaderNode {
    const ce = this.codeEnd(line);
    const code = this.src.slice(line.indentEnd, ce);
    const m = /^(=)(\s*)(\w+)(\s*)(\(.*\))?$/.exec(code)!;
    const seq = this.begin(line);
    const spans = this.groups(seq, line.indentEnd, [
      ['mark', m[1]],
      [null, m[2]],
      ['name', m[3]],
      [null, m[4]],
      ['params', m[5]],
    ]);
    finishLine(seq, line);
    return make<StitchHeaderNode>(this.ctx, {
      kind: 'StitchHeader',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      name: m[3]!,
      nameSpan: spans[2]!,
      hasParams: m[5] !== undefined,
    });
  }

  private contentLine(line: LineToken): ContentLineNode {
    const seq = this.begin(line);
    const tail = parseTail(this.ctx, seq, line.indentEnd, line.codeEnd, 'content');
    const comment = finishLine(seq, line);
    return make<ContentLineNode>(this.ctx, {
      kind: 'ContentLine',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      inline: tail.inline,
      divert: tail.divert,
      rawDivert: tail.rawDivert,
      tags: tail.tags,
      comment,
    });
  }

  private tagLine(line: LineToken): TagLineNode {
    const seq = this.begin(line);
    const tags = parseTags(this.ctx, seq, line.indentEnd, this.codeEnd(line));
    const comment = finishLine(seq, line);
    return make<TagLineNode>(this.ctx, {
      kind: 'TagLine',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      tags,
      comment,
    });
  }

  private logicLine(line: LineToken): LogicLineNode {
    const ce = this.codeEnd(line);
    const seq = this.begin(line);
    seq.tok('mark', line.indentEnd, line.indentEnd + 1);
    const cs = skipWs(this.src, line.indentEnd + 1, ce);
    const code = this.src.slice(cs, ce);
    let assign: LogicLineNode['assign'];
    const inc = /^(\w+)(\s*)(\+\+|--)$/.exec(code);
    const set = inc ? null : /^(\w+)(\s*)(\+=|-=|=(?!=))(\s*)(.+)$/.exec(code);
    if (inc) {
      const spans = this.groups(seq, cs, [
        ['name', inc[1]],
        [null, inc[2]],
        ['mark', inc[3]],
      ]);
      assign = { name: inc[1]!, nameSpan: spans[0]!, op: inc[3] as AssignOp, opSpan: spans[2]! };
    } else if (set) {
      const spans = this.groups(seq, cs, [
        ['name', set[1]],
        [null, set[2]],
        ['mark', set[3]],
        [null, set[4]],
        ['expr', set[5]],
      ]);
      assign = {
        name: set[1]!,
        nameSpan: spans[0]!,
        op: set[3] as AssignOp,
        opSpan: spans[2]!,
        expr: set[5]!,
        exprSpan: spans[4]!,
      };
    } else if (ce > cs) {
      seq.tok('expr', cs, ce);
    }
    const comment = finishLine(seq, line);
    return make<LogicLineNode>(this.ctx, {
      kind: 'LogicLine',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      code,
      codeSpan: { start: cs, end: ce },
      assign,
      comment,
    });
  }

  private divertLine(line: LineToken): DivertLineNode | RawNode {
    const ce = this.codeEnd(line);
    const code = this.src.slice(line.indentEnd, ce);
    const m = /^(->)(\s*)([A-Za-z_]\w*(?:\.\w+)*)$/.exec(code);
    if (!m) {
      const reason: RawReason = /->\s*$/.test(code.slice(2)) ? 'tunnel' : 'invalidDivert';
      return this.rawLines(line.index, line.index + 1, reason);
    }
    const seq = this.begin(line);
    const spans = this.groups(seq, line.indentEnd, [
      ['mark', m[1]],
      [null, m[2]],
      ['name', m[3]],
    ]);
    const comment = finishLine(seq, line);
    return make<DivertLineNode>(this.ctx, {
      kind: 'DivertLine',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      target: m[3]!,
      targetSpan: spans[2]!,
      comment,
    });
  }

  /** `(name)` label at `p`, if present. */
  private label(seq: Seq, p: number, end: number) {
    const m = /^\((\s*)(\w+)\s*\)/.exec(this.src.slice(p, end));
    if (!m) return { p };
    seq.tok('label', p, p + m[0].length);
    const start = p + 1 + m[1]!.length;
    return {
      p: skipWs(this.src, p + m[0].length, end),
      labelName: m[2]!,
      labelNameSpan: { start, end: start + m[2]!.length },
    };
  }

  private gather(line: LineToken): GatherNode {
    const ce = this.codeEnd(line);
    const seq = this.begin(line);
    const code = this.src.slice(line.indentEnd, ce);
    const mk = /^-(?:\s*-(?!>))*/.exec(code)!;
    const markers = seq.tok('mark', line.indentEnd, line.indentEnd + mk[0].length);
    const depth = (mk[0].match(/-/g) ?? []).length;
    const lab = this.label(seq, skipWs(this.src, markers.span.end, ce), ce);
    const tail = parseTail(this.ctx, seq, lab.p, line.codeEnd, 'content');
    const comment = finishLine(seq, line);
    return make<GatherNode>(this.ctx, {
      kind: 'Gather',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      markers,
      depth,
      labelName: lab.labelName,
      labelNameSpan: lab.labelNameSpan,
      inline: tail.inline,
      divert: tail.divert,
      rawDivert: tail.rawDivert,
      tags: tail.tags,
      comment,
    });
  }

  private choiceHead(line: LineToken): ChoiceHeadNode {
    const { src } = this;
    const ce = this.codeEnd(line);
    const seq = this.begin(line);
    const code = src.slice(line.indentEnd, ce);
    const mk = /^[*+](?:\s*[*+])*/.exec(code)!;
    const markers = seq.tok('mark', line.indentEnd, line.indentEnd + mk[0].length);
    const depth = (mk[0].match(/[*+]/g) ?? []).length;
    const lab = this.label(seq, skipWs(src, markers.span.end, ce), ce);
    let p = lab.p;
    const conditions: ChoiceCondNode[] = [];
    while (p < ce && src[p] === '{') {
      const j = matchBrace(src, p, ce);
      if (j < 0) break;
      const es = skipWs(src, p + 1, j);
      const ee = trimEndPos(src, es, j);
      const cseq = new Seq(this.ctx, p);
      cseq.tok('punct', p, p + 1);
      if (ee > es) cseq.tok('expr', es, ee);
      cseq.tok('punct', j, j + 1);
      conditions.push(
        seq.push(
          make<ChoiceCondNode>(this.ctx, {
            kind: 'ChoiceCond',
            span: { start: p, end: j + 1 },
            children: cseq.nodes,
            expr: src.slice(es, ee),
            exprSpan: { start: es, end: ee },
          }),
        ),
      );
      p = skipWs(src, j + 1, ce);
    }
    const tail = parseTail(this.ctx, seq, p, line.codeEnd, 'choice');
    const comment = finishLine(seq, line);
    return make<ChoiceHeadNode>(this.ctx, {
      kind: 'ChoiceHead',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      markers,
      sticky: code[0] === '+',
      depth,
      labelName: lab.labelName,
      labelNameSpan: lab.labelNameSpan,
      conditions,
      text: tail.choiceText,
      labelStyle: tail.choiceText?.labelStyle ?? 'none',
      divert: tail.divert,
      rawDivert: tail.rawDivert,
      tags: tail.tags,
      comment,
    });
  }

  private condOpen(line: LineToken): CondOpenNode {
    const { src } = this;
    const ce = this.codeEnd(line);
    const seq = this.begin(line);
    seq.tok('punct', line.indentEnd, line.indentEnd + 1);
    const colon = findTopChar(src, line.indentEnd + 1, ce, ':', { strings: true, parens: true });
    let headerCond: string | undefined;
    let headerCondSpan: { start: number; end: number } | undefined;
    let tailFrom = line.indentEnd + 1;
    if (colon >= 0) {
      const cs = skipWs(src, line.indentEnd + 1, colon);
      const cEnd = trimEndPos(src, cs, colon);
      if (cEnd > cs) {
        seq.tok('expr', cs, cEnd);
        seq.tok('punct', colon, colon + 1);
        headerCond = src.slice(cs, cEnd);
        headerCondSpan = { start: cs, end: cEnd };
        tailFrom = colon + 1;
      }
    }
    const tail = parseTail(this.ctx, seq, tailFrom, line.codeEnd, 'content');
    const comment = finishLine(seq, line);
    return make<CondOpenNode>(this.ctx, {
      kind: 'CondOpen',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      headerCond,
      headerCondSpan,
      inline: tail.inline,
      divert: tail.divert,
      rawDivert: tail.rawDivert,
      tags: tail.tags,
      comment,
    });
  }

  private condBranchHead(line: LineToken): CondBranchHeadNode {
    const { src } = this;
    const ce = this.codeEnd(line);
    const seq = this.begin(line);
    seq.tok('mark', line.indentEnd, line.indentEnd + 1);
    let colon = findTopChar(src, line.indentEnd + 1, ce, ':', { strings: true, parens: true });
    if (colon < 0) colon = ce; // not reachable: the lexer requires a colon
    const cs = skipWs(src, line.indentEnd + 1, colon);
    const cEnd = trimEndPos(src, cs, colon);
    const condition = src.slice(cs, cEnd);
    const isElse = condition === 'else';
    if (cEnd > cs) seq.tok(isElse ? 'keyword' : 'expr', cs, cEnd);
    if (colon < ce) seq.tok('punct', colon, colon + 1);
    const tail = parseTail(this.ctx, seq, Math.min(colon + 1, ce), line.codeEnd, 'content');
    const comment = finishLine(seq, line);
    return make<CondBranchHeadNode>(this.ctx, {
      kind: 'CondBranchHead',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      isElse,
      condition,
      conditionSpan: { start: cs, end: cEnd },
      inline: tail.inline,
      divert: tail.divert,
      rawDivert: tail.rawDivert,
      tags: tail.tags,
      comment,
    });
  }

  private condClose(line: LineToken): CondCloseNode {
    const seq = this.begin(line);
    seq.tok('punct', line.indentEnd, line.indentEnd + 1);
    const comment = finishLine(seq, line);
    return make<CondCloseNode>(this.ctx, {
      kind: 'CondClose',
      span: { start: line.start, end: line.eolEnd },
      children: seq.nodes,
      comment,
    });
  }
}
