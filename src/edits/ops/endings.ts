/**
 * endings.json ops (CLAUDE.md §6.6): add, edit title/body, rename id (also
 * every `# ending:` tag), delete (refused while a tag uses it). Patches keep
 * the file's own style; unreadable JSON refuses every op.
 */
import { CONTACT_ID_RE } from '../../format/contract';
import { detectEol } from '../format';
import { appendEntry, removeEntry, scanJson, styleOf, writeValue, type JsonValue } from '../json';
import type { TextPatch } from '../patch';
import { nameFromId, setMember, tagRefs, type Obj } from './characters';
import { tail, type EditContext } from './context';
import { addItem, canAddItem, type ItemAnchor, type OpResult } from './messages';
import { addTagPatches, setTagPatches } from './tags';
import type { ChoiceNode, CstNode, DivertLineNode, NodeId, TagNode } from '../../syntax';

const NONE: OpResult = { patches: [] };

/** Ending ids follow the same rule as contact ids (they're written in tags). */
export const isEndingId = (id: string) => CONTACT_ID_RE.test(id);

function root(text: string): Obj | 'empty' | undefined {
  if (text.trim() === '') return 'empty';
  const v = scanJson(text);
  return v?.t === 'object' ? v : undefined;
}

const memberIndex = (o: Obj, id: string) => o.members.findIndex((m) => m.key === id);

/** `# ending:<id>` tags. */
export const endingRefs = (ctx: EditContext, id: string) =>
  tagRefs(ctx, id, (name) => name === 'ending');

export interface EndingInput {
  id: string;
  title?: string;
  body?: string;
}

/** Adds an ending (title from the id unless given, empty body unless given). */
export function addEnding(text: string, input: EndingInput): OpResult {
  if (!isEndingId(input.id)) return NONE;
  const o = root(text);
  if (o === undefined) return NONE;
  const eol = detectEol(text);
  const entry = { title: input.title?.trim() || nameFromId(input.id), body: input.body ?? '' };
  const key = JSON.stringify(input.id);
  if (o === 'empty') {
    const style = { multiline: true, indent: '  ', step: '  ', spaced: true, colonSpace: true };
    const body = `{${eol}  ${key}: ${writeValue(entry, style, true, '  ', eol)}${eol}}${eol}`;
    return { patches: [{ file: 'endings', start: 0, end: text.length, text: body }] };
  }
  if (memberIndex(o, input.id) >= 0) return NONE;
  const style = styleOf(text, o);
  const sample = o.members.find((m) => m.value.t === 'object')?.value;
  const multi = sample ? /\n/.test(text.slice(sample.start, sample.end)) : style.multiline;
  const colon = style.colonSpace ? ': ' : ':';
  const written =
    key + colon + writeValue(entry, style, multi, style.multiline ? style.indent : '', eol);
  const [start, end, t] = appendEntry(text, o, written, style, eol);
  return { patches: [{ file: 'endings', start, end, text: t }] };
}

function endingObj(text: string, id: string): Obj | undefined {
  const o = root(text);
  if (!o || o === 'empty') return undefined;
  const v: JsonValue | undefined = o.members[memberIndex(o, id)]?.value;
  return v?.t === 'object' ? v : undefined;
}

/** Sets an ending's title or body. A title can't be empty. */
export function setEndingField(
  text: string,
  id: string,
  field: 'title' | 'body',
  value: string,
): OpResult {
  if (field === 'title' && value.trim() === '') return NONE;
  const obj = endingObj(text, id);
  return obj ? setMember(text, obj, field, value, 'endings') : NONE;
}

/** Renames an ending's id, and every `# ending:` tag that uses it. */
export function renameEnding(ctx: EditContext, text: string, from: string, to: string): OpResult {
  if (from === to || !isEndingId(to)) return NONE;
  const o = root(text);
  if (!o || o === 'empty' || memberIndex(o, to) >= 0) return NONE;
  const m = o.members[memberIndex(o, from)];
  if (!m) return NONE;
  const patches: TextPatch[] = [
    { file: 'endings', start: m.keyStart, end: m.keyEnd, text: JSON.stringify(to) },
  ];
  for (const r of endingRefs(ctx, from)) patches.push({ file: 'ink', ...r.span, text: to });
  return { patches };
}

