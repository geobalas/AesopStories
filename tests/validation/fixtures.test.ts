import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from '../../src/syntax';
import { brief, fixtureProblems } from './helpers';

describe('fixtures', () => {
  it('broken: exactly the expected problems, covering every rule', () => {
    const expected = readFileSync('fixtures/broken/expected-problems.txt', 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    const actual = brief(fixtureProblems('fixtures/broken'));
    expect([...actual].sort()).toEqual([...expected].sort());
    const rules = new Set(actual.map((a) => a.split(' ')[0]));
    expect([...rules].sort()).toEqual(
      [
        'INK001',
        'INK002',
        'SYN001',
        'TAG001',
        'TAG002',
        'TAG003',
        'TAG004',
        'TAG005',
        'TAG006',
        'TAG007',
        'TAG008',
        'FLOW001',
        'FLOW002',
        'FLOW003',
        'FLOW004',
        'FLOW005',
        'CHO001',
        'STATE001',
        'STATE002',
        'CON001',
        'CON002',
        'CON003',
        'LAY001',
        'JSON001',
        'INTRO003',
      ].sort(),
    );
  });

  it('anna and two-characters: no errors or warnings (infos listed)', () => {
    expect(brief(fixtureProblems('fixtures/anna'))).toEqual(['FLOW005 ink:128']);
    expect(brief(fixtureProblems('fixtures/two-characters'))).toEqual([]);
  });

  it('compiler errors map to the item on their line', () => {
    const problems = fixtureProblems('fixtures/broken');
    const nowhere = problems.find((p) => p.rule === 'INK001' && p.message.includes('nowhere'))!;
    expect(nowhere.message).toBe("Ink compiler: Divert target not found: '-> nowhere'");
    expect(nowhere.location).toMatchObject({ file: 'ink', line: 25, knot: 'sam_start' });
    const src = readFileSync('fixtures/broken/story.ink', 'utf8');
    const { cst } = parse(src);
    const node = (function find(
      n: typeof cst | (typeof cst)['children'][number],
    ): { span: { start: number; end: number } } | undefined {
      if (n.id === nowhere.location.cstId) return n;
      for (const c of n.children) {
        const f = find(c);
        if (f) return f;
      }
      return undefined;
    })(cst)!;
    expect(src.slice(node.span.start, node.span.end)).toBe('+ [Somewhere new] -> nowhere\n');
    const loose = problems.find((p) => p.rule === 'INK002')!;
    expect(loose.location).toMatchObject({ knot: 'lonely', line: 46 });
  });

  it('problem ids are unique and the list is sorted by severity', () => {
    const problems = fixtureProblems('fixtures/broken', false);
    expect(new Set(problems.map((p) => p.id)).size).toBe(problems.length);
    const order = problems.map((p) => p.severity);
    expect(order).toEqual(
      [...order].sort(
        (a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b),
      ),
    );
  });
});
