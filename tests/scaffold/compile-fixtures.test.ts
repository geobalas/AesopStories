import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileInk, findStoryFiles } from '../../scripts/compile-fixtures';

describe('compile-fixtures script', () => {
  it('finds the compilable fixtures and skips syntax-torture.ink', () => {
    const files = findStoryFiles('fixtures').map((f) => f.replaceAll('\\', '/'));
    expect(files).toContain('fixtures/anna/story.ink');
    expect(files).toContain('fixtures/two-characters/story.ink');
    expect(files.some((f) => f.endsWith('syntax-torture.ink'))).toBe(false);
  });

  it.each(['fixtures/anna/story.ink', 'fixtures/two-characters/story.ink'])(
    '%s compiles with zero errors',
    (file) => {
      const result = compileInk(readFileSync(file, 'utf8'), file);
      expect(result.errors).toEqual([]);
    },
  );

  it('reports compile errors instead of throwing', () => {
    const result = compileInk('Hello\n-> nowhere\n', 'inline.ink');
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('nowhere');
  });
});