/** Deletes an ending. Refused while a tag uses it. */
export function deleteEnding(ctx: EditContext, text: string, id: string): OpResult {
  if (endingRefs(ctx, id).length > 0) return NONE;
  const o = root(text);
  if (!o || o === 'empty') return NONE;
  const i = memberIndex(o, id);
  if (i < 0) return NONE;
  const [start, end] = removeEntry(o, i);
  return { patches: [{ file: 'endings', start, end, text: '' }] };
}

/** The `# ending:` tag of a line (message, tag line or rejoin point), if it has one. */
function endingTagOf(n: CstNode | undefined): TagNode | undefined {
  if (!n || !['ContentLine', 'TagLine', 'Gather'].includes(n.kind)) return undefined;
  return tail(n).tags.find((t) => /^ending\s*:/.test(t.text));
}

/**
 * Where an ending goes for a container's closing `-> END`:
 * - `line`: a `-> END` line; the ending is a tag line just before it;
 * - `inline`: a message ending in `-> END`; the ending is a tag on that line;
 * - `head`: a reply written `* [x] -> END`; the ending goes in its body;
 * - `open`: nothing closes the container yet; `# ending:` + `-> END` are added.
 */
type EndSpot =
  | { kind: 'line'; end: DivertLineNode; tag?: TagNode }
  | { kind: 'inline'; line: CstNode; tag?: TagNode }
  | { kind: 'head'; choice: ChoiceNode; tag?: TagNode }
  | { kind: 'open' };

/** The `-> END` spot of a divert line (undefined unless it goes to END). */
function lineSpot(ctx: EditContext, end: CstNode): EndSpot | undefined {
  if (end.kind !== 'DivertLine' || end.target !== 'END') return undefined;
  const parent = ctx.parent(end.id);
  const siblings = parent ? ctx.items(parent) : [];
  const prev = siblings[siblings.indexOf(end) - 1];
  return { kind: 'line', end, tag: endingTagOf(prev) };
}

function endSpot(ctx: EditContext, container: CstNode): EndSpot | undefined {
  const items = ctx.items(container);
  const last = items.at(-1);
  if (container.kind === 'Choice' && container.head.divert) {
    if (container.head.divert.target !== 'END' || last?.kind === 'Choice') return undefined;
    return { kind: 'head', choice: container, tag: endingTagOf(last) };
  }
  if (last?.kind === 'DivertLine') return lineSpot(ctx, last);
  if (last?.kind === 'ContentLine' && last.divert) {
    return last.divert.target === 'END'
      ? { kind: 'inline', line: last, tag: endingTagOf(last) }
      : undefined;
  }
  const anchor: ItemAnchor = last
    ? { cstId: last.id, where: 'after' }
    : { container: container.id, where: 'end' };
  return canAddItem(ctx, anchor, { kind: 'ending', ending: 'x' }) ? { kind: 'open' } : undefined;
}

function applyEnding(
  ctx: EditContext,
  container: CstNode | undefined,
  spot: EndSpot | undefined,
  id: string,
  replace: boolean,
): OpResult {
  if (!spot || !isEndingId(id)) return NONE;
  if ('tag' in spot && spot.tag) {
    if (!replace || spot.tag.text.replace(/^ending\s*:\s*/, '') === id) return NONE;
    return setTagPatches(ctx, spot.tag.id, `ending:${id}`);
  }
  switch (spot.kind) {
    case 'line': {
      const indent = ctx.indent(spot.end);
      const { patch, first } = ctx.insertLines(spot.end.span.start, [
        `${indent}#${ctx.tagStyle.after}ending:${id}`,
      ]);
      return { patches: [patch], select: first + indent.length };
    }
    case 'inline':
      return addTagPatches(ctx, spot.line.id, `ending:${id}`);
    case 'head':
      // addItem moves `-> END` from the reply's line to the end of its body.
      return addItem(
        ctx,
        { container: spot.choice.id, where: 'end' },
        { kind: 'tags', tags: [`ending:${id}`] },
      );
    case 'open': {
      if (!container) return NONE;
      const last = ctx.items(container).at(-1);
      const anchor: ItemAnchor = last
        ? { cstId: last.id, where: 'after' }
        : { container: container.id, where: 'end' };
      return addItem(ctx, anchor, { kind: 'ending', ending: id });
    }
  }
}

