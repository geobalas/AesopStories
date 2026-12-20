/**
 * Cycles and sequences (`{&a|b}`, `{~a|b}`, `{!a|b}`, `{a|b}`): edit the
 * variants and the kind. Only sequences whose variants are plain text are
 * edited here; others are left to the raw Ink editor.
 */
import type { NodeId, SequenceNode, SequenceType } from '../../syntax';
import { escapeText, unescapeText } from '../format';
import type { EditContext } from './context';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

export const SEQUENCE_PREFIX: Record<SequenceType, string> = {
  stopping: '',
  cycle: '&',
  shuffle: '~',
  once: '!',
};

/** The variants as plain text, or undefined when a variant holds more than text. */
export function sequenceVariants(seq: SequenceNode): string[] | undefined {
  const out: string[] = [];
  for (const b of seq.branches) {
    if (b.divert || b.inline.some((n) => n.kind !== 'Text')) return undefined;
    out.push(unescapeText(b.inline.map((n) => (n.kind === 'Text' ? n.text : '')).join('')));
  }
  return out;
}

/** One variant as Ink: escaped, plus `|` and `:`, and the kind marks at the start. */
function variantInk(text: string, first: boolean, prefixed: boolean): string {
  let s = escapeText(text).replace(/[|:]/g, (c) => `\\${c}`);
  if (first && !prefixed) s = s.replace(/^([&~!])/, '\\$1');
  return s;
}

export function setVariants(
  ctx: EditContext,
  seqId: NodeId,
  variants: readonly string[],
  seqType?: SequenceType,
): OpResult {
  const seq = ctx.node(seqId);
  if (seq?.kind !== 'Sequence' || variants.length === 0) return NONE;
  if (!sequenceVariants(seq)) return NONE;
  const type = seqType ?? seq.seqType;
  const prefix = SEQUENCE_PREFIX[type];
  const body = variants.map((v, i) => variantInk(v, i === 0, prefix !== '')).join('|');
  return { patches: [{ file: 'ink', ...seq.span, text: `{${prefix}${body}}` }] };
}
