/**
 * Story notes (docs/PLAN.md stage 10): `setNotes` creates, replaces or removes
 * the notes block at the top of story.ink.
 */
import { encodeNotes } from '../../syntax';
import type { EditContext } from './context';
import type { OpResult } from './messages';

/**
 * Empty text removes the block together with the blank line after it. Other text
 * replaces the block, or creates it after a BOM, followed by one blank line.
 */
export function setNotes(ctx: EditContext, text: string): OpResult {
  const block = ctx.doc.notes;
  if (!block) {
    if (text === '') return { patches: [] };
    const at = ctx.src.charCodeAt(0) === 0xfeff ? 1 : 0;
    const rest = ctx.src.length > at;
    const body = encodeNotes(text, ctx.eol) + (rest ? ctx.eol : '');
    return { patches: [{ file: 'ink', start: at, end: at, text: body }] };
  }
  if (block.notes === text && text !== '') return { patches: [] };
  const { start, end } = block.span;
  if (text === '') {
    const blank = /^[ \t]*\r?\n/.exec(ctx.src.slice(end));
    return { patches: [{ file: 'ink', start, end: end + (blank?.[0].length ?? 0), text: '' }] };
  }
  let body = encodeNotes(text, ctx.eol);
  if (!/\n$/.test(block.text)) body = body.slice(0, -ctx.eol.length);
  return { patches: [{ file: 'ink', start, end, text: body }] };
}
