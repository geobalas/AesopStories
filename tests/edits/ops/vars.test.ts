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