/** The ending already named where a scene, reply or branch ends, or on a `-> END` line. */
export function endingNamedAt(ctx: EditContext, cstId: NodeId): string | undefined {
  const tag = endingTagBefore(ctx, cstId);
  return tag ? tag.text.replace(/^ending\s*:\s*/, '') : undefined;
}

/**
 * The container whose end an insert gap sits at: after its last item, just
 * before its closing `-> END` line, or at the end of an empty one; just below
 * a block of replies, the last reply. Only when an ending can be added there.
 */
export function endingContainer(ctx: EditContext, anchor: ItemAnchor): NodeId | undefined {
  let container: CstNode | undefined;
  let after: CstNode | undefined;
  if ('container' in anchor) {
    container = ctx.node(anchor.container);
    if (!container || (anchor.where === 'start' && ctx.items(container).length > 0))
      return undefined;
  } else {
    if (anchor.where !== 'after') return undefined;
    after = ctx.node(anchor.cstId);
    container = after ? ctx.parent(after.id) : undefined;
  }
  if (!container) return undefined;
  if (after) {
    const items = ctx.items(container);
    const rest = items.slice(items.indexOf(after) + 1);
    const closing = rest.length === 1 && rest[0]!.kind === 'DivertLine' && rest[0].target === 'END';
    if (rest.length > 0 && !closing) return undefined;
    // Just below a block of replies: the `-> END` shown above the gap is the last reply's.
    if (rest.length === 0 && after.kind === 'Choice') {
      return canEndAt(ctx, after) ? after.id : undefined;
    }
  }
  return canEndAt(ctx, container) ? container.id : undefined;
}

/** Whether an ending can be added where `container` ends (a `-> END` without one, or an open end). */
export function canEndAt(ctx: EditContext, container: CstNode): boolean {
  const spot = endSpot(ctx, container);
  return spot !== undefined && !('tag' in spot && spot.tag);
}

/**
 * Names the ending where a scene, reply or condition branch ends: next to its
 * closing `-> END`, or with a new `-> END` at an open end. With `replace`, an
 * ending already there is changed; without it, the op is refused. Refused
 * when the container goes on to another scene.
 */
export function setEndingAt(
  ctx: EditContext,
  containerId: NodeId,
  id: string,
  replace = false,
): OpResult {
  const c = ctx.node(containerId);
  if (!c) return NONE;
  return applyEnding(ctx, c, endSpot(ctx, c), id, replace);
}

/** Names (or changes) the ending of a `-> END` line. */
export function setEndingOnDivert(ctx: EditContext, divertId: NodeId, id: string): OpResult {
  const n = ctx.node(divertId);
  if (!n) return NONE;
  return applyEnding(ctx, undefined, lineSpot(ctx, n), id, true);
}

/** The ending tag right before (or on) the `-> END` of a reply or divert line, for removal. */
export function endingTagBefore(ctx: EditContext, cstId: NodeId): TagNode | undefined {
  const n = ctx.node(cstId);
  if (!n) return undefined;
  const spot = n.kind === 'DivertLine' ? lineSpot(ctx, n) : endSpot(ctx, n);
  return spot && 'tag' in spot ? spot.tag : undefined;
}

/**
 * "Add ending here" for a scene: before its final `-> END` line, a
 * `# ending:<id>` line; at an open end, `# ending:<id>` + `-> END`. Refused
 * when the scene goes on to another scene or already names an ending there.
 */
export function addSceneEnding(ctx: EditContext, knot: string, id: string): OpResult {
  const k = ctx.doc.knots.find((x) => x.name === knot);
  return k ? setEndingAt(ctx, k.id, id) : NONE;
}
