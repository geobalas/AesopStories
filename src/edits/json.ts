/**
 * A JSON scanner that keeps source offsets, so characters.json and
 * endings.json can be edited by patch in their own style (CLAUDE.md §6.6).
 * Total: returns undefined for anything that isn't valid JSON.
 */

export type JsonValue =
  | { t: 'object'; start: number; end: number; members: JsonMember[] }
  | { t: 'array'; start: number; end: number; items: JsonValue[] }
  | { t: 'string'; start: number; end: number; value: string }
  | { t: 'number' | 'bool' | 'null'; start: number; end: number };

export interface JsonMember {
  key: string;
  keyStart: number;
  keyEnd: number;
  value: JsonValue;
}

export function scanJson(text: string): JsonValue | undefined {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const ws = () => {
    while (i < text.length && /[ \t\r\n]/.test(text[i]!)) i++;
  };
  const fail = (): never => {
    throw new Error('json');
  };
  const str = (): JsonValue & { t: 'string' } => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === '\\') i++;
      else if (text.charCodeAt(i) < 0x20) fail();
      i++;
    }
    if (i >= text.length) fail();
    i++;
    let value: unknown;
    try {
      value = JSON.parse(text.slice(start, i));
    } catch {
      fail();
    }
    return { t: 'string', start, end: i, value: value as string };
  };
  const value = (depth: number): JsonValue => {
    if (depth > 200) fail();
    ws();
    const start = i;
    const ch = text[i];
    if (ch === '{') {
      i++;
      const members: JsonMember[] = [];
      ws();
      if (text[i] === '}') return { t: 'object', start, end: ++i, members };
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const k = str();
        ws();
        if (text[i] !== ':') fail();
        i++;
        members.push({ key: k.value, keyStart: k.start, keyEnd: k.end, value: value(depth + 1) });
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') return { t: 'object', start, end: ++i, members };
        fail();
      }
    }
    if (ch === '[') {
      i++;
      const items: JsonValue[] = [];
      ws();
      if (text[i] === ']') return { t: 'array', start, end: ++i, items };
      for (;;) {
        items.push(value(depth + 1));
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') return { t: 'array', start, end: ++i, items };
        fail();
      }
    }
    if (ch === '"') return str();
    const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      text.slice(i, i + 64),
    );
    if (!m) fail();
    i += m![0].length;
    const raw = m![0];
    return {
      t: raw === 'null' ? 'null' : raw === 'true' || raw === 'false' ? 'bool' : 'number',
      start,
      end: i,
    };
  };
  try {
    const v = value(0);
    ws();
    return i === text.length ? v : undefined;
  } catch {
    return undefined;
  }
}

/** The whitespace at the start of the line holding `offset`. */
export function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))![0];
}

/** The style of a container's entries, read from the entries it already has. */
export interface JsonStyle {
  /** Entries on their own lines (else all on one line). */
  multiline: boolean;
  /** Indent of the entries' lines (multiline only). */
  indent: string;
  /** One indent step, for writing nested values over several lines. */
  step: string;
  /** `{ "a": 1 }` rather than `{"a":1}` for one-line objects. */
  spaced: boolean;
  /** `"a": 1` rather than `"a":1`. */
  colonSpace: boolean;
}

