/** SYN001: Ink the editor doesn't understand, kept as raw text. */
import type { Ctx } from '../context';

export function syntaxRules(ctx: Ctx): void {
  for (const d of ctx.input.diagnostics) {
    const loc =
      d.nodeId !== undefined
        ? ctx.at(d.nodeId)
        : { file: 'ink' as const, line: ctx.lineAt(d.span.start) };
    if (d.nodeId === undefined) {
      // Find the scene by offset.
      const knot = ctx.input.doc.knots.find(
        (k) => k.span.start <= d.span.start && d.span.start < k.span.end,
      );
      if (knot) Object.assign(loc, { knot: knot.name });
    }
    ctx.add('SYN001', d.severity, d.message, loc);
  }
}
