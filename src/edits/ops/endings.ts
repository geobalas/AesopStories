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
import type { EditContext } from './context';
import { addItem, type OpResult } from './messages';
import type { DivertLineNode } from '../../syntax';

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

/**
 * "Add ending here" for a scene: before its final `-> END` line, a
 * `# ending:<id>` line; at an open end, `# ending:<id>` + `-> END`. Refused
 * when the scene goes on to another scene or already names an ending there.
 */
export function addSceneEnding(ctx: EditContext, knot: string, id: string): OpResult {
  if (!isEndingId(id)) return NONE;
  const k = ctx.doc.knots.find((x) => x.name === knot);
  if (!k) return NONE;
  const items = ctx.items(k);
  const last = items.at(-1);
  if (last?.kind === 'DivertLine' && (last as DivertLineNode).target === 'END') {
    const prev = items.at(-2);
    if (prev && /#\s*ending\s*:/.test(ctx.text(prev))) return NONE;
    const indent = ctx.indent(last);
    const { patch, first } = ctx.insertLines(last.span.start, [
      `${indent}#${ctx.tagStyle.after}ending:${id}`,
    ]);
    return { patches: [patch], select: first + indent.length };
  }
  if (!last) return NONE;
  return addItem(ctx, { cstId: last.id, where: 'after' }, { kind: 'ending', ending: id });
}
