import { describe, expect, it } from 'vitest';
import {
  checkTiling,
  findById,
  lineOf,
  lineStarts,
  nodeAt,
  pathAt,
  spanText,
} from '../../src/syntax';
import type { CstNode, TokNode } from '../../src/syntax';
import { FIXTURES, parseChecked, readFixture } from './helpers';

describe('spans', () => {
  it('every fixture CST satisfies the tiling invariant', () => {
    for (const file of FIXTURES) {
      const src = readFixture(file);
      expect(checkTiling(parseChecked(src).cst, src), file).toEqual([]);
    }
  });

  it('checkTiling reports gaps, overlaps and wrong leaf text', () => {
    const src = 'ab';
    const leaf = (id: number, start: number, end: number, text: string): TokNode => ({
      id,
      kind: 'Tok',
      role: 'name',
      span: { start, end },
      children: [],
      text,
    });
    const doc = (children: CstNode[]): CstNode => ({
      id: 0,
      kind: 'Document',
      span: { start: 0, end: 2 },
      children,
      knots: [],
    });
    expect(checkTiling(doc([leaf(1, 0, 1, 'a'), leaf(2, 1, 2, 'b')]), src)).toEqual([]);
    expect(checkTiling(doc([leaf(1, 0, 1, 'a')]), src)).toHaveLength(1);
    expect(checkTiling(doc([leaf(1, 0, 2, 'ab'), leaf(2, 1, 2, 'b')]), src).length).toBeGreaterThan(
      0,
    );
    expect(checkTiling(doc([leaf(1, 0, 1, 'x'), leaf(2, 1, 2, 'b')]), src)).toHaveLength(1);
    expect(checkTiling(doc([leaf(1, 0, 1, 'a'), leaf(2, 1, 2, 'b')]), 'abc')).toHaveLength(1);
  });

  it('finds nodes by offset and id', () => {
    const src = '=== k ===\nHello # from:anna\n';
    const { cst } = parseChecked(src);
    const at = nodeAt(cst, src.indexOf('anna'));
    expect(at.kind).toBe('Tok');
    expect(spanText(src, at.span)).toBe('from:anna');
    expect(pathAt(cst, src.indexOf('anna')).map((n) => n.kind)).toEqual([
      'Document',
      'Knot',
      'ContentLine',
      'Tag',
      'Tok',
    ]);
    expect(findById(cst, at.id)).toBe(at);
    expect(findById(cst, -1)).toBeUndefined();
  });

  it('maps offsets to 1-based lines', () => {
    const src = 'a\nbc\r\n\nd';
    const starts = lineStarts(src);
    expect(starts).toEqual([0, 2, 6, 7]);
    expect([0, 1, 2, 4, 5, 6, 7, 8].map((o) => lineOf(starts, o))).toEqual([
      1, 1, 2, 2, 2, 3, 4, 4,
    ]);
  });
});
