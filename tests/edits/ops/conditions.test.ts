import { describe, expect, it } from 'vitest';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);

const S = `=== a ===
Hi. # from:sam
{seen:
    Again? # from:sam
- else:
    First time. # from:sam
}
* [Go] -> END
`;

const M = `=== a ===
{
- x == 1:
    One. # from:sam
- x == 2:
    Two. # from:sam
- else:
    Other. # from:sam
}
-> END
`;

/** A block inside a reply's body. */
const N = `=== a ===
* [Ask]
    {asked:
        You asked. # from:sam
    }
    -> END
`;

describe('wrapInCondition', () => {
  it('wraps one item, indenting it one level', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'wrapInCondition', from: f.item('Hi.'), to: f.item('Hi.'), condition: 'x' }),
      S.replace('Hi. # from:sam\n', '{x:\n    Hi. # from:sam\n}\n'),
      eq,
    );
  });

  it('wraps several items, including a block (its lines move one level in)', () => {
    expect(
      run(S, (f) => ({
        type: 'wrapInCondition',
        from: f.item('Hi.'),
        to: f.item('{seen:'),
        condition: 'met and not left',
      })).ink,
    ).toBe(`=== a ===
{met and not left:
    Hi. # from:sam
    {seen:
        Again? # from:sam
    - else:
        First time. # from:sam
    }
}
* [Go] -> END
`);
  });

  it('wraps inside a reply, at the reply body indentation', () => {
    const s = '=== a ===\n* [Ask]\n    Sure. # from:sam\n    -> END\n';
    const r = run(s, (f) => ({
      type: 'wrapInCondition',
      from: f.item('Sure.'),
      to: f.item('Sure.'),
      condition: 'asked',
    }));
    expect(r.ink).toBe(
      '=== a ===\n* [Ask]\n    {asked:\n        Sure. # from:sam\n    }\n    -> END\n',
    );
    expect(r.selectedLine).toBe('    {asked:');
  });

  it('refuses braces in the condition, empty conditions and rejoin points', () => {
    for (const condition of ['', 'a}', 'else']) {
      expect(
        run(S, (f) => ({
          type: 'wrapInCondition',
          from: f.item('Hi.'),
          to: f.item('Hi.'),
          condition,
        })).changed,
      ).toBe(false);
    }
    const g = '=== a ===\n* [x]\n- Then. # from:sam\n-> END\n';
    expect(
      run(g, (f) => ({
        type: 'wrapInCondition',
        from: f.item('- Then.'),
        to: f.item('- Then.'),
        condition: 'x',
      })).changed,
    ).toBe(false);
  });
});

describe('setBranchCondition', () => {
  it('edits the {cond: header, a - cond: line, and nested blocks', () => {
    expectAllStyles(
      S,
      (f) => ({
        type: 'setBranchCondition',
        cstId: f.container('Again?', 'CondBranch'),
        condition: 'met',
      }),
      S.replace('{seen:', '{met:'),
      eq,
    );
    expect(
      run(M, (f) => ({
        type: 'setBranchCondition',
        cstId: f.container('- x == 2:', 'CondBranch'),
        condition: 'x >= 2',
      })).ink,
    ).toBe(M.replace('- x == 2:', '- x >= 2:'));
    expect(
      run(N, (f) => ({
        type: 'setBranchCondition',
        cstId: f.container('You asked.', 'CondBranch'),
        condition: 'not asked',
      })).ink,
    ).toBe(N.replace('{asked:', '{not asked:'));
  });

  it('turning "otherwise" of a {cond: block into a condition writes the multi-branch form', () => {
    expect(
      run(S, (f) => ({
        type: 'setBranchCondition',
        cstId: f.container('- else:', 'CondBranch'),
        condition: 'met',
      })).ink,
    ).toBe(`=== a ===
Hi. # from:sam
{
- seen:
    Again? # from:sam
- met:
    First time. # from:sam
}
* [Go] -> END
`);
  });

  it('edits a one-line conditional divert', () => {
    const s = '=== a ===\n{post: -> b}\n-> END\n=== b ===\n-> END\n';
    expect(
      run(s, (f) => ({
        type: 'setCondDivertCondition',
        cstId: f.item('{post:'),
        condition: 'x > 2',
      })).ink,
    ).toBe(s.replace('{post:', '{x > 2:'));
  });
});

describe('addBranch', () => {
  it('adds a condition before "otherwise" (multi form)', () => {
    expectAllStyles(
      M,
      (f) => ({ type: 'addBranch', block: f.item('{'), branch: { condition: 'x == 3' } }),
      M.replace('- else:', '- x == 3:\n- else:'),
      eq,
    );
  });

  it('adds a condition to a {cond: block by writing the multi-branch form', () => {
    expect(
      run(S, (f) => ({ type: 'addBranch', block: f.item('{seen:'), branch: { condition: 'met' } }))
        .ink,
    ).toBe(`=== a ===
Hi. # from:sam
{
- seen:
    Again? # from:sam
- met:
- else:
    First time. # from:sam
}
* [Go] -> END
`);
  });

  it('adds "otherwise" as a copy of the first branch (inkjs rejects an empty one)', () => {
    expect(
      run(N, (f) => ({ type: 'addBranch', block: f.item('{asked:'), branch: { else: true } })).ink,
    ).toBe(`=== a ===
* [Ask]
    {asked:
        You asked. # from:sam
    - else:
        You asked. # from:sam
    }
    -> END
`);
    expect(
      run(S, (f) => ({ type: 'addBranch', block: f.item('{seen:'), branch: { else: true } }))
        .changed,
    ).toBe(false);
  });
});

