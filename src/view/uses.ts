/**
 * Where characters and endings are used (docs/UI_SPEC.md §7): the items whose
 * tags name them, and how many messages each character sends. Pure.
 */
import { CONTACT_TAGS } from '../format/contract';
import type { Item, Story } from '../semantics';

export interface Use {
  knot: string;
  cstId: number;
  /** A short description: the message text, or the tag. */
  text: string;
}

function walk(story: Story, visit: (it: Item, knot: string) => void) {
  const go = (items: Item[], knot: string) => {
    for (const it of items) {
      visit(it, knot);
      if (it.t === 'choice') go(it.body, knot);
      if (it.t === 'cond') it.branches.forEach((b) => go(b.body, knot));
    }
  };
  for (const k of story.knots) {
    go(k.body, k.name);
    k.stitches.forEach((s) => go(s.body, k.name));
  }
}

const describe = (it: Item, tag: string): string =>
  it.t === 'message' && it.text.plain.trim()
    ? `“${it.text.plain.trim().slice(0, 40)}”`
    : it.t === 'choice'
      ? `reply “${it.label.slice(0, 32)}”`
      : `#${tag}`;

function tagUses(story: Story, match: (name: string, arg: string | undefined) => boolean): Use[] {
  const out: Use[] = [];
  walk(story, (it, knot) => {
    if (!('tags' in it)) return;
    const tag = it.tags.find((t) => match(t.name, t.args[0]));
    if (tag) out.push({ knot, cstId: it.cstId, text: describe(it, tag.raw.trim()) });
  });
  return out;
}

/** Items with a tag that names the character (`from`, `unlock`, `busy`, `free`, `kill`). */
export const characterUses = (story: Story, id: string) =>
  tagUses(story, (name, arg) => CONTACT_TAGS.includes(name) && arg === id);

/** Items with `# ending:<id>`. */
export const endingUses = (story: Story, id: string) =>
  tagUses(story, (name, arg) => name === 'ending' && arg === id);

/** Messages sent by each character. */
export function messageCounts(story: Story): Map<string, number> {
  const counts = new Map<string, number>();
  walk(story, (it) => {
    if (it.t === 'message' && it.from) counts.set(it.from, (counts.get(it.from) ?? 0) + 1);
  });
  return counts;
}
