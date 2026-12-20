/**
 * A one-line, plain-words summary of what changed between two versions
 * ("+3 messages, 1 scene renamed"), shown in the Versions panel.
 */
import type { Sources } from '../edits/patch';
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
  return parts.length ? parts.join(', ') : 'No changes';
}
