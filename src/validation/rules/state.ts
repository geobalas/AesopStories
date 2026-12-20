/** STATE001–STATE002: story facts (VARs) that are never changed or never checked. */
import type { Ctx } from '../context';

export function stateRules(ctx: Ctx): void {
  const { usage } = ctx.input.analysis;
  for (const v of ctx.story.vars) {
    if (v.isConst) continue;
    const reads = (usage.varReads.get(v.name)?.length ?? 0) > 0;
    const writes = (usage.varWrites.get(v.name)?.length ?? 0) > 0;
    if (reads && !writes) {
      ctx.add(
        'STATE001',
        'info',
        `“${v.name}” is checked but never changed, so it's always ${v.value}.`,
        ctx.at(v.cstId),
      );
    } else if (writes && !reads) {
      ctx.add('STATE002', 'info', `“${v.name}” is changed but never checked.`, ctx.at(v.cstId));
    }
  }
}
