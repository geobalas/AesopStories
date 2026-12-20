import { describe, expect, it } from 'vitest';
import { mapOffset } from '../../src/edits';
import { itemAtOffset } from '../../src/view/select';
import { deriveSrc } from './helpers';

describe('itemAtOffset', () => {
  const src =
    '-> a\n=== a ===\nHi # from:s\n* [x]\n  In # from:s\n= st\n{c:\n  Deep # from:s\n}\n=== b ===\n';
  const d = deriveSrc(src);
  const at = (text: string) => itemAtOffset(d.analysis.story.knots, d.nodes, src.indexOf(text));
  const text = (r: ReturnType<typeof at>) => {
    const n = r?.cstId !== undefined ? d.nodes.get(r.cstId) : undefined;
    return n ? src.slice(n.span.start, n.span.end).trim() : r?.knot;
  };
  it('finds the innermost item, else the scene', () => {
    expect(text(at('Hi'))).toBe('Hi # from:s');
    expect(text(at('In #'))).toBe('In # from:s');
    expect(text(at('Deep'))).toBe('Deep # from:s');
    expect(at('=== a')).toEqual({ knot: 'a' });
    expect(at('=== b')).toEqual({ knot: 'b' });
    expect(at('-> a')).toBeNull();
  });
});

describe('mapOffset', () => {
  const p = (start: number, end: number, text: string) => ({
    file: 'ink' as const,
    start,
    end,
    text,
  });
  it('shifts by edits before the offset, in any order', () => {
    expect(mapOffset(10, [p(12, 14, 'x'), p(2, 4, 'abcd')])).toBe(12);
    expect(mapOffset(10, [p(10, 10, 'ins')])).toBe(13);
    expect(mapOffset(10, [p(8, 12, 'y'), p(0, 0, 'zz')])).toBe(10);
    expect(mapOffset(10, [{ file: 'characters', start: 0, end: 0, text: 'x' }])).toBe(10);
  });
});
