/** CHO001: a reply label without brackets is also sent as a message. */
import type { Ctx } from '../context';

export function choiceRules(ctx: Ctx): void {
  for (const { item, knot } of ctx.items) {
    if (item.t === 'choice' && item.labelStyle === 'plain') {
      ctx.add(
        'CHO001',
        'warning',
        "This reply's text isn't in [brackets], so the game also sends it as a message. Put it in brackets unless you want that.",
        ctx.at(item.cstId, knot),
      );
    }
  }
}
