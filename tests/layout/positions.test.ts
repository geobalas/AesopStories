import { describe, expect, it } from 'vitest';
import { readLayout } from '../../src/layout';
import { parse } from '../../src/syntax';

const H = '// ═══ story-graph · editor layout · safe to delete ═══';

describe('readLayout', () => {
  it('reads version, roots and positions, and keeps unknown entries', () => {
    const src = `A\n${H}\n// @layout v1\n// @root anna start\n// @pos start 0 40\n// @pos start 9 9\n// @pos bad x 1\n// @future x\n// plain\n`;
    const layout = readLayout(parse(src).cst);
    expect(layout.present).toBe(true);
    expect(layout.version).toBe('v1');
    expect(layout.roots.map((r) => [r.contact, r.knot])).toEqual([['anna', 'start']]);
    expect([...layout.positions].map(([k, p]) => [k, p.x, p.y])).toEqual([['start', 0, 40]]);
    expect(layout.unknown).toHaveLength(3);
  });

  it('is empty without a block', () => {
    const layout = readLayout(parse('A\n').cst);
    expect(layout.present).toBe(false);
    expect(layout.positions.size).toBe(0);
  });
});
