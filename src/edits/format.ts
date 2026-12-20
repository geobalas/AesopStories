/**
 * Formatting conventions detected from the file, and text escaping
 * (docs/INK_FORMAT.md §6). Generated Ink follows the file's own style.
 */
import { walk, type CstNode, type DocumentNode, type TokNode } from '../syntax';

/** The most common line terminator in the text (LF when there is none, or on a tie). */
export function detectEol(text: string): '\n' | '\r\n' {
  let crlf = 0;
  let lf = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    if (i > 0 && text.charCodeAt(i - 1) === 13) crlf++;
    else lf++;
  }
  return crlf > lf ? '\r\n' : '\n';
}

/** Length of the line terminator at the end of `line` (0, 1 or 2). */
export function eolLength(line: string): number {
  if (line.endsWith('\r\n')) return 2;
  return line.endsWith('\n') || line.endsWith('\r') ? 1 : 0;
}

export const DEFAULT_INDENT = '    ';

/** The leading whitespace of the line that contains `offset`. */
export function indentAt(src: string, offset: number): string {
  const start = lineStart(src, offset);
  return /^[ \t]*/.exec(src.slice(start, start + 200))![0];
}

/** Offset of the start of the line that contains `offset`. */
export function lineStart(src: string, offset: number): number {
  const i = src.lastIndexOf('\n', offset - 1);
  return i + 1;
}

function mostCommon(counts: Map<string, number>, fallback: string): string {
  let best = fallback;
  let n = 0;
  for (const [k, c] of counts) {
    if (c > n) {
      best = k;
      n = c;
    }
  }
  return best;
}

/**
 * The indent unit: the most common step of leading whitespace from a choice or
 * condition line to the lines inside it (4 spaces by default).
 */
export function detectIndentUnit(src: string, doc: DocumentNode): string {
  const counts = new Map<string, number>();
  const step = (outer: number, inner: number) => {
    const a = indentAt(src, outer);
    const b = indentAt(src, inner);
    if (b.length > a.length && b.startsWith(a)) {
      const s = b.slice(a.length);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  };
  walk(doc, (n) => {
    if (n.kind === 'Choice') {
      const first = n.children.find((c) => c !== n.head && isLine(c));
      if (first) step(n.span.start, first.span.start);
    } else if (n.kind === 'CondBlock') {
      for (const b of n.branches) {
        const first = b.children.find((c) => c.kind !== 'CondBranchHead' && isLine(c));
        if (first) step(n.span.start, first.span.start);
      }
    }
  });
  return mostCommon(counts, DEFAULT_INDENT);
}

const isLine = (n: CstNode) => n.kind !== 'Trivia' && n.kind !== 'Tok';

/** How tags are written: whitespace before `#` (after content) and after it. */
export interface TagStyle {
  before: string;
  after: string;
}

export const DEFAULT_TAG_STYLE: TagStyle = { before: ' ', after: ' ' };

/** The file's most common tag spacing (` # ` by default). */
export function detectTagStyle(src: string, doc: DocumentNode): TagStyle {
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  walk(doc, (n) => {
    if (n.kind !== 'Tag') return;
    const mark = n.children[0] as TokNode | undefined;
    const next = n.children[1] as TokNode | undefined;
    const a = next?.role === 'ws' ? next.text : '';
    after.set(a, (after.get(a) ?? 0) + 1);
    const ls = lineStart(src, n.span.start);
    const pre = src.slice(ls, n.span.start);
    if (pre.trim() !== '' && mark) {
      const b = /[ \t]*$/.exec(pre)![0];
      before.set(b, (before.get(b) ?? 0) + 1);
    }
  });
  return {
    before: mostCommon(before, DEFAULT_TAG_STYLE.before) || ' ',
    after: mostCommon(after, DEFAULT_TAG_STYLE.after),
  };
}

/** `body` written as a tag after content, in the file's style. */
export const tagText = (style: TagStyle, body: string) => `${style.before}#${style.after}${body}`;

const LINE_START_KEYWORDS = /^(VAR|CONST|INCLUDE|LIST|EXTERNAL|TODO:)(\s|$)/;

/**
 * Escapes writer text so Ink reads it back as the same plain text: `\`, `#`,
 * `{`, `}` (and `[`, `]` in reply labels), a leading marker
 * character or keyword, `//`, `->`, `<-` and `<>`. Line breaks become spaces.
 */
export function escapeText(text: string, opts: { label?: boolean } = {}): string {
  let s = text.replace(/\r\n|\r|\n/g, ' ');
  s = s.replace(/[\\#{}]/g, (c) => `\\${c}`);
  if (opts.label) s = s.replace(/[[\]]/g, (c) => `\\${c}`);
  s = s.replace(/\/\//g, '/\\/');
  s = s.replace(/->/g, '-\\>');
  s = s.replace(/<-/g, '<\\-');
  s = s.replace(/<>/g, '<\\>');
  const lead = /^\s*/.exec(s)![0];
  const rest = s.slice(lead.length);
  if (/^[*+\-=~]/.test(rest) || LINE_START_KEYWORDS.test(rest)) s = `${lead}\\${rest}`;
  return s;
}

/** Inverse of escapeText for display: `\x` → `x`. */
export const unescapeText = (s: string) => s.replace(/\\(.)/g, '$1');
