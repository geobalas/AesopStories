/**
 * Layout ops: card positions in the editor layout block (CLAUDE.md §7.3).
 *
 * - An existing `@pos` line is rewritten in place (only that line changes).
 * - A knot without a line gets one, inserted so `@pos` lines stay in knot
 *   source order.
 * - Without a block, one is appended at the end of the file, preceded by one
 *   blank line, keeping the file's line ending and final-newline style.
 * Unknown `@` lines, orphaned entries and comments in the block are kept.
 */
import type { LayoutData } from '../../layout/positions';
import type { Story } from '../../semantics';
import { LAYOUT_HEADER, findById, type DocumentNode, type LayoutEntryNode } from '../../syntax';
import { detectEol, eolLength } from '../format';
import type { TextPatch } from '../patch';

export interface CardMove {
  knot: string;
  x: number;
  y: number;
}

export const LAYOUT_VERSION_LINE = '// @layout v1';

export function posLine(m: CardMove): string {
  return `// @pos ${m.knot} ${Math.round(m.x)} ${Math.round(m.y)}`;
}

interface Anchor {
  /** Offset where new lines go. */
  at: number;
  /** Whether the line before `at` lacks a terminator (the last line of the file). */
  needsLeadingEol: boolean;
}

/** Patches that set the saved position of each knot in `moves`. */
export function setPositionsPatches(
  src: string,
  doc: DocumentNode,
  story: Story,
  moves: readonly CardMove[],
): TextPatch[] {
  const eol = detectEol(src);
  const order = new Map(story.knots.map((k, i) => [k.name, i]));
  const layout: LayoutData = story.layout;
  // Last move per knot wins; unknown knots are ignored.
  const wanted = new Map<string, CardMove>();
  for (const m of moves) if (order.has(m.knot)) wanted.set(m.knot, m);
  const sorted = [...wanted.values()].sort((a, b) => order.get(a.knot)! - order.get(b.knot)!);

  if (!doc.layout) {
    if (sorted.length === 0) return [];
    const lines = [LAYOUT_HEADER, LAYOUT_VERSION_LINE, ...sorted.map(posLine)];
    const endsWithEol = src.length === 0 || eolLength(src) > 0;
    let prefix = '';
    if (src.length > 0) {
      if (!endsWithEol) prefix = eol + eol;
      else if (!/(\r?\n|\r)[ \t]*(\r?\n|\r)$/.test(src) && src.trim() !== '') prefix = eol;
    }
    const text = prefix + lines.join(eol) + (endsWithEol ? eol : '');
    return [{ file: 'ink', start: src.length, end: src.length, text }];
  }

  const entry = (id: number) => findById(doc, id) as LayoutEntryNode | undefined;
  const patches: TextPatch[] = [];
  const inserts = new Map<number, { anchor: Anchor; lines: string[] }>();

  // Existing, recognised @pos lines of existing knots, in block order.
  const existing = [...layout.positions.entries()]
    .filter(([knot]) => order.has(knot))
    .map(([knot, p]) => ({ knot, node: entry(p.cstId)!, x: p.x, y: p.y }))
    .filter((e) => e.node !== undefined)
    .sort((a, b) => a.node.span.start - b.node.span.start);

  const entries = doc.layout.entries;
  const lastOf = (pred: (e: LayoutEntryNode) => boolean) => [...entries].reverse().find(pred);
  const after = (n: LayoutEntryNode): Anchor => ({
    at: n.span.end,
    needsLeadingEol: eolLength(n.text) === 0,
  });

  for (const m of sorted) {
    const current = layout.positions.get(m.knot);
    if (current) {
      if (current.x === Math.round(m.x) && current.y === Math.round(m.y)) continue;
      const node = entry(current.cstId);
      if (!node) continue;
      const end = node.span.end - eolLength(node.text);
      patches.push({ file: 'ink', start: node.span.start, end, text: posLine(m) });
      continue;
    }
    const idx = order.get(m.knot)!;
    const later = existing.find((e) => order.get(e.knot)! > idx);
    let anchor: Anchor;
    if (later) anchor = { at: later.node.span.start, needsLeadingEol: false };
    else {
      const prev =
        existing.at(-1)?.node ??
        lastOf((e) => e.directive === 'root') ??
        lastOf((e) => e.directive === 'layout') ??
        lastOf((e) => e.isHeader) ??
        entries.at(-1)!;
      anchor = after(prev);
    }
    const group = inserts.get(anchor.at) ?? { anchor, lines: [] };
    group.lines.push(posLine(m));
    inserts.set(anchor.at, group);
  }

  for (const { anchor, lines } of inserts.values()) {
    const text = anchor.needsLeadingEol
      ? eol + lines.join(eol)
      : lines.map((l) => l + eol).join('');
    patches.push({ file: 'ink', start: anchor.at, end: anchor.at, text });
  }
  return patches;
}

