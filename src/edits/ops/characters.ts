/**
 * characters.json ops. The file is edited by patch, in its own style: a new
 * entry is written like the last one (one line, or indented over several
 * lines) and appended after it. Stage 9 adds the rest of the JSON ops.
 */
import { CONTACT_ID_RE } from '../../format/contract';
import { detectEol } from '../format';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

/** Colors for new characters, in order; the first one not in use is taken. */
export const CHARACTER_COLORS = [
  '#3E7C8C',
  '#A65D57',
  '#6B7A3A',
  '#7A55C2',
  '#C08A2B',
  '#2F6FB0',
  '#B0487A',
  '#4E8C5E',
];

/** `old_man` → `Old man`. */
export function nameFromId(id: string): string {
  const words = id.split('_').filter(Boolean).join(' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : id;
}

interface ArrayShape {
  open: number;
  close: number;
  /** Top-level elements, as [start, end) offsets. */
  elements: Array<{ start: number; end: number }>;
}

/** Finds a top-level JSON array's brackets and elements (strings understood). */
export function arrayShape(text: string): ArrayShape | undefined {
  const open = text.search(/\S/);
  if (open < 0 || text[open] !== '[') return undefined;
  const elements: ArrayShape['elements'] = [];
  let depth = 0;
  let start = -1;
  let lastEnd = -1;
  for (let i = open + 1; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') {
      if (depth === 0 && start < 0) start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
      lastEnd = i + 1;
      continue;
    }
    if (/\s/.test(ch)) continue;
    if (ch === '{' || ch === '[') {
      if (depth === 0 && start < 0) start = i;
      depth++;
    } else if (ch === '}' || ch === ']') {
      if (depth === 0) {
        if (ch !== ']') return undefined;
        if (start >= 0) elements.push({ start, end: lastEnd });
        return { open, close: i, elements };
      }
      depth--;
      lastEnd = i + 1;
    } else if (ch === ',' && depth === 0) {
      if (start >= 0) elements.push({ start, end: lastEnd });
      start = -1;
    } else {
      if (depth === 0 && start < 0) start = i;
      lastEnd = i + 1;
    }
  }
  return undefined;
}

function indentOf(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
}

/**
 * Adds a character with `id`: its name from the id, the first free color, and
 * not unlocked at the start. Refused if the id is invalid or taken, or the
 * file isn't a JSON array. A missing file (empty text) is created.
 */
export function addCharacter(text: string, id: string): OpResult {
  if (!CONTACT_ID_RE.test(id)) return NONE;
  let list: unknown;
  try {
    list = text.trim() === '' ? [] : JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return NONE;
  }
  if (!Array.isArray(list)) return NONE;
  const items = list as Array<Record<string, unknown>>;
  if (items.some((c) => c && c.id === id)) return NONE;
  const used = new Set(items.map((c) => String(c?.avatarColor ?? '').toUpperCase()));
  const color = CHARACTER_COLORS.find((c) => !used.has(c)) ?? CHARACTER_COLORS[0]!;
  const entry = { id, name: nameFromId(id), avatarColor: color, startsUnlocked: false };
  const eol = detectEol(text);

  if (text.trim() === '') {
    const body = `[${eol}  ${oneLine(entry, true)}${eol}]${eol}`;
    return { patches: [{ file: 'characters', start: 0, end: text.length, text: body }] };
  }
  const shape = arrayShape(text);
  if (!shape) return NONE;
  const last = shape.elements.at(-1);
  if (!last) {
    const inner = indentOf(text, shape.open) + '  ';
    const body = `[${eol}${inner}${oneLine(entry, true)}${eol}${indentOf(text, shape.open)}]`;
    return {
      patches: [{ file: 'characters', start: shape.open, end: shape.close + 1, text: body }],
    };
  }
  const lastText = text.slice(last.start, last.end);
  const indent = indentOf(text, last.start);
  let written: string;
  if (/\r?\n/.test(lastText)) {
    // Several lines: indent each property like the last entry does.
    const m = /\{\s*?(\r?\n)([ \t]*)/.exec(lastText);
    const inner = m ? m[2]!.slice(indent.length) || '  ' : '  ';
    written = JSON.stringify(entry, null, inner)
      .split('\n')
      .join(eol + indent);
  } else {
    written = oneLine(entry, /^\{\s/.test(lastText));
  }
  const sameLine =
    !/\r?\n/.test(text.slice(shape.elements[0]!.start, last.start)) && shape.elements.length > 1;
  const sep = sameLine ? ', ' : `,${eol}${indent}`;
  return {
    patches: [{ file: 'characters', start: last.end, end: last.end, text: sep + written }],
  };
}

/** `{ "id": "a", … }` (with spaces inside the braces) or `{"id":"a",…}`-like. */
function oneLine(entry: object, spaced: boolean): string {
  const body = Object.entries(entry)
    .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join(', ');
  return spaced ? `{ ${body} }` : `{${body}}`;
}
