import { describe, expect, it } from 'vitest';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);

const V = `// story
VAR weapon = "none"
VAR seen = false

-> a
=== a ===
I have no weapon. Say "weapon" to me. # from:sam
// weapon is a comment
{weapon == "none": No weapon yet.|You have {weapon}.} # from:sam
* {weapon != "weapon"} [Take it]
    ~ weapon = "knife"
    ~ seen = weapon == "knife" or seen
    -> END
`;

describe('renameVar', () => {
  it('renames the declaration and every reference, never strings, text or comments', () => {
    expectAllStyles(
      V,
      () => ({ type: 'renameVar', from: 'weapon', to: 'blade' }),
      `// story
VAR blade = "none"
VAR seen = false

-> a
=== a ===
I have no weapon. Say "weapon" to me. # from:sam
// weapon is a comment
{blade == "none": No weapon yet.|You have {blade}.} # from:sam
* {blade != "weapon"} [Take it]
    ~ blade = "knife"
    ~ seen = blade == "knife" or seen
    -> END
`,
      eq,
    );
  });

  it('refuses names that are taken or invalid', () => {
    for (const to of ['seen', 'a', '1x', 'two words']) {
      expect(run(V, () => ({ type: 'renameVar', from: 'weapon', to })).changed).toBe(false);
    }
  });
});

describe('addVar / setVarDefault / deleteVar', () => {
  it('adds after the last VAR', () => {
    expectAllStyles(
      V,
      () => ({ type: 'addVar', name: 'trust', value: '0' }),
      V.replace('VAR seen = false\n', 'VAR seen = false\nVAR trust = 0\n'),
      eq,
    );
  });

  it('adds before the story when there is no VAR yet (after the leading comments)', () => {
    const s = '// hello\n\n-> a\n=== a ===\n-> END\n';
    expect(run(s, () => ({ type: 'addVar', name: 'met', value: 'false' })).ink).toBe(
      '// hello\n\nVAR met = false\n\n-> a\n=== a ===\n-> END\n',
    );
  });

  it('refuses a value that is not a literal, or a taken name', () => {
    expect(run(V, () => ({ type: 'addVar', name: 'x', value: 'weapon' })).changed).toBe(false);
    expect(run(V, () => ({ type: 'addVar', name: 'seen', value: '1' })).changed).toBe(false);
  });

  it('changes the starting value', () => {
    expect(run(V, () => ({ type: 'setVarDefault', name: 'weapon', value: '"stick"' })).ink).toBe(
      V.replace('VAR weapon = "none"', 'VAR weapon = "stick"'),
    );
  });

  it('deletes only facts nothing uses', () => {
    expect(run(V, () => ({ type: 'deleteVar', name: 'weapon' })).changed).toBe(false);
    const s = 'VAR a = 1\nVAR b = 2\n-> x\n=== x ===\n{b}\n-> END\n';
    expect(run(s, () => ({ type: 'deleteVar', name: 'a' })).ink).toBe(s.replace('VAR a = 1\n', ''));
  });
});

describe('setFactChange', () => {
  it('changes which fact and the value of a ~ line', () => {
    expect(
      run(V, (f) => ({
        type: 'setFactChange',
        cstId: f.item('~ weapon'),
        name: 'seen',
        value: 'true',
      })).ink,
    ).toBe(V.replace('~ weapon = "knife"', '~ seen = true'));
  });
});

describe('setFactChange: increase and decrease a number fact', () => {
  const N = `VAR trust = 0\n-> a\n=== a ===\nHi # from:s\n~ trust = 3\n~ trust += 2\n~ trust -= 1\n~ trust++\n~trust--\n-> END\n`;
  const line = (src: string, n: number) => src.split('\n')[n];
  const change = (
    text: string,
    c: { mode?: 'set' | 'add' | 'subtract'; value?: string; name?: string },
  ) => run(N, (f) => ({ type: 'setFactChange', cstId: f.item(text), ...c }));

  it('switches between set, increase and decrease', () => {
    expect(line(change('~ trust = 3', { mode: 'add', value: '2' }).ink, 4)).toBe('~ trust += 2');
    expect(line(change('~ trust = 3', { mode: 'subtract', value: '5' }).ink, 4)).toBe(
      '~ trust -= 5',
    );
    expect(line(change('~ trust += 2', { mode: 'set', value: '7' }).ink, 5)).toBe('~ trust = 7');
    expect(line(change('~ trust += 2', { mode: 'subtract' }).ink, 5)).toBe('~ trust -= 2');
  });

  it('changes only the amount when the kind of change stays', () => {
    const r = change('~ trust += 2', { value: '4' });
    expect(r.ink).toBe(N.replace('~ trust += 2', '~ trust += 4'));
    expect(change('~ trust -= 1', { mode: 'subtract', value: '3' }).ink).toBe(
      N.replace('~ trust -= 1', '~ trust -= 3'),
    );
    expect(change('~ trust += 2', { mode: 'add', value: '2' }).changed).toBe(false);
  });

  it('edits ++ and -- lines, which count as 1', () => {
    expect(line(change('~ trust++', { value: '3' }).ink, 7)).toBe('~ trust += 3');
    expect(line(change('~ trust++', { mode: 'set', value: '0' }).ink, 7)).toBe('~ trust = 0');
    expect(line(change('~trust--', { mode: 'add' }).ink, 8)).toBe('~trust += 1');
    expect(change('~ trust++', { mode: 'add', value: '1' }).changed).toBe(false);
  });

  it('changes which fact on any kind of line', () => {
    const src = N.replace('VAR trust = 0', 'VAR trust = 0\nVAR fear = 0');
    const out = run(src, (f) => ({
      type: 'setFactChange',
      cstId: f.item('~ trust -= 1'),
      name: 'fear',
    })).ink;
    expect(out).toBe(src.replace('~ trust -= 1', '~ fear -= 1'));
    const inc = run(src, (f) => ({
      type: 'setFactChange',
      cstId: f.item('~ trust++'),
      name: 'fear',
    })).ink;
    expect(inc).toBe(src.replace('~ trust++', '~ fear++'));
  });

  it('refuses an empty amount and keeps CRLF', () => {
    expect(change('~ trust += 2', { value: '  ' }).changed).toBe(false);
    const crlf = N.replace(/\n/g, '\r\n');
    const out = run(crlf, (f) => ({
      type: 'setFactChange',
      cstId: f.item('~ trust = 3'),
      mode: 'add',
      value: '1',
    })).ink;
    expect(out).toBe(crlf.replace('~ trust = 3', '~ trust += 1'));
  });
});
