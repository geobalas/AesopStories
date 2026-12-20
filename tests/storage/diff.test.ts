import { describe, expect, it } from 'vitest';
import { diffLines, sideBySide, splitLines } from '../../src/storage/diff';

describe('line diff', () => {
  it('splits lines with LF or CRLF, ignoring the final newline', () => {
    expect(splitLines('')).toEqual([]);
    expect(splitLines('a\r\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\n\n')).toEqual(['a', '']);
  });

  it('finds a minimal edit script', () => {
    const a = ['a', 'b', 'c', 'a', 'b', 'b', 'a'];
    const b = ['c', 'b', 'a', 'b', 'a', 'c'];
    const ops = diffLines(a, b);
    expect(ops.filter((o) => o.k !== 'add').map((o) => o.text)).toEqual(a);
    expect(ops.filter((o) => o.k !== 'del').map((o) => o.text)).toEqual(b);
    expect(ops.filter((o) => o.k !== 'same')).toHaveLength(5);
    expect(diffLines([], ['x'])).toEqual([{ k: 'add', text: 'x' }]);
    expect(diffLines(['x'], [])).toEqual([{ k: 'del', text: 'x' }]);
    expect(diffLines(['x'], ['x'])).toEqual([{ k: 'same', text: 'x' }]);
  });

  it('builds side-by-side rows with changes paired and long unchanged runs folded', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n') + '\n';
    const after = before.replace('line 10\n', 'LINE 10\nextra\n').replace('line 19\n', '');
    const rows = sideBySide(before, after);
    expect(rows.map((r) => r.kind)).toEqual([
      'fold',
      'same',
      'same',
      'same',
      'change',
      'add',
      'same',
      'same',
      'same',
      'fold',
      'same',
      'same',
      'same',
      'del',
    ]);
    expect(rows[0]).toEqual({ kind: 'fold', hidden: 7 });
    expect(rows[4]).toEqual({
      kind: 'change',
      left: { n: 11, text: 'line 10' },
      right: { n: 11, text: 'LINE 10' },
    });
    expect(rows[5]).toEqual({ kind: 'add', right: { n: 12, text: 'extra' } });
    expect(rows.at(-1)).toEqual({ kind: 'del', left: { n: 20, text: 'line 19' } });
    expect(sideBySide('a\nb\n', 'a\nb\n')).toEqual([{ kind: 'fold', hidden: 2 }]);
  });
});
