/**
 * A one-line, plain-words summary of what changed between two versions
 * ("+3 messages, 1 scene renamed"), shown in the Versions panel.
 */
import type { Sources } from '../edits/patch';
import { parseIntro } from '../format/files';
import { analyse, forEachItem, knotItems } from '../semantics';
import { parse, spanText } from '../syntax';

interface Counts {
  messages: number;
  replies: number;
  /** Scene name → its text without the header line (to spot renames). */
  scenes: Map<string, string>;
  layout: string;
  rest: string;
}

function count(ink: string): Counts {
  const { cst } = parse(ink);
  const { story } = analyse(cst, ink);
  let messages = 0;
  let replies = 0;
  const scenes = new Map<string, string>();
  for (const k of story.knots) {
    forEachItem(knotItems(k), (it) => {
      if (it.t === 'message') messages++;
      else if (it.t === 'choice') replies++;
    });
    const node = cst.knots.find((n) => n.name === k.name);
    const text = node ? spanText(ink, node.span) : '';
    scenes.set(k.name, text.slice(text.indexOf('\n') + 1));
  }
  const layout = cst.layout ? spanText(ink, cst.layout.span) : '';
  const rest = cst.layout
    ? ink.slice(0, cst.layout.span.start) + ink.slice(cst.layout.span.end)
    : ink;
  return { messages, replies, scenes, layout, rest: rest.trimEnd() };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const signed = (n: number, word: string) =>
  n > 0 ? `+${plural(n, word)}` : `−${plural(-n, word)}`;

export function summarizeChange(prev: Sources | undefined, next: Sources): string {
  if (!prev) return 'First version';
  const parts: string[] = [];
  if (prev.ink !== next.ink) {
    const a = count(prev.ink);
    const b = count(next.ink);
    const removed = [...a.scenes.keys()].filter((k) => !b.scenes.has(k));
    const added = [...b.scenes.keys()].filter((k) => !a.scenes.has(k));
    let renamed = 0;
    for (const r of [...removed]) {
      const i = added.findIndex((n) => b.scenes.get(n) === a.scenes.get(r));
      if (i >= 0) {
        renamed++;
        added.splice(i, 1);
        removed.splice(removed.indexOf(r), 1);
      }
    }
    if (added.length) parts.push(`${plural(added.length, 'scene')} added`);
    if (removed.length) parts.push(`${plural(removed.length, 'scene')} deleted`);
    if (renamed) parts.push(`${plural(renamed, 'scene')} renamed`);
    if (b.messages !== a.messages) parts.push(signed(b.messages - a.messages, 'message'));
    if (b.replies !== a.replies)
      parts.push(signed(b.replies - a.replies, 'reply').replace('replys', 'replies'));
    if (parts.length === 0 && a.rest !== b.rest) parts.push('text edited');
    if (a.layout !== b.layout) parts.push('scenes moved');
  }
  if (prev.characters !== next.characters) parts.push('characters edited');
  if (prev.endings !== next.endings) parts.push('endings edited');
  const intro = introChange(prev.intro ?? null, next.intro ?? null);
  if (intro) parts.push(intro);
  return parts.length ? parts.join(', ') : 'No changes';
}

/** "intro: 1 screen edited", "intro added", … (screens matched by id). */
function introChange(prev: string | null, next: string | null): string | undefined {
  if (prev === next) return undefined;
  if (prev === null) return 'intro added';
  if (next === null) return 'intro removed';
  const a = parseIntro(prev);
  const b = parseIntro(next);
  if (!a.ok || !b.ok) return 'intro edited';
  const before = new Map<string, string>();
  for (const s of a.value.screens) if (!before.has(s.id)) before.set(s.id, s.text);
  const after = new Map<string, string>();
  for (const s of b.value.screens) if (!after.has(s.id)) after.set(s.id, s.text);
  const added = [...after.keys()].filter((id) => !before.has(id)).length;
  const deleted = [...before.keys()].filter((id) => !after.has(id)).length;
  const edited = [...after].filter(([id, t]) => before.has(id) && before.get(id) !== t).length;
  const order = (m: Map<string, string>, other: Map<string, string>) =>
    [...m.keys()].filter((id) => other.has(id)).join('\u0000');
  const parts: string[] = [];
  if (added) parts.push(`${plural(added, 'screen')} added`);
  if (deleted) parts.push(`${plural(deleted, 'screen')} deleted`);
  if (edited) parts.push(`${plural(edited, 'screen')} edited`);
  if (order(before, after) !== order(after, before)) parts.push('screens reordered');
  return parts.length ? `intro: ${parts.join(', ')}` : 'intro edited';
}
