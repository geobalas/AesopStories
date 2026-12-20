/**
 * Story notes (docs/INK_FORMAT.md §5): free text kept as `//` comments at the
 * top of story.ink, under an exact header line.
 */
import { NOTES_HEADER } from './layoutHeader';

/** The notes text of a block's source text (header line first). */
export function decodeNotes(block: string): string {
  const lines = block.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines
    .slice(1)
    .map((l) => {
      const s = l.replace(/^[ \t]*\/\//, '');
      return s.startsWith(' ') ? s.slice(1) : s;
    })
    .join('\n');
}

/** The block text for some notes: the header, then `// line` or `//` per line, each ending with `eol`. */
export function encodeNotes(text: string, eol: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  if (text === '') lines.length = 0;
  return [NOTES_HEADER, ...lines.map((l) => (l === '' ? '//' : `// ${l}`))]
    .map((l) => l + eol)
    .join('');
}
