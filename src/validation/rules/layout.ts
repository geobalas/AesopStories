/** LAY001: layout entries for scenes that don't exist. */
import type { Ctx } from '../context';

export function layoutRules(ctx: Ctx): void {
  const knots = new Set(ctx.story.knots.map((k) => k.name));
  const { positions, roots } = ctx.story.layout;
  const entries = [
    ...[...positions]
      .filter(([k]) => !knots.has(k))
      .map(([knot, p]) => ({ knot, cstId: p.cstId, what: 'a position' })),
    ...roots
      .filter((r) => !knots.has(r.knot))
      .map((r) => ({ knot: r.knot, cstId: r.cstId, what: `the start of ${r.contact}` })),
  ].sort((a, b) => a.cstId - b.cstId);
  for (const e of entries) {
    ctx.add(
      'LAY001',
      'info',
      `The editor layout has ${e.what} for “${e.knot}”, which doesn't exist.`,
      { ...ctx.at(e.cstId), knot: undefined },
      [{ label: 'Remove', op: { type: 'removeLayoutLines', cstIds: [e.cstId] } }],
    );
  }
}
