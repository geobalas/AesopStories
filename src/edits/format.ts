/**
 * Formatting conventions detected from the file (docs/INK_FORMAT.md §6).
 * Stage 4 needs only the line ending; indentation and tag style come in stage 6.
 */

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
