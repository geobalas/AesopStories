/**
 * Lexer: splits the source into physical lines (each keeping its terminator) and
 * gives every line exactly one kind (docs/INK_FORMAT.md §3).
 *
 * Concatenating `src.slice(line.start, line.eolEnd)` over all lines gives back the
 * source. A UTF-8 BOM becomes its own pseudo-line of kind `bom`.
 */
import type { RawReason } from './cst';
import { LAYOUT_HEADER, NOTES_HEADER } from './layoutHeader';
import { isBlank, matchBrace, scanLine, skipWs, trimEndPos, findTopChar } from './scan';

export type LineKind =
  | 'bom'
  | 'blockComment'
  | 'blank'
  | 'comment'
  | 'todo'
  | 'include'
  | 'var'
  | 'const'
  | 'functionHeader'
  | 'functionBody'
  | 'knot'
  | 'stitch'
  | 'choice'
  | 'gather'
  | 'condBranch'
  | 'logic'
  | 'divert'
  | 'condOpen'
  | 'condClose'
  | 'tagOnly'
  | 'content'
  | 'layout'
  | 'notes'
  | 'raw';

export interface LineToken {
  index: number;
  kind: LineKind;
  /** Offset of the first character of the line. */
  start: number;
  /** Offset just before the line terminator. */
  end: number;
  /** Offset just after the line terminator (== end for the last line without one). */
  eolEnd: number;
  /** Offset of the first non-whitespace character (== end for blank lines). */
  indentEnd: number;
  /** End of the code part: start of a trailing `//` comment, or `end`. */
  codeEnd: number;
  commentStart?: number;
  /** Number of multi-line `{` blocks open when this line starts. */
  blockLevel: number;
  /** For condOpen: index of the matching condClose line. */
  closeLine?: number;
  /** For condBranch/condClose: index of the condOpen line of the innermost block. */
  openLine?: number;
  rawReason?: RawReason;
}

const KNOT_RE = /^={2,}\s*(\w+)\s*(\(.*\))?\s*=*\s*$/;
const FUNCTION_RE = /^={2,}\s*function\b/;
const STITCH_RE = /^=\s*(\w+)\s*(\(.*\))?\s*$/;
const VAR_RE = /^VAR\s+\w+\s*=\s*\S/;
const CONST_RE = /^CONST\s+\w+\s*=\s*\S/;

export { KNOT_RE, STITCH_RE };

interface PhysLine {
  start: number;
  end: number;
  eolEnd: number;
  bom?: boolean;
}

export function splitPhysicalLines(src: string): PhysLine[] {
  const lines: PhysLine[] = [];
  let pos = 0;
  if (src.charCodeAt(0) === 0xfeff) {
    lines.push({ start: 0, end: 1, eolEnd: 1, bom: true });
    pos = 1;
  }
  while (pos < src.length) {
    const nl = src.indexOf('\n', pos);
    if (nl < 0) {
      lines.push({ start: pos, end: src.length, eolEnd: src.length });
      break;
    }
    const end = nl > pos && src[nl - 1] === '\r' ? nl - 1 : nl;
    lines.push({ start: pos, end, eolEnd: nl + 1 });
    pos = nl + 1;
  }
  return lines;
}

/**
 * Finds the layout block (docs/INK_FORMAT.md §5): the trailing run of `//` lines,
 * starting at the last exact header line in that run. Returns [first, last] line
 * indexes, or undefined.
 */
export function findLayoutBlock(src: string, lines: PhysLine[]): [number, number] | undefined {
  let k = lines.length - 1;
  while (k >= 0) {
    const l = lines[k]!;
    if (l.bom || !isBlank(src, l.start, l.end)) break;
    k--;
  }
  const last = k;
  let header = -1;
  while (k >= 0) {
    const l = lines[k]!;
    if (l.bom) break;
    const s = skipWs(src, l.start, l.end);
    if (!src.startsWith('//', s)) break;
    if (header < 0 && src.slice(s, trimEndPos(src, s, l.end)) === LAYOUT_HEADER) header = k;
    k--;
  }
  return header >= 0 ? [header, last] : undefined;
}

