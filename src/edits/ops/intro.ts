/**
 * intro.json ops (CLAUDE.md §6.6, §7.6): add a screen (at the end or at a
 * position), set its text, move it, delete it, give it a new id, and remove
 * fields the game ignores. Screens are addressed by position, because ids may
 * be duplicated (INTRO001) and the writer never sees them. Patches keep the
 * file's own style; ids never change when screens move. A file that fails the
 * structural schema (JSON001) refuses every op.
 */
import { newIntroFile, nextScreenId, parseIntro } from '../../format/files';
import { detectEol } from '../format';
import {
  appendEntry,
  lineIndent,
  removeEntry,
  scanJson,
  styleOf,
  writeValue,
  type JsonStyle,
  type JsonValue,
} from '../json';
import type { TextPatch } from '../patch';
import { setMember, type Obj } from './characters';
import type { OpResult } from './messages';

const NONE: OpResult = { patches: [] };

type Arr = JsonValue & { t: 'array' };

/** The root object and its `screens` array. */
interface IntroDoc {
  root: Obj;
  screens: Arr;
}

/** Keys the game reads; anything else is ignored (and stripped) by the game. */
export const INTRO_KEYS = ['screens'] as const;
export const INTRO_SCREEN_KEYS = ['id', 'text'] as const;

/**
 * The parsed file: 'empty' when it's missing or blank, undefined when it
 * can't be edited (not JSON, or the wrong structure).
 */
export function introDoc(text: string | null): IntroDoc | 'empty' | undefined {
  if (text == null || text.trim() === '') return 'empty';
  if (!parseIntro(text).ok) return undefined;
  const root = scanJson(text);
  if (root?.t !== 'object') return undefined;
  // JSON.parse takes the last of repeated keys; so do we.
  const screens = root.members.filter((m) => m.key === 'screens').at(-1)?.value;
  return screens?.t === 'array' ? { root, screens } : undefined;
}

const idOf = (v: JsonValue | undefined): string | undefined => {
  if (v?.t !== 'object') return undefined;
  const m = v.members.filter((x) => x.key === 'id').at(-1);
  return m?.value.t === 'string' ? m.value.value : undefined;
};

/** Screen ids in file order (undefined for a screen without a string id). */
export function screenIds(text: string | null): Array<string | undefined> {
  const d = introDoc(text);
  return d && d !== 'empty' ? d.screens.items.map(idOf) : [];
}

const patch = (start: number, end: number, text: string): TextPatch => ({
  file: 'intro',
  start,
  end,
  text,
});

/**
 * Adds a screen with `screenText` (empty by default) before position `at`, or
 * at the end. Its id is the smallest free `s<n>`. A missing or blank file is
 * created, with 2-space indentation and `eol` (the story's line ending).
 */
export function addIntroScreen(
  text: string | null,
  at: number | undefined,
  screenText: string,
  eol: string,
): OpResult {
  const d = introDoc(text);
  if (d === undefined) return NONE;
  if (d === 'empty') {
    if (at !== undefined && at !== 0) return NONE;
    return { patches: [patch(0, text?.length ?? 0, newIntroFile('s1', screenText, eol))] };
  }
  const src = text!;
  const { root, screens } = d;
  const items = screens.items;
  const index = at ?? items.length;
  if (index < 0 || index > items.length) return NONE;
  const fileEol = detectEol(src);
  const id = nextScreenId(items.map(idOf).filter((x): x is string => x !== undefined));
  const entry = { id, text: screenText };

  if (items.length === 0) {
    // Nothing to copy from the array: follow the root object's style.
    const rs = styleOf(src, root);
    if (!rs.multiline) {
      const written = writeValue(entry, rs, false, '', fileEol);
      return { patches: [patch(screens.start + 1, screens.end - 1, written)] };
    }
    const own = lineIndent(src, screens.start);
    const style: JsonStyle = { ...rs, multiline: true, indent: own + rs.step };
    const written = writeValue(entry, style, false, '', fileEol);
    const [start, end, t] = appendEntry(src, screens, written, style, fileEol);
    return { patches: [patch(start, end, t)] };
  }

  const style = styleOf(src, screens);
  // Screens written over several lines in the file are written that way here too.
  const sample = items.find((it) => it.t === 'object');
  const multi = sample ? /\n/.test(src.slice(sample.start, sample.end)) : false;
  const written = writeValue(entry, style, multi, style.multiline ? style.indent : '', fileEol);
  if (index === items.length) {
    const [start, end, t] = appendEntry(src, screens, written, style, fileEol);
    return { patches: [patch(start, end, t)] };
  }
  const before = items[index]!;
  const sep = style.multiline ? `,${fileEol}${style.indent}` : style.spaced ? ', ' : ',';
  return { patches: [patch(before.start, before.start, written + sep)] };
}

