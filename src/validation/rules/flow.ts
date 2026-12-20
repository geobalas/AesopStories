/** FLOW001–FLOW005: where the story goes. */
import type { ChoiceItem, CondItem, Item } from '../../semantics';
import type { Ctx } from '../context';

/** Calls `visit` for every item list: scene bodies, reply bodies and condition branches. */
export function forEachList(items: Item[], visit: (list: Item[]) => void): void {
  visit(items);
  for (const it of items) {
    if (it.t === 'choice') forEachList(it.body, visit);
    else if (it.t === 'cond') for (const b of it.branches) forEachList(b.body, visit);
  }
}

/** Consecutive replies starting at `i` (tag-only lines between them are allowed). */
export function choiceRun(list: Item[], i: number): { run: ChoiceItem[]; end: number } {
  const run: ChoiceItem[] = [];
  let j = i;
  while (j < list.length && (list[j]!.t === 'choice' || list[j]!.t === 'tagline')) {
    const it = list[j]!;
    if (it.t === 'choice') run.push(it);
    j++;
  }
  while (j > i && list[j - 1]!.t === 'tagline') j--;
  return { run, end: j };
}

/**
 * Whether every path through `list` ends with a divert, END/DONE, or replies
 * that all end. Unknown Ink (raw) counts as ending, to avoid false alarms.
 */
export function terminates(list: Item[]): boolean {
  for (let i = 0; i < list.length; i++) {
    const it = list[i]!;
    switch (it.t) {
      case 'divert':
      case 'raw':
        return true;
      case 'message':
        if (it.divert) return true;
        break;
      case 'cond':
        if (condTerminates(it)) return true;
        break;
      case 'choice': {
        const { run, end } = choiceRun(list, i);
        if (run.every((c) => c.divert !== undefined || terminates(c.body))) return true;
        if (list[end]?.t !== 'gather') return false;
        i = end; // replies that don't end continue after the rejoin point
        break;
      }
    }
  }
  return false;
}

function condTerminates(c: CondItem): boolean {
  return c.branches.some((b) => b.isElse) && c.branches.every((b) => terminates(b.body));
}

export function flowRules(ctx: Ctx): void {
  const { story, graph } = ctx;

  // FLOW001: missing targets.
  for (const e of graph.edges) {
    if (!e.missing || e.kind === 'unlock') continue;
    const name = e.target?.raw ?? e.to;
    ctx.add(
      'FLOW001',
      'error',
      `This goes to “${name}”, which doesn't exist. Create the scene, or choose another.`,
      ctx.at(e.fromItem, e.from),
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
        ? [{ label: 'Create scene', op: { type: 'createScene', name, after: e.from } }]
        : undefined,
    );
  }

  // FLOW002: unreachable scenes.
  const byName = new Map(story.knots.map((k) => [k.name, k]));
  for (const name of graph.unreachable) {
    const k = byName.get(name);
    if (k)
      ctx.add(
        'FLOW002',
        'warning',
        'Nothing leads to this scene, so players never reach it.',
        ctx.at(k.cstId, k.name),
      );
  }

  for (const k of story.knots) {
    // FLOW003: running out of content.
    if (!k.hasParams) {
      const entry = k.body.length > 0 || k.stitches.length === 0 ? k.body : k.stitches[0]!.body;
      if (!terminates(entry)) {
        ctx.add(
          'FLOW003',
          'warning',
          'This scene can run out of messages: some paths end without a reply, a “go to scene” or an ending.',
          ctx.at(k.cstId, k.name),
        );
      }
      for (const s of k.stitches) {
        if (s.hasParams || (k.body.length === 0 && s === k.stitches[0])) continue;
        if (!terminates(s.body)) {
          ctx.add(
            'FLOW003',
            'warning',
            `The section “${s.name}” can run out of messages: some paths end without a reply, a “go to scene” or an ending.`,
            ctx.at(s.cstId, k.name),
          );
        }
      }
    }

    const lists = [k.body, ...k.stitches.map((s) => s.body)];
    for (const top of lists) {
      forEachList(top, (list) => {
        for (let i = 0; i < list.length; i++) {
          const it = list[i]!;
          // FLOW004: an ending must be followed by -> END.
          if (
            (it.t === 'tagline' || it.t === 'message') &&
            it.tags.some((t) => t.name === 'ending')
          ) {
            const sameLine = it.t === 'message' && it.divert?.kind === 'end';
            let j = i + 1;
            while (list[j]?.t === 'tagline') j++;
            const next = list[j];
            if (!sameLine && !(next?.t === 'divert' && next.target.kind === 'end')) {
              ctx.add(
                'FLOW004',
                'warning',
                'After an ending, add “-> END” so the story stops there.',
                ctx.at(it.cstId, k.name),
              );
            }
          }
          // FLOW005: every reply in a group is conditional.
          if (it.t === 'choice' && (i === 0 || !isChoiceOrTag(list[i - 1]))) {
            const { run } = choiceRun(list, i);
            if (run.length > 0 && run.every((c) => c.condition !== undefined)) {
              ctx.add(
                'FLOW005',
                'info',
                'Every reply here has a condition. If none of them is true, the player is stuck.',
                ctx.at(it.cstId, k.name),
              );
            }
          }
        }
      });
    }
  }
}

const isChoiceOrTag = (it: Item | undefined) => it?.t === 'choice' || it?.t === 'tagline';
