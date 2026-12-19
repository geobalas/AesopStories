import { describe, expect, it } from 'vitest';
import { buildSymbolTable, exprRefs, resolveTarget } from '../../src/semantics';
import { parse } from '../../src/syntax';
import { analyseSrc } from './helpers';

const SRC = [
  'VAR v = 1',
  '=== a ===',
  '* (top_label) [x]',
  '- (g) G',
  '= s1',
  '- (inner) I',
  '=== b ===',
  '= s1',
  'B',
  '=== a ===',
  'duplicate',
  '',
].join('\n');
const table = buildSymbolTable(parse(SRC).cst);

describe('symbols', () => {
  it('collects knots, stitches, labels and vars (first duplicate wins)', () => {
    expect([...table.knots.keys()]).toEqual(['a', 'b']);
    const a = table.knots.get('a')!;
    expect([...a.stitches.keys()]).toEqual(['s1']);
    expect([...a.labels].map(([n, l]) => [n, l.stitch])).toEqual([
      ['top_label', undefined],
      ['g', undefined],
      ['inner', 's1'],
    ]);
    expect([...table.vars.keys()]).toEqual(['v']);
  });

  it('resolves divert targets like Ink', () => {
    const r = (raw: string, knot?: string, stitch?: string) =>
      resolveTarget(table, raw, { knot, stitch });
    expect(r('END').kind).toBe('end');
    expect(r('DONE').kind).toBe('done');
    expect(r('b')).toEqual({ raw: 'b', kind: 'knot', knot: 'b' });
    expect(r('g', 'a')).toMatchObject({ kind: 'label', knot: 'a', label: 'g' });
    expect(r('s1', 'a')).toMatchObject({ kind: 'stitch', knot: 'a', stitch: 's1' });
    expect(r('s1', 'b')).toMatchObject({ kind: 'stitch', knot: 'b' });
    expect(r('a.s1')).toMatchObject({ kind: 'stitch', knot: 'a', stitch: 's1' });
    expect(r('a.g')).toMatchObject({ kind: 'label', knot: 'a', label: 'g' });
    expect(r('a.s1.inner')).toMatchObject({
      kind: 'label',
      knot: 'a',
      stitch: 's1',
      label: 'inner',
    });
    expect(r('s1.inner', 'a')).toMatchObject({ kind: 'label', knot: 'a', label: 'inner' });
    for (const bad of ['nope', 'a.nope', 'a.s1.g', 'x.y', 'g'])
      expect(r(bad).kind, bad).toBe('unknown');
  });

  it('extracts identifiers from expressions', () => {
    expect(exprRefs('body_location == "main" and not searched_body')).toEqual([
      'body_location',
      'searched_body',
    ]);
    expect(exprRefs('TURNS_SINCE(-> hub) > 2 or knot.stitch')).toEqual(['hub', 'knot.stitch']);
    expect(exprRefs('x == "a \\" b" || true || 1.5 mod y')).toEqual(['x', 'y']);
    expect(exprRefs('')).toEqual([]);
  });

  it('indexes usage across every item kind', () => {
    const { usage } = analyseSrc(
      [
        'VAR a = 1',
        'VAR b = 2',
        'VAR unused = 0',
        '=== k ===',
        'Hi {a} {&x|{b: y}} -> j',
        '* {a} [Go {b}] -> j',
        '  ~ b = a + 1',
        '~ f(b)',
        '{k > 1 and a:',
        '  -> j',
        '}',
        '=== j ===',
        '~ a++',
        '',
      ].join('\n'),
    );
    expect([...usage.varReads.keys()].sort()).toEqual(['a', 'b']);
    expect([...usage.varWrites.keys()].sort()).toEqual(['a', 'b']);
    expect(usage.knotReads.get('k')).toHaveLength(1);
    expect(usage.diverts.get('j')).toHaveLength(3);
    expect(usage.varReads.has('unused')).toBe(false);
  });
});