function screenAt(text: string | null, index: number): { src: string; obj: Obj } | undefined {
  const d = introDoc(text);
  if (!d || d === 'empty') return undefined;
  const obj = d.screens.items[index];
  return obj?.t === 'object' ? { src: text!, obj } : undefined;
}

/** Sets the text of the screen at `index` (empty text is allowed: INTRO002 reports it). */
export function setIntroText(text: string | null, index: number, value: string): OpResult {
  const s = screenAt(text, index);
  return s ? setMember(s.src, s.obj, 'text', value, 'intro') : NONE;
}

/** Moves the screen at `from` to position `to`. Entries swap their text; separators stay. */
export function moveIntroScreen(text: string | null, from: number, to: number): OpResult {
  const d = introDoc(text);
  if (!d || d === 'empty') return NONE;
  const items = d.screens.items;
  if (from < 0 || from >= items.length || to < 0 || to >= items.length || from === to) return NONE;
  const src = text!;
  const texts = items.map((it) => src.slice(it.start, it.end));
  const [moved] = texts.splice(from, 1);
  texts.splice(to, 0, moved!);
  const patches: TextPatch[] = [];
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    const it = items[i]!;
    patches.push(patch(it.start, it.end, texts[i]!));
  }
  return { patches };
}

/**
 * Deletes the screen at `index`. Deleting the last one leaves
 * `"screens": []` (INTRO003 then asks for a screen); the file stays.
 */
export function deleteIntroScreen(text: string | null, index: number): OpResult {
  const d = introDoc(text);
  if (!d || d === 'empty' || !d.screens.items[index]) return NONE;
  const [start, end] = removeEntry(d.screens, index);
  return { patches: [patch(start, end, '')] };
}

/** Gives the screen at `index` the smallest free `s<n>` id (INTRO001 quick fix). */
export function renewIntroId(text: string | null, index: number): OpResult {
  const s = screenAt(text, index);
  if (!s) return NONE;
  const others = screenIds(text).filter((x, i): x is string => i !== index && x !== undefined);
  return setMember(s.src, s.obj, 'id', nextScreenId(others), 'intro');
}

/** The first member of `obj` whose key isn't in `known`, as [start, end) to remove. */
function unknownMemberRange(obj: Obj, known: readonly string[]): [number, number] | undefined {
  const i = obj.members.findIndex((m) => !known.includes(m.key));
  return i < 0 ? undefined : removeEntry(obj, i);
}

/**
 * Removes every field the game ignores: top-level keys other than `screens`,
 * and screen keys other than `id` and `text` (INTRO004 quick fix). One patch.
 */
export function removeIntroUnknownFields(text: string | null): OpResult {
  if (text === null) return NONE;
  let out = text;
  for (let round = 0; round < 10_000; round++) {
    const d = introDoc(out);
    if (!d || d === 'empty') break;
    const range =
      unknownMemberRange(d.root, INTRO_KEYS) ??
      d.screens.items
        .map((it) => (it.t === 'object' ? unknownMemberRange(it, INTRO_SCREEN_KEYS) : undefined))
        .find(Boolean);
    if (!range) break;
    out = out.slice(0, range[0]) + out.slice(range[1]);
  }
  if (out === text) return NONE;
  let p = 0;
  while (p < text.length && p < out.length && text[p] === out[p]) p++;
  let s = 0;
  while (
    s < text.length - p &&
    s < out.length - p &&
    text[text.length - 1 - s] === out[out.length - 1 - s]
  )
    s++;
  return { patches: [patch(p, text.length - s, out.slice(p, out.length - s))] };
}