/**
 * Finds the notes block (docs/INK_FORMAT.md §5): a `//` run whose first line is
 * the exact notes header and is the first non-blank line of the file. It stops
 * at the first line that isn't a `//` comment, or at `stop` (the layout block).
 * Returns [first, last] line indexes, or undefined.
 */
export function findNotesBlock(
  src: string,
  lines: PhysLine[],
  stop = lines.length,
): [number, number] | undefined {
  let k = 0;
  while (k < stop && (lines[k]!.bom || isBlank(src, lines[k]!.start, lines[k]!.end))) k++;
  if (k >= stop) return undefined;
  const isHeader = (l: PhysLine) => {
    const s = skipWs(src, l.start, l.end);
    return src.slice(s, trimEndPos(src, s, l.end)) === NOTES_HEADER;
  };
  if (!isHeader(lines[k]!)) return undefined;
  const first = k;
  k++;
  while (k < stop && src.startsWith('//', skipWs(src, lines[k]!.start, lines[k]!.end))) k++;
  return [first, k - 1];
}

interface ClassifyResult {
  tokens: LineToken[];
  unclosed: number[];
}

function classify(
  src: string,
  phys: PhysLine[],
  layout: [number, number] | undefined,
  notes: [number, number] | undefined,
  forced: Set<number>,
): ClassifyResult {
  const tokens: LineToken[] = [];
  const unclosed: number[] = [];
  const stack: number[] = [];
  let inBlockComment = false;
  let inFunction = false;

  const resetBlocks = () => {
    unclosed.push(...stack);
    stack.length = 0;
  };

  for (let index = 0; index < phys.length; index++) {
    const p = phys[index]!;
    const indentEnd = skipWs(src, p.start, p.end);
    const tok: LineToken = {
      index,
      kind: 'content',
      start: p.start,
      end: p.end,
      eolEnd: p.eolEnd,
      indentEnd,
      codeEnd: p.end,
      blockLevel: stack.length,
    };
    tokens.push(tok);
    const raw = (reason: RawReason) => {
      tok.kind = 'raw';
      tok.rawReason = reason;
    };

    if (p.bom) {
      tok.kind = 'bom';
      continue;
    }
    if (notes && index >= notes[0] && index <= notes[1]) {
      tok.kind = 'notes';
      continue;
    }
    if (layout && index >= layout[0]) {
      tok.kind = index <= layout[1] ? 'layout' : 'blank';
      continue;
    }

    if (inBlockComment) {
      tok.kind = 'blockComment';
      const close = src.indexOf('*/', p.start);
      if (close >= 0 && close + 2 <= p.end) {
        inBlockComment = false;
        if (!isBlank(src, close + 2, p.end)) raw('inlineBlockComment');
      }
      continue;
    }

    if (indentEnd === p.end) {
      tok.kind = 'blank';
      continue;
    }

    if (src.startsWith('//', indentEnd)) {
      tok.kind = 'comment';
      continue;
    }
    if (src.startsWith('/*', indentEnd)) {
      tok.kind = 'blockComment';
      const close = src.indexOf('*/', indentEnd + 2);
      if (close < 0 || close + 2 > p.end) inBlockComment = true;
      else if (!isBlank(src, close + 2, p.end)) raw('inlineBlockComment');
      continue;
    }

    const scan = scanLine(src, indentEnd, p.end);
    if (scan.blockCommentStart !== undefined) {
      raw('inlineBlockComment');
      if (scan.blockCommentEnd === undefined) inBlockComment = true;
      continue;
    }
    if (scan.commentStart !== undefined) {
      tok.codeEnd = scan.commentStart;
      tok.commentStart = scan.commentStart;
    }
    const codeEnd = trimEndPos(src, indentEnd, tok.codeEnd);
    const code = src.slice(indentEnd, codeEnd);

    if (code.startsWith('TODO:')) {
      tok.kind = 'todo';
      continue;
    }

    if (code.startsWith('==')) {
      if (FUNCTION_RE.test(code)) {
        resetBlocks();
        inFunction = true;
        tok.kind = 'functionHeader';
        tok.blockLevel = 0;
        continue;
      }
      if (KNOT_RE.test(code)) {
        resetBlocks();
        inFunction = false;
        tok.kind = 'knot';
        tok.blockLevel = 0;
        continue;
      }
      if (inFunction) tok.kind = 'functionBody';
      else raw('invalidHeader');
      continue;
    }
    if (inFunction) {
      tok.kind = 'functionBody';
      continue;
    }
    if (code.startsWith('=')) {
      if (STITCH_RE.test(code)) {
        resetBlocks();
        tok.kind = 'stitch';
        tok.blockLevel = 0;
      } else raw('invalidHeader');
      continue;
    }

    if (/^INCLUDE\s/.test(code)) {
      tok.kind = 'include';
      continue;
    }
    if (/^VAR\s/.test(code)) {
      if (VAR_RE.test(code)) tok.kind = 'var';
      else raw('invalidDecl');
      continue;
    }
    if (/^CONST\s/.test(code)) {
      if (CONST_RE.test(code)) tok.kind = 'const';
      else raw('invalidDecl');
      continue;
    }
    if (/^LIST\s/.test(code)) {
      raw('list');
      continue;
    }
    if (/^EXTERNAL\s/.test(code)) {
      raw('external');
      continue;
    }

    const balanced = scan.net === 0 && scan.minDepth >= 0;

    const c0 = code[0];
    if (c0 === '*' || c0 === '+') {
      if (balanced) tok.kind = 'choice';
      else raw('unbalancedBraces');
      continue;
    }
    if (c0 === '-' && code[1] !== '>') {
      if (!balanced) raw('unbalancedBraces');
      else if (stack.length === 0) tok.kind = 'gather';
      else if (
        findTopChar(src, indentEnd + 1, codeEnd, ':', { strings: true, parens: true }) >= 0
      ) {
        tok.kind = 'condBranch';
        tok.openLine = stack[stack.length - 1];
      } else raw('dashInBlock');
      continue;
    }
    if (c0 === '~') {
      tok.kind = 'logic';
      continue;
    }
    if (code.startsWith('->')) {
      if (code.startsWith('->->')) raw('tunnel');
      else tok.kind = 'divert';
      continue;
    }
    if (code.startsWith('<-')) {
      raw('thread');
      continue;
    }
    if (code === '}') {
      if (stack.length > 0) {
        const open = stack.pop()!;
        tok.kind = 'condClose';
        tok.openLine = open;
        tokens[open]!.closeLine = index;
      } else raw('strayClose');
      continue;
    }
    if (
      c0 === '{' &&
      scan.net === 1 &&
      scan.minDepth >= 0 &&
      matchBrace(src, indentEnd, codeEnd) < 0
    ) {
      if (forced.has(index)) raw('unclosedBlock');
      else {
        tok.kind = 'condOpen';
        stack.push(index);
      }
      continue;
    }
    if (!balanced) {
      raw('unbalancedBraces');
      continue;
    }
    tok.kind = c0 === '#' ? 'tagOnly' : 'content';
  }
  resetBlocks();
  return { tokens, unclosed };
}

/** Lexes a whole source. Never throws. */
export function lex(src: string): LineToken[] {
  const phys = splitPhysicalLines(src);
  const layout = findLayoutBlock(src, phys);
  const notes = findNotesBlock(src, phys, layout?.[0]);
  const forced = new Set<number>();
  // Unclosed `{` blocks are turned into raw lines and the file is re-lexed, so
  // the lines after them get their normal kinds. Each pass forces at least one
  // more line, so this terminates; usually it takes one pass.
  for (;;) {
    const { tokens, unclosed } = classify(src, phys, layout, notes, forced);
    if (unclosed.length === 0) return tokens;
    for (const i of unclosed) forced.add(i);
  }
}