/**
 * Patches that delete whole layout-block lines (LAY001 "Remove"). The header
 * is never deleted. Deleting the last line, which has no terminator, also
 * removes the line ending before it.
 */
export function removeLayoutLinesPatches(
  src: string,
  doc: DocumentNode,
  cstIds: readonly number[],
): TextPatch[] {
  const entries = doc.layout?.entries ?? [];
  const wanted = new Set(cstIds);
  const ranges: Array<[number, number]> = [];
  for (const e of entries) {
    if (!wanted.has(e.id) || e.isHeader) continue;
    ranges.push([e.span.start, e.span.end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  // Removing the file's last lines: keep its "no final newline" style.
  const last = merged.at(-1);
  if (last && last[1] === src.length && eolLength(src) === 0 && last[0] > 0) {
    last[0] -= src.slice(last[0] - 2, last[0]) === '\r\n' ? 2 : 1;
  }
  return merged.map(([start, end]) => ({ file: 'ink', start, end, text: '' }));
}

// ─── Roots ───────────────────────────────────────────────────────────────────

export function rootLine(contact: string, knot: string): string {
  return `// @root ${contact} ${knot}`;
}

/**
 * Sets (knot) or clears (undefined) the explicit root of `contact`: its
 * `@root` line is rewritten, added (keeping `@root` lines in contact order,
 * after `@layout`), or removed. Without a block, one is appended.
 */
export function setRootPatches(
  src: string,
  doc: DocumentNode,
  contacts: readonly string[],
  contact: string,
  knot: string | undefined,
): TextPatch[] {
  const eol = detectEol(src);
  const entries = doc.layout?.entries ?? [];
  const mine = entries.filter((e) => e.directive === 'root' && e.args[0] === contact);
  if (knot === undefined)
    return removeLayoutLinesPatches(
      src,
      doc,
      mine.map((e) => e.id),
    );
  const line = rootLine(contact, knot);
  const [first, ...extra] = mine;
  if (first) {
    const end = first.span.end - eolLength(first.text);
    const patches: TextPatch[] =
      src.slice(first.span.start, end) === line
        ? []
        : [{ file: 'ink', start: first.span.start, end, text: line }];
    // Later lines for the same contact are ignored by the root rule: drop them.
    patches.push(
      ...removeLayoutLinesPatches(
        src,
        doc,
        extra.map((e) => e.id),
      ),
    );
    return patches;
  }
  if (!doc.layout) {
    const lines = [LAYOUT_HEADER, LAYOUT_VERSION_LINE, line];
    const endsWithEol = src.length === 0 || eolLength(src) > 0;
    let prefix = '';
    if (src.length > 0) {
      if (!endsWithEol) prefix = eol + eol;
      else if (!/(\r?\n|\r)[ \t]*(\r?\n|\r)$/.test(src) && src.trim() !== '') prefix = eol;
    }
    return [
      {
        file: 'ink',
        start: src.length,
        end: src.length,
        text: prefix + lines.join(eol) + (endsWithEol ? eol : ''),
      },
    ];
  }
  const rank = (c: string) => {
    const i = contacts.indexOf(c);
    return i < 0 ? contacts.length : i;
  };
  const roots = entries.filter((e) => e.directive === 'root');
  const later = roots.find((e) => rank(e.args[0] ?? '') > rank(contact));
  if (later)
    return [{ file: 'ink', start: later.span.start, end: later.span.start, text: line + eol }];
  const prev =
    roots.at(-1) ??
    [...entries].reverse().find((e) => e.directive === 'layout') ??
    entries.find((e) => e.isHeader) ??
    entries.at(-1)!;
  const needsEol = eolLength(prev.text) === 0;
  return [
    {
      file: 'ink',
      start: prev.span.end,
      end: prev.span.end,
      text: needsEol ? eol + line : line + eol,
    },
  ];
}
