/** INK001–INK002: inkjs compiler errors and warnings, mapped to lines and items. */
import type { CompilerMessage } from '../../compiler/compile';
import type { Ctx } from '../context';
import type { ProblemLocation } from '../types';

/** The innermost item on a line, else its scene, else just the line. */
export function locateLine(ctx: Ctx, line: number): ProblemLocation {
  const src = ctx.input.src;
  let offset = 0;
  for (let n = 1; n < line && offset !== -1; n++) {
    offset = src.indexOf('\n', offset);
    if (offset !== -1) offset++;
  }
  if (offset === -1) offset = src.length;
  let best: { cstId: number; size: number; knot?: string } | undefined;
  for (const { item, knot } of ctx.items) {
    const node = ctx.nodes.get(item.cstId);
    if (!node || node.span.start > offset || offset >= node.span.end) continue;
    const size = node.span.end - node.span.start;
    if (!best || size < best.size) best = { cstId: item.cstId, size, ...(knot ? { knot } : {}) };
  }
  if (best)
    return { file: 'ink', line, cstId: best.cstId, ...(best.knot ? { knot: best.knot } : {}) };
  const k = ctx.input.doc.knots.find((n) => n.span.start <= offset && offset < n.span.end);
  if (k) {
    const model = ctx.story.knots.find((m) => m.name === k.name);
    return { file: 'ink', line, knot: k.name, ...(model ? { cstId: model.cstId } : {}) };
  }
  return { file: 'ink', line };
}

export function compilerRules(ctx: Ctx, messages: readonly CompilerMessage[]): void {
  for (const m of messages) {
    if (m.severity === 'todo') continue;
    const loc = m.line !== undefined ? locateLine(ctx, m.line) : { file: 'ink' as const, line: 1 };
    ctx.add(
      m.severity === 'error' ? 'INK001' : 'INK002',
      m.severity,
      `Ink compiler: ${m.message}`,
      loc,
    );
  }
}
