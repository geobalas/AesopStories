/**
 * characters.json ops (CLAUDE.md §6.6). The file is edited by patch, in its
 * own style: a changed property's value is replaced in place, a new entry is
 * written like the ones already there. An id change also updates every tag
 * and `@root` line that names the character. Unreadable JSON refuses every op.
 */
import { CONTACT_ID_RE, CONTACT_TAGS, ROOT_SUFFIX } from '../../format/contract';
import type { CstNode, LayoutEntryNode, Span, TagNode } from '../../syntax';
import { detectEol } from '../format';
import { appendEntry, removeEntry, scanJson, styleOf, writeValue, type JsonValue } from '../json';
import type { TextPatch } from '../patch';
import type { EditContext } from './context';
import { setRootPatches } from './layout';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

/** The colour palette (12); a new character takes the first one not in use. */
export const CHARACTER_COLORS = [
  '#3E7C8C',
  '#A65D57',
  '#6B7A3A',
  '#7A55C2',
  '#C08A2B',
  '#2F6FB0',
  '#B0487A',
  '#4E8C5E',
  '#8C6D46',
  '#D0643A',
  '#5A6B8C',
  '#8E8E3A',
];

/** `old_man` → `Old man`. */
export function nameFromId(id: string): string {
  const words = id.split('_').filter(Boolean).join(' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : id;
}

export interface CharacterInput {
  id: string;
  name?: string;
  avatarColor?: string;
  startsUnlocked?: boolean;
}

export type CharacterField = 'name' | 'avatarColor' | 'startsUnlocked';

type Arr = JsonValue & { t: 'array' };
export type Obj = JsonValue & { t: 'object' };

/** The parsed array (an empty file counts as 'empty'), or undefined if unreadable. */
function list(text: string): Arr | 'empty' | undefined {
  if (text.trim() === '') return 'empty';
  const v = scanJson(text);
  return v?.t === 'array' ? v : undefined;
}

const idOf = (it: JsonValue): string | undefined => {
  if (it.t !== 'object') return undefined;
  const m = it.members.find((x) => x.key === 'id');
  return m?.value.t === 'string' ? m.value.value : undefined;
};

function entryOf(arr: Arr, id: string): { obj: Obj; index: number } | undefined {
  const index = arr.items.findIndex((it) => idOf(it) === id);
  const obj = arr.items[index];
  return obj?.t === 'object' ? { obj, index } : undefined;
}

function colorsOf(arr: Arr): Set<string> {
  const out = new Set<string>();
  for (const it of arr.items)
    if (it.t === 'object')
      for (const m of it.members)
        if (m.key === 'avatarColor' && m.value.t === 'string') out.add(m.value.value.toUpperCase());
  return out;
}

const patch = (start: number, end: number, text: string): TextPatch => ({
  file: 'characters',
  start,
  end,
  text,
});

/** The first palette colour no character uses yet. */
export function freeColor(text: string): string {
  const arr = list(text);
  const used = arr && arr !== 'empty' ? colorsOf(arr) : new Set<string>();
  return CHARACTER_COLORS.find((c) => !used.has(c)) ?? CHARACTER_COLORS[0]!;
}

/**
 * Adds a character: name from the id and the first free colour unless given,
 * not unlocked at the start unless given. Refused if the id is invalid or
 * taken. A missing file (empty text) is created.
 */
export function addCharacter(text: string, input: CharacterInput): OpResult {
  const { id } = input;
  if (!CONTACT_ID_RE.test(id)) return NONE;
  if (input.avatarColor !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(input.avatarColor)) return NONE;
  const arr = list(text);
  if (arr === undefined) return NONE;
  const eol = detectEol(text);
  const entry = {
    id,
    name: input.name?.trim() || nameFromId(id),
    avatarColor: input.avatarColor ?? freeColor(text),
    startsUnlocked: input.startsUnlocked ?? false,
  };
  if (arr === 'empty') {
    const style = { multiline: true, indent: '  ', step: '  ', spaced: true, colonSpace: true };
    const body = `[${eol}  ${writeValue(entry, style, false, '', eol)}${eol}]${eol}`;
    return { patches: [patch(0, text.length, body)] };
  }
  if (arr.items.some((it) => idOf(it) === id)) return NONE;
  const style = styleOf(text, arr);
  // Entries written over several lines in the file are written that way here too.
  const sample = arr.items.find((it) => it.t === 'object');
  const multi = sample ? /\n/.test(text.slice(sample.start, sample.end)) : false;
  const written = writeValue(entry, style, multi, style.multiline ? style.indent : '', eol);
  const [start, end, t] = appendEntry(text, arr, written, style, eol);
  return { patches: [patch(start, end, t)] };
}

/** Sets a property of a character (added after its last property if missing). */
export function setCharacterField(
  text: string,
  id: string,
  field: CharacterField,
  value: string | boolean,
): OpResult {
  if (field === 'startsUnlocked' ? typeof value !== 'boolean' : typeof value !== 'string')
    return NONE;
  if (field === 'avatarColor' && !/^#[0-9A-Fa-f]{6}$/.test(String(value))) return NONE;
  if (field === 'name' && String(value).trim() === '') return NONE;
  const arr = list(text);
  if (!arr || arr === 'empty') return NONE;
  const e = entryOf(arr, id);
  if (!e) return NONE;
  return setMember(text, e.obj, field, value, 'characters');
}

/** Replaces a member's value, or appends the member in the object's style. */
export function setMember(
  text: string,
  obj: Obj,
  key: string,
  value: unknown,
  file: 'characters' | 'endings' | 'intro',
): OpResult {
  const json = JSON.stringify(value);
  const m = obj.members.find((x) => x.key === key);
  if (m) {
    if (text.slice(m.value.start, m.value.end) === json) return NONE;
    return { patches: [{ file, start: m.value.start, end: m.value.end, text: json }] };
  }
  const style = styleOf(text, obj);
  const colon = style.colonSpace ? ': ' : ':';
  const [start, end, t] = appendEntry(
    text,
    obj,
    JSON.stringify(key) + colon + json,
    style,
    detectEol(text),
  );
  return { patches: [{ file, start, end, text: t }] };
}

/** Moves a character to position `to` (the order of lanes). Entries swap their text; separators stay. */
export function moveCharacter(text: string, id: string, to: number): OpResult {
  const arr = list(text);
  if (!arr || arr === 'empty') return NONE;
  const e = entryOf(arr, id);
  if (!e || to < 0 || to >= arr.items.length || to === e.index) return NONE;
  const texts = arr.items.map((it) => text.slice(it.start, it.end));
  const [moved] = texts.splice(e.index, 1);
  texts.splice(to, 0, moved!);
  const patches: TextPatch[] = [];
  for (let i = Math.min(e.index, to); i <= Math.max(e.index, to); i++) {
    const it = arr.items[i]!;
    patches.push(patch(it.start, it.end, texts[i]!));
  }
  return { patches };
}

// ─── References in the story ─────────────────────────────────────────────────

export interface TagRef {
  /** The first argument inside the tag text. */
  span: Span;
  tag: TagNode;
}

/** A tag's name and the span of its first argument (`from:anna` → `anna`). */
export function firstArg(
  ctx: EditContext,
  tag: TagNode,
): { name: string; arg: string; span: Span } | undefined {
  const text = ctx.src.slice(tag.textSpan.start, tag.textSpan.end);
  const colon = text.indexOf(':');
  if (colon < 0) return undefined;
  const rest = text.slice(colon + 1);
  const lead = /^\s*/.exec(rest)![0].length;
  const stop = rest.indexOf(':', lead);
  const arg = rest.slice(lead, stop < 0 ? undefined : stop).trimEnd();
  const start = tag.textSpan.start + colon + 1 + lead;
  return { name: text.slice(0, colon).trim(), arg, span: { start, end: start + arg.length } };
}

function allTags(ctx: EditContext): TagNode[] {
  const out: TagNode[] = [];
  const walk = (n: CstNode) => {
    if (n.kind === 'Raw' || n.kind === 'LayoutBlock' || n.kind === 'Trivia') return;
    if (n.kind === 'Tag') out.push(n as TagNode);
    for (const c of n.children) walk(c);
  };
  walk(ctx.doc);
  return out;
}

/** Tags of the given kinds whose first argument is `value` (raw Ink is never touched). */
export function tagRefs(
  ctx: EditContext,
  value: string,
  kind: (name: string) => boolean,
): TagRef[] {
  const out: TagRef[] = [];
  for (const tag of allTags(ctx)) {
    const a = firstArg(ctx, tag);
    if (a && kind(a.name) && a.arg === value) out.push({ span: a.span, tag });
  }
  return out;
}

/** Tags that name contact `id` (`from`, `unlock`, `busy`, `free`, `kill`). */
export const contactRefs = (ctx: EditContext, id: string) =>
  tagRefs(ctx, id, (name) => CONTACT_TAGS.includes(name));

export function rootLines(ctx: EditContext, id: string): LayoutEntryNode[] {
  return (ctx.doc.layout?.entries ?? []).filter((e) => e.directive === 'root' && e.args[0] === id);
}

/** The span of the contact id in a `// @root <id> <knot>` line. */
function rootIdSpan(ctx: EditContext, e: LayoutEntryNode): Span | undefined {
  const m = /^(\s*\/\/\s*@root\s+)(\S+)/.exec(ctx.text(e));
  if (!m) return undefined;
  const start = e.span.start + m[1]!.length;
  return { start, end: start + m[2]!.length };
}

/** Deletes a character. Refused while any tag names it. Its `@root` lines go too. */
export function deleteCharacter(ctx: EditContext, text: string, id: string): OpResult {
  if (contactRefs(ctx, id).length > 0) return NONE;
  const arr = list(text);
  if (!arr || arr === 'empty') return NONE;
  const e = entryOf(arr, id);
  if (!e) return NONE;
  const [start, end] = removeEntry(arr, e.index);
  const patches: TextPatch[] = [patch(start, end, '')];
  for (const line of rootLines(ctx, id))
    patches.push(ctx.deleteRange(line.span.start, line.span.end));
  return { patches };
}

/**
 * Changes a character's id, and every tag and `@root` line that names it. A
 * start scene found by its name (`<old id>_start`, no `@root` line) keeps its
 * name and gets an explicit `@root` line, so it stays the start.
 */
export function changeCharacterId(
  ctx: EditContext,
  text: string,
  from: string,
  to: string,
): OpResult {
  if (from === to || !CONTACT_ID_RE.test(to)) return NONE;
  const arr = list(text);
  if (!arr || arr === 'empty') return NONE;
  if (arr.items.some((it) => idOf(it) === to)) return NONE;
  const idMember = entryOf(arr, from)?.obj.members.find((m) => m.key === 'id');
  if (!idMember) return NONE;
  const patches: TextPatch[] = [
    patch(idMember.value.start, idMember.value.end, JSON.stringify(to)),
  ];
  for (const r of contactRefs(ctx, from)) patches.push({ file: 'ink', ...r.span, text: to });
  const lines = rootLines(ctx, from);
  for (const line of lines) {
    const span = rootIdSpan(ctx, line);
    if (span) patches.push({ file: 'ink', ...span, text: to });
  }
  const named = from + ROOT_SUFFIX;
  if (lines.length === 0 && ctx.doc.knots.some((k) => k.name === named)) {
    const contacts = arr.items.map((it) => (idOf(it) === from ? to : (idOf(it) ?? '')));
    patches.push(...setRootPatches(ctx.src, ctx.doc, contacts, to, named));
  }
  return { patches };
}