describe('removeBranch', () => {
  it('removes a - cond: branch with its lines', () => {
    expectAllStyles(
      M,
      (f) => ({ type: 'removeBranch', cstId: f.container('- x == 2:', 'CondBranch') }),
      M.replace('- x == 2:\n    Two. # from:sam\n', ''),
      eq,
    );
  });

  it('removes "otherwise"', () => {
    expect(
      run(S, (f) => ({ type: 'removeBranch', cstId: f.container('- else:', 'CondBranch') })).ink,
    ).toBe(S.replace('- else:\n    First time. # from:sam\n', ''));
  });

  it('removes the {cond: branch of a block that has another condition', () => {
    const s = '=== a ===\n{a:\n    A. # from:sam\n- else:\n    B. # from:sam\n}\n';
    // Only "otherwise" would be left: refused.
    expect(
      run(s, (f) => ({ type: 'removeBranch', cstId: f.container('A.', 'CondBranch') })).changed,
    ).toBe(false);
    expect(
      run(M, (f) => ({ type: 'removeBranch', cstId: f.container('- x == 1:', 'CondBranch') })).ink,
    ).toBe(M.replace('- x == 1:\n    One. # from:sam\n', ''));
  });

  it('refuses the only branch', () => {
    expect(
      run(N, (f) => ({ type: 'removeBranch', cstId: f.container('You asked.', 'CondBranch') }))
        .changed,
    ).toBe(false);
  });
});

describe('moveBranch', () => {
  it('swaps two - cond: branches; "otherwise" stays last', () => {
    expectAllStyles(
      M,
      (f) => ({ type: 'moveBranch', cstId: f.container('- x == 2:', 'CondBranch'), dir: -1 }),
      M.replace(
        '- x == 1:\n    One. # from:sam\n- x == 2:\n    Two. # from:sam\n',
        '- x == 2:\n    Two. # from:sam\n- x == 1:\n    One. # from:sam\n',
      ),
      eq,
    );
    expect(
      run(M, (f) => ({ type: 'moveBranch', cstId: f.container('- x == 2:', 'CondBranch'), dir: 1 }))
        .changed,
    ).toBe(false);
  });

  it('moving the {cond: branch writes the multi-branch form', () => {
    const s = '=== a ===\n{a:\n    A. # from:sam\n- b:\n    B. # from:sam\n}\n-> END\n';
    expect(
      run(s, (f) => ({ type: 'moveBranch', cstId: f.container('A.', 'CondBranch'), dir: 1 })).ink,
    ).toBe('=== a ===\n{\n- b:\n    B. # from:sam\n- a:\n    A. # from:sam\n}\n-> END\n');
  });
});

describe('convertToVisit', () => {
  it('a condition with "otherwise": the condition becomes the first visit', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'convertToVisit', block: f.item('{seen:') }),
      S.replace('{seen:', '{a == 1:'),
      eq,
    );
  });

  it('a single condition: "later" starts as a copy', () => {
    expect(run(N, (f) => ({ type: 'convertToVisit', block: f.item('{asked:') })).ink)
      .toBe(`=== a ===
* [Ask]
    {a == 1:
        You asked. # from:sam
    - else:
        You asked. # from:sam
    }
    -> END
`);
  });

  it('multi form with one condition and otherwise', () => {
    const s = '=== hub ===\n{\n- x:\n    A. # from:sam\n- else:\n    B. # from:sam\n}\n-> END\n';
    expect(run(s, (f) => ({ type: 'convertToVisit', block: f.item('{') })).ink).toBe(
      '=== hub ===\n{hub == 1:\n    A. # from:sam\n- else:\n    B. # from:sam\n}\n-> END\n',
    );
  });

  it('refuses three branches', () => {
    expect(run(M, (f) => ({ type: 'convertToVisit', block: f.item('{') })).changed).toBe(false);
  });
});

describe('unwrapCondition', () => {
  it('keeps the chosen branch, one level out', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'unwrapCondition', block: f.item('{seen:'), keep: 1 }),
      S.replace(
        '{seen:\n    Again? # from:sam\n- else:\n    First time. # from:sam\n}\n',
        'First time. # from:sam\n',
      ),
      eq,
    );
    expect(run(M, (f) => ({ type: 'unwrapCondition', block: f.item('{'), keep: 1 })).ink).toBe(
      '=== a ===\nTwo. # from:sam\n-> END\n',
    );
  });

  it('inside a reply', () => {
    expect(
      run(N, (f) => ({ type: 'unwrapCondition', block: f.item('{asked:'), keep: 0 })).ink,
    ).toBe('=== a ===\n* [Ask]\n    You asked. # from:sam\n    -> END\n');
  });
});

describe('new items', () => {
  it('a condition block with its first message, and a story fact change', () => {
    expectAllStyles(
      S,
      (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hi.'), where: 'after' },
        item: { kind: 'condition', condition: 'met', text: 'Hello again.', from: 'sam' },
      }),
      S.replace('Hi. # from:sam\n', 'Hi. # from:sam\n{met:\n    Hello again. # from:sam\n}\n'),
      eq,
    );
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hi.'), where: 'after' },
        item: { kind: 'set', name: 'met', value: 'true' },
      })).ink,
    ).toBe(S.replace('Hi. # from:sam\n', 'Hi. # from:sam\n~ met = true\n'));
  });
});
