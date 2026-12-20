/**
 * Tag ops (CLAUDE.md §6.6 "Tags"): add, change, remove. Tags are written in
 * TAG_SPECS order (`from` first); unknown tags go last and are edited as raw
 * text. A known tag kind that's already on the line is changed, not repeated.
 */
import { TAG_SPECS } from '../../format/contract';
import type { CstNode, NodeId, TagNode } from '../../syntax';
import type { TextPatch } from '../patch';
import { EditContext, tail } from './context';

interface Result {
  patches: TextPatch[];
  select?: number;
}

const ORDER = new Map(TAG_SPECS.map((s, i) => [s.name, i]));
const nameOf = (body: string) => body.split(':')[0]!.trim();
const rank = (body: string) => ORDER.get(nameOf(body)) ?? TAG_SPECS.length;

/** Tag bodies in writing order (stable for equal ranks). */
export function orderTags(bodies: readonly string[]): string[] {
  return bodies
    .map((b, i) => ({ b: b.trim(), i }))
    .filter((x) => x.b !== '')
    .sort((x, y) => rank(x.b) - rank(y.b) || x.i - y.i)
    .map((x) => x.b);
}

/** Escapes `#` in a tag body so it doesn't start another tag. */
const clean = (body: string) =>
  body
    .replace(/\r\n|\r|\n/g, ' ')
    .trim()
    .replace(/(?<!\\)#/g, '\\#');

function lineOfTag(ctx: EditContext, tagId: NodeId): { tag: TagNode; line: CstNode } | undefined {
  const tag = ctx.node(tagId);
  if (tag?.kind !== 'Tag') return undefined;
  const line = ctx.parent(tag.id);
  if (!line) return undefined;
  return { tag, line };
}

/** Adds a tag to a message or tag-only line (`body` like `delay:5m`). */
export function addTagPatches(ctx: EditContext, cstId: NodeId, body: string): Result {
  const n = ctx.node(cstId);
  if (!n || !['ContentLine', 'TagLine', 'Gather', 'ChoiceHead'].includes(n.kind)) {
    return { patches: [] };
  }
  const value = clean(body);
  if (!value) return { patches: [] };
  const { inline, tags, divert } =
    n.kind === 'ChoiceHead'
      ? { inline: [], tags: n.tags, divert: n.divert ?? n.rawDivert }
      : tail(n);
  const name = nameOf(value);
  if (ORDER.has(name)) {
    const same = tags.find((t) => nameOf(t.text) === name);
    if (same) return setTagPatches(ctx, same.id, value);
  }
  const st = ctx.tagStyle;
  const r = rank(value);
  const later = tags.find((t) => rank(t.text) > r);
  if (later) {
    // In front of the first tag that sorts after it.
    const lead = later === tags[0] && n.kind === 'TagLine';
    const text = `#${st.after}${value}${lead ? ' ' : st.before}`;
    return {
      patches: [{ file: 'ink', start: later.span.start, end: later.span.start, text }],
      select: n.span.start,
    };
  }
  const prev =
    tags.at(-1) ??
    divert ??
    inline.at(-1) ??
    (n.kind === 'ChoiceHead' ? (n.text ?? n.markers) : undefined);
  if (!prev) return { patches: [] };
  const at = prev.span.end;
  return {
    patches: [{ file: 'ink', start: at, end: at, text: `${st.before}#${st.after}${value}` }],
    select: n.span.start,
  };
}

/** Replaces a tag's body. An empty body removes the tag. */
export function setTagPatches(ctx: EditContext, tagId: NodeId, body: string): Result {
  const found = lineOfTag(ctx, tagId);
  if (!found) return { patches: [] };
  const value = clean(body);
  if (!value) return removeTagPatches(ctx, tagId);
  const { tag } = found;
  if (tag.text === value) return { patches: [] };
  return {
    patches: [{ file: 'ink', start: tag.textSpan.start, end: tag.textSpan.end, text: value }],
  };
}

/**
 * Removes a tag and the space in front of it. Removing the only tag of a
 * tag-only line deletes the line.
 */
export function removeTagPatches(ctx: EditContext, tagId: NodeId): Result {
  const found = lineOfTag(ctx, tagId);
  if (!found) return { patches: [] };
  const { tag, line } = found;
  const tags = line.kind === 'ChoiceHead' ? line.tags : tail(line).tags;
  const i = tags.indexOf(tag);
  if (line.kind === 'TagLine') {
    if (tags.length === 1) return { patches: [ctx.deleteLines(line)] };
    if (i === 0) {
      // First on the line: remove up to the next tag, keeping the indentation.
      return {
        patches: [{ file: 'ink', start: tag.span.start, end: tags[1]!.span.start, text: '' }],
      };
    }
  }
  let start = tag.span.start;
  while (start > line.span.start && /[ \t]/.test(ctx.src[start - 1]!)) start--;
  return { patches: [{ file: 'ink', start, end: tag.span.end, text: '' }] };
}
