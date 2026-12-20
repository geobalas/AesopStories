/** CON001–CON003: characters' status (dead, busy, locked) over the story. */
import type { Item, Tag } from '../../semantics';
import type { Ctx } from '../context';

const tagsOf = (item: Item): Tag[] =>
  item.t === 'message' || item.t === 'tagline' || item.t === 'choice' ? item.tags : [];
const argOf = (item: Item, name: string) =>
  tagsOf(item)
    .filter((t) => t.name === name && t.variant !== undefined)
    .map((t) => t.args[0]!);

export function continuityRules(ctx: Ctx): void {
  // CON001: messages after a kill, path by path within a scene.
  const warned = new Set<number>();
  const walk = (list: Item[], killed: Set<string>, knot: string): Set<string> => {
    let k = new Set(killed);
    for (let i = 0; i < list.length; i++) {
      const it = list[i]!;
      if (it.t === 'message' && it.from && k.has(it.from) && !warned.has(it.cstId)) {
        warned.add(it.cstId);
        ctx.add(
          'CON001',
          'warning',
          `${ctx.nameOf(it.from)} sends a message after dying earlier in this scene (# kill).`,
          ctx.at(it.cstId, knot),
        );
      }
      for (const id of argOf(it, 'kill')) k.add(id);
      if (it.t === 'choice') {
        const out = new Set(k);
        let j = i;
        for (; j < list.length && (list[j]!.t === 'choice' || list[j]!.t === 'tagline'); j++) {
          const c = list[j]!;
          if (c.t === 'choice') for (const id of walk(c.body, k, knot)) out.add(id);
          else for (const id of argOf(c, 'kill')) out.add(id);
        }
        k = out;
        i = j - 1;
      } else if (it.t === 'cond') {
        const out = it.branches.some((b) => b.isElse) ? new Set<string>() : new Set(k);
        for (const b of it.branches) for (const id of walk(b.body, k, knot)) out.add(id);
        k = out;
      }
    }
    return k;
  };
  for (const knot of ctx.story.knots) {
    walk(knot.body, new Set(), knot.name);
    for (const s of knot.stitches) walk(s.body, new Set(), knot.name);
  }

  // CON002: untimed busy with no free anywhere.
  const freed = new Set(ctx.items.flatMap(({ item }) => argOf(item, 'free')));
  for (const { item, knot } of ctx.items) {
    for (const t of tagsOf(item)) {
      if (t.name === 'busy' && t.variant === 0 && !freed.has(t.args[0]!)) {
        const id = t.args[0]!;
        ctx.add(
          'CON002',
          'warning',
          `${ctx.nameOf(id)} is busy until freed, but nothing frees them. Add “# free:${id}” later, or give the busy a duration.`,
          ctx.at(item.cstId, knot),
        );
      }
    }
  }

  // CON003: messages from a contact who is never available.
  if (!ctx.contacts) return;
  const unlocked = new Set(ctx.items.flatMap(({ item }) => argOf(item, 'unlock')));
  const locked = new Set(
    ctx.contacts.filter((c) => !c.startsUnlocked && !unlocked.has(c.id)).map((c) => c.id),
  );
  for (const { item, knot } of ctx.items) {
    if (item.t === 'message' && item.from && locked.has(item.from)) {
      locked.delete(item.from);
      ctx.add(
        'CON003',
        'warning',
        `${ctx.nameOf(item.from)} doesn't start unlocked and nothing unlocks them (# unlock:${item.from}), so the player never sees their messages.`,
        ctx.at(item.cstId, knot),
      );
    }
  }
}
