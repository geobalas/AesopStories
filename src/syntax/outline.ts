/**
 * Compact, human-readable outline of a CST: one structural node per line,
 * `Kind @line: summary`, indented by nesting. Used for golden tests.
 * Tokens and inline nodes are folded into their line's summary.
 */
import type {
  ChoiceHeadNode,
  CstNode,
  InlineDivertNode,
  InlineNode,
  InlineRawNode,
  SeqBranchNode,
  TagNode,
  TokNode,
} from './cst';
import { lineOf, lineStarts } from './spans';

const MAX_TEXT = 40;

function clip(s: string, max = MAX_TEXT): string {
  const flat = s.replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function inlineSummary(nodes: InlineNode[]): string {
  return nodes
    .map((n) => {
      switch (n.kind) {
        case 'Text':
          return JSON.stringify(clip(n.text));
        case 'Glue':
          return '<>';
        case 'Interp':
          return `{${n.name}}`;
        case 'Sequence': {
          const mark = { stopping: '', cycle: '&', shuffle: '~', once: '!' }[n.seqType];
          return `{${mark}${n.branches.map(branchSummary).join('|')}}`;
        }
        case 'InlineCond':
          return `{${clip(n.condition)}: ${n.branches.map(branchSummary).join('|')}}`;
        case 'InlineRaw':
          return `raw⟨${clip(n.text)}⟩`;
      }
    })
    .join(' ');
}

function branchSummary(b: SeqBranchNode): string {
  const parts = [inlineSummary(b.inline)];
  if (b.divert) parts.push(`-> ${b.divert.target}`);
  return parts.filter(Boolean).join(' ') || '∅';
}

function tailSummary(t: {
  inline?: InlineNode[];
  divert?: InlineDivertNode;
  rawDivert?: InlineRawNode;
  tags: TagNode[];
  comment?: TokNode;
}): string {
  const parts: string[] = [];
  if (t.inline && t.inline.length > 0) parts.push(inlineSummary(t.inline));
  if (t.divert) parts.push(`-> ${t.divert.target}`);
  if (t.rawDivert) parts.push(`raw⟨${clip(t.rawDivert.text)}⟩`);
  for (const tag of t.tags) parts.push(`#${tag.text.replace(/\s+/g, ' ')}`);
  if (t.comment) parts.push('//…');
  return parts.join(' ');
}

function choiceSummary(h: ChoiceHeadNode): string {
  const parts = [h.markers.text.replace(/\s+/g, '')];
  if (h.labelName) parts.push(`(${h.labelName})`);
  for (const c of h.conditions) parts.push(`{${clip(c.expr)}}`);
  const t = h.text;
  if (t) {
    if (t.labelStyle === 'bracketed') parts.push(`[${inlineSummary(t.bracketed ?? [])}]`);
    else if (t.labelStyle === 'plain') parts.push(`plain ${inlineSummary(t.before)}`);
    else {
      const mixed = [
        'mixed',
        inlineSummary(t.before),
        `[${inlineSummary(t.bracketed ?? [])}]`,
        inlineSummary(t.after),
      ];
      parts.push(mixed.filter(Boolean).join(' '));
    }
  }
  const tail = tailSummary({ ...h, inline: [] });
  if (tail) parts.push(tail);
  return parts.join(' ');
}

function summary(n: CstNode, src: string): string | undefined {
  switch (n.kind) {
    case 'Document':
      return '';
    case 'Trivia':
      return n.trivia === 'comment' || n.trivia === 'todo'
        ? `${n.trivia} ${JSON.stringify(clip(n.text.trim()))}`
        : n.trivia;
    case 'Raw':
      return `${n.reason} ${JSON.stringify(clip(n.text.split(/\r?\n/)[0]!.trim()))}`;
    case 'VarDecl':
    case 'ConstDecl':
      return `${n.name} = ${clip(n.value)}`;
    case 'Include':
      return n.path;
    case 'Knot':
      return n.name + (n.header.hasParams ? ' (params)' : '');
    case 'Stitch':
      return n.name + (n.header.hasParams ? ' (params)' : '');
    case 'ContentLine':
    case 'TagLine':
      return tailSummary(n);
    case 'Choice':
      return choiceSummary(n.head);
    case 'Gather': {
      const parts = [n.markers.text.replace(/\s+/g, '')];
      if (n.labelName) parts.push(`(${n.labelName})`);
      const tail = tailSummary(n);
      if (tail) parts.push(tail);
      return parts.join(' ');
    }
    case 'LogicLine':
      return n.assign
        ? `set ${n.assign.name} ${n.assign.op}${n.assign.expr !== undefined ? ` ${clip(n.assign.expr)}` : ''}`
        : `code ${clip(n.code)}`;
    case 'DivertLine':
      return `-> ${n.target}`;
    case 'CondBlock': {
      const head = n.headerCond !== undefined ? `{${clip(n.headerCond)}:}` : '{multi}';
      const tail = tailSummary(n.open);
      return tail ? `${head} ${tail}` : head;
    }
    case 'CondBranch': {
      let s = n.implicit
        ? `implicit${n.condition !== undefined ? ` ${clip(n.condition)}` : ''}`
        : n.isElse
          ? 'else'
          : `- ${clip(n.condition ?? '')}`;
      if (n.head) {
        const tail = tailSummary(n.head);
        if (tail) s += ` ${tail}`;
      }
      if (n.span.start === n.span.end) s += ' (empty)';
      return s;
    }
    case 'LayoutBlock':
      return `${n.entries.length} lines`;
    case 'NotesBlock':
      return `${n.notes === '' ? 0 : n.notes.split('\n').length} note lines`;
    case 'LayoutEntry':
      return n.isHeader
        ? 'header'
        : n.directive !== undefined
          ? `@${n.directive}${n.args.length ? ` ${n.args.join(' ')}` : ''}`
          : `comment ${JSON.stringify(clip(src.slice(n.span.start, n.span.end).trim()))}`;
    default:
      return undefined; // tokens, headers, inline nodes: folded into the parent line
  }
}

export function cstOutline(root: CstNode, src: string): string {
  const starts = lineStarts(src);
  const out: string[] = [];
  const rec = (n: CstNode, depth: number) => {
    const s = summary(n, src);
    if (s === undefined) return;
    let where = '';
    if (n.kind !== 'Document') {
      const a = lineOf(starts, n.span.start);
      const lastChar = Math.max(n.span.start, n.span.end - 1);
      const b = lineOf(starts, lastChar);
      // Trailing line terminators shouldn't count as the next line.
      where = a === b || n.span.end === n.span.start ? ` @${a}` : ` @${a}-${b}`;
    }
    out.push(`${'  '.repeat(depth)}${n.kind}${where}${s ? `: ${s}` : ''}`);
    for (const c of n.children) rec(c, depth + 1);
  };
  rec(root, 0);
  return out.join('\n') + '\n';
}
