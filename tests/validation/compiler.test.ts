import { describe, expect, it } from 'vitest';
import { compileInk, parseCompilerMessage } from '../../src/compiler/compile';
import { compilerProblems } from '../../src/validation';
import { derive } from '../../src/view/derive';

describe('compiler messages', () => {
  it('parses line numbers and prefixes', () => {
    expect(
      parseCompilerMessage("ERROR: line 4: Divert target not found: '-> x'", 'error'),
    ).toMatchObject({
      line: 4,
      message: "Divert target not found: '-> x'",
    });
    expect(parseCompilerMessage("WARNING: 'story.ink' line 9: Loose end", 'warning')).toMatchObject(
      {
        line: 9,
        message: 'Loose end',
      },
    );
    expect(parseCompilerMessage('ERROR: Something odd', 'error')).toEqual({
      severity: 'error',
      message: 'Something odd',
      raw: 'ERROR: Something odd',
    });
  });

  it('compiles valid Ink to JSON and reports TODOs separately', () => {
    const out = compileInk('Hello\nTODO: later\n-> END\n');
    expect(out.json).toContain('Hello');
    expect(out.messages).toEqual([expect.objectContaining({ severity: 'todo', line: 2 })]);
    expect(compileInk('-> nowhere\n').json).toBeUndefined();
  });

  it('locates lines: the innermost item, else the scene, else just the line', () => {
    const ink = 'VAR x = 1\n\n=== a ===\nHi\n\n* [Go] -> a\n';
    const d = derive({ ink, characters: '', endings: '', intro: null });
    const at = (line: number) =>
      compilerProblems(d.validation, [{ severity: 'error', line, message: 'm', raw: 'm' }])[0]!
        .location;
    const knot = d.analysis.story.knots[0]!;
    expect(at(6)).toMatchObject({ line: 6, knot: 'a', cstId: knot.body[1]!.cstId });
    expect(at(5)).toEqual({ file: 'ink', line: 5, knot: 'a', cstId: knot.cstId });
    expect(at(2)).toEqual({ file: 'ink', line: 2 });
    expect(at(99)).toMatchObject({ line: 99 });
    const noLine = compilerProblems(d.validation, [
      { severity: 'warning', message: 'w', raw: 'w' },
      { severity: 'todo', line: 1, message: 't', raw: 't' },
    ]);
    expect(noLine.map((p) => [p.rule, p.location.line, p.message])).toEqual([
      ['INK002', 1, 'Ink compiler: w'],
    ]);
  });
});
