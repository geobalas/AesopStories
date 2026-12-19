/**
 * Character-level scanning helpers shared by the lexer and the inline parser.
 * All functions take absolute offsets into `src` and never throw.
 *
 * Rules (kept identical everywhere so the lexer and parser agree):
 * - `\` escapes the next character.
 * - Inside `{…}`, `"` starts/ends a string literal; braces inside strings don't count.
 * - Outside braces, quotes are ordinary text.
 */

export function isWs(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v' || ch === ' ';
}

export function skipWs(src: string, i: number, end: number): number {
  while (i < end && isWs(src[i])) i++;
  return i;
}

export function trimEndPos(src: string, start: number, end: number): number {
  while (end > start && isWs(src[end - 1])) end--;
  return end;
}

export function isBlank(src: string, start: number, end: number): boolean {
  return skipWs(src, start, end) === end;
}

/**
 * Given `src[open] === '{'`, returns the index of the matching `}` before `end`,
 * or -1 if it isn't closed.
 */
export function matchBrace(src: string, open: number, end: number): number {
  let depth = 0;
  let inString = false;
  for (let i = open; i < end; i++) {
    const c = src[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inString) {
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"' && depth > 0) inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export interface FindOptions {
  /** Track `"…"` strings at top level too (for expressions). */
  strings?: boolean;
  /** Skip over balanced `(…)`. */
  parens?: boolean;
}

/**
 * Returns the first index in [from, to) where `test` is true, at brace depth 0,
 * outside escapes (and strings/parens if requested). Returns -1 if none, or if an
 * unclosed `{` is reached first.
 */
export function findTop(
  src: string,
  from: number,
  to: number,
  test: (i: number) => boolean,
  opts: FindOptions = {},
): number {
  let parens = 0;
  let inString = false;
  for (let i = from; i < to; i++) {
    const c = src[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inString) {
      if (c === '"') inString = false;
      continue;
    }
    if (opts.strings && c === '"') {
      inString = true;
      continue;
    }
    if (c === '{') {
      const j = matchBrace(src, i, to);
      if (j < 0) return -1;
      i = j;
      continue;
    }
    if (opts.parens) {
      if (c === '(') {
        parens++;
        continue;
      }
      if (c === ')' && parens > 0) {
        parens--;
        continue;
      }
      if (parens > 0) continue;
    }
    if (test(i)) return i;
  }
  return -1;
}

export function findTopChar(
  src: string,
  from: number,
  to: number,
  ch: string,
  opts?: FindOptions,
): number {
  return findTop(src, from, to, (i) => src[i] === ch, opts);
}

export function findTopArrow(src: string, from: number, to: number): number {
  return findTop(src, from, to, (i) => src[i] === '-' && src[i + 1] === '>');
}

/**
 * Splits [from, to) on top-level occurrences of `ch` (outside braces/escapes).
 * Returns the segment boundaries as [start, end) pairs.
 */
export function splitTop(
  src: string,
  from: number,
  to: number,
  ch: string,
): Array<[number, number]> {
  const parts: Array<[number, number]> = [];
  let start = from;
  let i = from;
  for (;;) {
    const j = findTopChar(src, i, to, ch);
    if (j < 0) break;
    parts.push([start, j]);
    start = j + 1;
    i = j + 1;
  }
  parts.push([start, to]);
  return parts;
}

export interface LineScan {
  /** Offset of a trailing `//` comment, if any. */
  commentStart?: number;
  /** Offset of a `/*` that isn't at the start of the line. */
  blockCommentStart?: number;
  /** For a `/*`: whether it is closed on this line, and where the close ends. */
  blockCommentEnd?: number;
  /** Net `{` minus `}` before the comment. */
  net: number;
  /** Lowest running brace depth (negative means a `}` came before its `{`). */
  minDepth: number;
}

/** Scans one line's code: brace balance and where a comment starts. */
export function scanLine(src: string, start: number, end: number): LineScan {
  let depth = 0;
  let minDepth = 0;
  let inString = false;
  for (let i = start; i < end; i++) {
    const c = src[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inString) {
      if (c === '"') inString = false;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      return { commentStart: i, net: depth, minDepth };
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      return {
        blockCommentStart: i,
        blockCommentEnd: close >= 0 && close + 2 <= end ? close + 2 : undefined,
        net: depth,
        minDepth,
      };
    }
    if (c === '"' && depth > 0) inString = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth < minDepth) minDepth = depth;
    }
  }
  return { net: depth, minDepth };
}
