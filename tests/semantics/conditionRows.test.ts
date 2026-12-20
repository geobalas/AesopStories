import { describe, expect, it } from 'vitest';
import { parseCondition, printCondition, type ConditionRows } from '../../src/semantics';

const rows = (join: 'and' | 'or', ...r: ConditionRows['rows']): ConditionRows => ({
  join,
  rows: r,
});

describe('parseCondition', () => {
  it('reads the shapes the builder writes', () => {
    expect(parseCondition('weapon == "none"')).toEqual(
      rows('and', { subject: 'weapon', op: '==', value: '"none"' }),
    );
    expect(parseCondition('searched_body')).toEqual(
      rows('and', { subject: 'searched_body', op: 'true' }),
    );
    expect(parseCondition('not searched_body')).toEqual(
      rows('and', { subject: 'searched_body', op: 'false' }),
    );
    expect(parseCondition('marek_trusts > 0')).toEqual(
      rows('and', { subject: 'marek_trusts', op: '>', value: '0' }),
    );
    expect(parseCondition('a_barricade == 1')).toEqual(
      rows('and', { subject: 'a_barricade', op: '==', value: '1' }),
    );
    expect(parseCondition('body_location == "main" and not searched_body')).toEqual(
      rows(
        'and',
        { subject: 'body_location', op: '==', value: '"main"' },
        { subject: 'searched_body', op: 'false' },
      ),
    );
    expect(parseCondition('x or y != -2.5')).toEqual(
      rows('or', { subject: 'x', op: 'true' }, { subject: 'y', op: '!=', value: '-2.5' }),
    );
  });

  it('accepts the other spellings Ink allows', () => {
    expect(parseCondition('!a && b>=3')).toEqual(
      rows('and', { subject: 'a', op: 'false' }, { subject: 'b', op: '>=', value: '3' }),
    );
    expect(parseCondition('a||b')).toEqual(
      rows('or', { subject: 'a', op: 'true' }, { subject: 'b', op: 'true' }),
    );
    expect(parseCondition('knot.stitch')).toEqual(
      rows('and', { subject: 'knot.stitch', op: 'true' }),
    );
    expect(parseCondition('flag == false')).toEqual(
      rows('and', { subject: 'flag', op: '==', value: 'false' }),
    );
    expect(parseCondition('name == "say \\"hi\\""')).toEqual(
      rows('and', { subject: 'name', op: '==', value: '"say \\"hi\\""' }),
    );
  });

  it('gives up on anything else (it stays as Advanced text)', () => {
    for (const e of [
      '',
      'a and b or c',
      '(a)',
      'not (a and b)',
      'a == b',
      'a + 1 > 2',
      'f(x)',
      'not a == 1',
      'a ? "x"',
      'a mod 2 == 0',
      'true',
      'a ==',
      '"x" == a',
      'a == "unterminated',
      'a b',
    ]) {
      expect(parseCondition(e), e).toBeNull();
    }
  });
});

describe('printCondition', () => {
  it('writes Ink in the documented style', () => {
    expect(
      printCondition(
        rows(
          'and',
          { subject: 'body_location', op: '==', value: '"main"' },
          { subject: 'searched_body', op: 'false' },
          { subject: 'gary', op: 'true' },
        ),
      ),
    ).toBe('body_location == "main" and not searched_body and gary');
    expect(printCondition(rows('or', { subject: 'n', op: '<=', value: '3' }))).toBe('n <= 3');
  });

  it('round-trips: print(parse(x)) is x for builder-style text, parse(print(r)) is r', () => {
    for (const e of [
      'weapon == "none"',
      'not searched_body',
      'a and b',
      'a or not b or c > 1',
      'hub == 1',
      'hub > 1',
    ]) {
      expect(printCondition(parseCondition(e)!)).toBe(e);
    }
    const r = rows('or', { subject: 'a', op: '!=', value: '"x y"' }, { subject: 'b', op: 'false' });
    expect(parseCondition(printCondition(r))).toEqual(r);
  });
});

describe('fact types and text values', () => {
  it('types a fact by its starting value', async () => {
    const { factType } = await import('../../src/semantics');
    expect(['true', '0', '-1.5', '"none"', 'LIST', 'a + 1'].map(factType)).toEqual([
      'bool',
      'number',
      'number',
      'text',
      'other',
      'other',
    ]);
  });

  it('quotes and unquotes text', async () => {
    const { quoteText, unquoteText } = await import('../../src/semantics');
    expect(quoteText('say "hi" \\o/')).toBe('"say \\"hi\\" \\\\o/"');
    expect(unquoteText(quoteText('say "hi" \\o/'))).toBe('say "hi" \\o/');
  });
});