/** Style of `container`, falling back to 2-space multiline when it's empty. */
export function styleOf(text: string, container: JsonValue): JsonStyle {
  const entries =
    container.t === 'object'
      ? container.members.map((m) => ({ start: m.keyStart, end: m.value.end }))
      : container.t === 'array'
        ? container.items
        : [];
  const own = lineIndent(text, container.start);
  const first = entries[0];
  const nested = findNested(text, container);
  if (!first) {
    return { multiline: true, indent: own + '  ', step: '  ', spaced: true, colonSpace: true };
  }
  const multiline = /\n/.test(text.slice(container.start, first.start));
  const indent = multiline ? lineIndent(text, first.start) : own;
  const step = multiline ? indent.slice(own.length) || '  ' : (nested?.step ?? '  ');
  const sample = text.slice(container.start, container.end);
  return {
    multiline,
    indent,
    step,
    spaced: nested?.spaced ?? !/\{"/.test(sample),
    colonSpace: colonSpaced(text, container),
  };
}

/** Style hints from the first nested object, if any. */
function findNested(text: string, v: JsonValue): { step?: string; spaced: boolean } | undefined {
  const kids = v.t === 'object' ? v.members.map((m) => m.value) : v.t === 'array' ? v.items : [];
  const o = kids.find((k) => k.t === 'object' && k.members.length > 0);
  if (!o || o.t !== 'object') return undefined;
  const firstKey = o.members[0]!.keyStart;
  const between = text.slice(o.start + 1, firstKey);
  if (/\n/.test(between)) {
    return {
      step: lineIndent(text, firstKey).slice(lineIndent(text, o.start).length) || '  ',
      spaced: true,
    };
  }
  return { spaced: between.length > 0 };
}

/** Writes a value: on one line in the given style, or over several lines starting at `indent`. */
export function writeValue(
  v: unknown,
  style: JsonStyle,
  multiline: boolean,
  indent: string,
  eol: string,
): string {
  const colon = style.colonSpace ? ': ' : ':';
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    if (!multiline)
      return `[${v.map((x) => writeValue(x, style, false, '', eol)).join(style.spaced ? ', ' : ',')}]`;
    const inner = indent + style.step;
    return `[${eol}${v.map((x) => inner + writeValue(x, style, true, inner, eol)).join(',' + eol)}${eol}${indent}]`;
  }
  if (v && typeof v === 'object') {
    const entries = Object.entries(v);
    if (entries.length === 0) return '{}';
    if (!multiline) {
      const body = entries
        .map(([k, x]) => JSON.stringify(k) + colon + writeValue(x, style, false, '', eol))
        .join(style.spaced ? ', ' : ',');
      return style.spaced ? `{ ${body} }` : `{${body}}`;
    }
    const inner = indent + style.step;
    return `{${eol}${entries
      .map(([k, x]) => inner + JSON.stringify(k) + colon + writeValue(x, style, true, inner, eol))
      .join(',' + eol)}${eol}${indent}}`;
  }
  return JSON.stringify(v);
}

/**
 * Text that appends an entry (already written) after the container's last
 * entry, or into an empty container. Returns [start, end, text].
 */
export function appendEntry(
  text: string,
  container: JsonValue & { t: 'object' | 'array' },
  entry: string,
  style: JsonStyle,
  eol: string,
): [number, number, string] {
  const entries =
    container.t === 'object'
      ? container.members.map((m) => ({ start: m.keyStart, end: m.value.end }))
      : container.items;
  const last = entries.at(-1);
  if (!last) {
    const own = lineIndent(text, container.start);
    return [container.start + 1, container.end - 1, `${eol}${style.indent}${entry}${eol}${own}`];
  }
  const sep = style.multiline ? `,${eol}${style.indent}` : style.spaced ? ', ' : ',';
  return [last.end, last.end, sep + entry];
}

/** [start, end) that removes entry `index` and one separator next to it. */
export function removeEntry(
  container: JsonValue & { t: 'object' | 'array' },
  index: number,
): [number, number] {
  const entries =
    container.t === 'object'
      ? container.members.map((m) => ({ start: m.keyStart, end: m.value.end }))
      : container.items;
  const e = entries[index]!;
  const next = entries[index + 1];
  const prev = entries[index - 1];
  if (next) return [e.start, next.start];
  if (prev) return [prev.end, e.end];
  // The only entry: leave an empty container.
  return [container.start + 1, container.end - 1];
}

/** Whether the first member found (here or nested) has a space after its colon; true if none. */
function colonSpaced(text: string, v: JsonValue): boolean {
  const find = (x: JsonValue): boolean | undefined => {
    if (x.t === 'object') {
      const m = x.members[0];
      if (m) return /^\s*:\s/.test(text.slice(m.keyEnd, m.value.start));
    }
    const kids = x.t === 'object' ? x.members.map((m) => m.value) : x.t === 'array' ? x.items : [];
    for (const k of kids) {
      const r = find(k);
      if (r !== undefined) return r;
    }
    return undefined;
  };
  return find(v) ?? true;
}
