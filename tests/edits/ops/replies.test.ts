import { describe, expect, it } from 'vitest';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);

const R = `=== a ===
Hi. # from:sam
* [Go] -> b
* {seen} [Stay]
    Okay. # from:sam
    -> c
+ (again) Plain
- Fine. # from:sam
-> END
=== b ===
-> END
=== c ===
-> END
`;

describe('setReplyLabel', () => {
  it('keeps brackets, escapes, and keeps plain labels plain', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'setReplyLabel', cstId: f.item('* [Go]'), text: 'Run [now] # fast' }),
      R.replace('* [Go]', '* [Run \\[now\\] \\# fast]'),
      eq,
    );
    expect(
      run(R, (f) => ({ type: 'setReplyLabel', cstId: f.item('+ (again)'), text: 'Simple' })).ink,
    ).toBe(R.replace('+ (again) Plain', '+ (again) Simple'));
  });

  it('adds a bracketed label to a reply without text, and writes Ink as is', () => {
    const s = '=== a ===\n* -> b\n=== b ===\n-> END\n';
    expect(
      run(s, (f) => ({ type: 'setReplyLabel', cstId: f.item('* -> b'), text: 'Go' })).ink,
    ).toBe(s.replace('* -> b', '* [Go] -> b'));
    expect(
      run(R, (f) => ({
        type: 'setReplyLabel',
        cstId: f.item('* [Go]'),
        text: '[Go {x}] on',
        ink: true,
      })).ink,
    ).toBe(R.replace('* [Go] -> b', '* [Go {x}] on -> b'));
  });
});

describe('toggleSticky', () => {
  it('swaps * and +', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'toggleSticky', cstId: f.item('* [Go]') }),
      R.replace('* [Go]', '+ [Go]'),
      eq,
    );
    expect(run(R, (f) => ({ type: 'toggleSticky', cstId: f.item('+ (again)') })).ink).toBe(
      R.replace('+ (again)', '* (again)'),
    );
    const nested = '=== a ===\n* [x]\n    * * [y] -> END\n';
    expect(run(nested, (f) => ({ type: 'toggleSticky', cstId: f.item('* * [y]') })).ink).toBe(
      nested.replace('* * [y]', '+ + [y]'),
    );
  });
});

describe('setReplyCondition', () => {
  it('adds, replaces and removes the condition', () => {
    expectAllStyles(
      R,
      (f) => ({
        type: 'setReplyCondition',
        cstId: f.item('* [Go]'),
        condition: 'weapon == "knife"',
      }),
      R.replace('* [Go]', '* {weapon == "knife"} [Go]'),
      eq,
    );
    expect(
      run(R, (f) => ({
        type: 'setReplyCondition',
        cstId: f.item('* {seen}'),
        condition: 'not seen',
      })).ink,
    ).toBe(R.replace('{seen}', '{not seen}'));
    expect(
      run(R, (f) => ({ type: 'setReplyCondition', cstId: f.item('* {seen}'), condition: ' ' })).ink,
    ).toBe(R.replace('* {seen} [Stay]', '* [Stay]'));
    expect(
      run(R, (f) => ({ type: 'setReplyCondition', cstId: f.item('+ (again)'), condition: 'x' }))
        .ink,
    ).toBe(R.replace('+ (again) Plain', '+ (again) {x} Plain'));
  });

  it('replaces several conditions with one', () => {
    const s = '=== a ===\n* {a} {b} [x] -> END\n';
    expect(
      run(s, (f) => ({ type: 'setReplyCondition', cstId: f.item('* {a}'), condition: 'c' })).ink,
    ).toBe('=== a ===\n* {c} [x] -> END\n');
  });
});

describe('setTarget and clearTarget', () => {
  it('changes an inline divert, a body divert, and a divert line', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'setTarget', cstId: f.item('* [Go]'), target: 'c' }),
      R.replace('* [Go] -> b', '* [Go] -> c'),
      eq,
    );
    expectAllStyles(
      R,
      (f) => ({ type: 'setTarget', cstId: f.item('* {seen}'), target: 'END' }),
      R.replace('    -> c', '    -> END'),
      eq,
    );
    expect(run(R, (f) => ({ type: 'setTarget', cstId: f.item('-> END'), target: 'b' })).ink).toBe(
      R.replace('Fine. # from:sam\n-> END', 'Fine. # from:sam\n-> b'),
    );
  });

  it('adds a divert: inline without a body, else at the end of the body', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'setTarget', cstId: f.item('+ (again)'), target: 'b' }),
      R.replace('+ (again) Plain', '+ (again) Plain -> b'),
      eq,
    );
    const s = '=== a ===\n* [x]\n    Hm. # from:sam\n- Next.\n=== b ===\n-> END\n';
    expectAllStyles(
      s,
      (f) => ({ type: 'setTarget', cstId: f.item('* [x]'), target: 'b' }),
      s.replace('    Hm. # from:sam\n', '    Hm. # from:sam\n    -> b\n'),
      eq,
    );
  });

  it('keeps tags and comments after a new inline divert', () => {
    const s = '=== a ===\n* [x] # unlock:sam // why\n=== b ===\n-> END\n';
    expect(run(s, (f) => ({ type: 'setTarget', cstId: f.item('* [x]'), target: 'b' })).ink).toBe(
      s.replace('* [x] #', '* [x] -> b #'),
    );
  });

  it('refuses bad targets and replies whose body ends in replies', () => {
    expect(
      run(R, (f) => ({ type: 'setTarget', cstId: f.item('* [Go]'), target: 'two words' })).changed,
    ).toBe(false);
    const s = '=== a ===\n* [x]\n    * * [y]\n';
    expect(
      run(s, (f) => ({ type: 'setTarget', cstId: f.item('* [x]'), target: 'a' })).changed,
    ).toBe(false);
  });

  it('clears a reply divert, the body divert line, and message diverts', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'clearTarget', cstId: f.item('* [Go]') }),
      R.replace('* [Go] -> b', '* [Go]'),
      eq,
    );
    expectAllStyles(
      R,
      (f) => ({ type: 'clearTarget', cstId: f.item('* {seen}') }),
      R.replace('    -> c\n', ''),
      eq,
    );
    const m = '=== a ===\nBye. -> b # from:sam\n=== b ===\n-> END\n';
    expect(run(m, (f) => ({ type: 'clearTarget', cstId: f.item('Bye.') })).ink).toBe(
      '=== a ===\nBye. # from:sam\n=== b ===\n-> END\n',
    );
  });

  it('clears a conditional divert line, but not a branch’s only line', () => {
    const s = '=== a ===\nHi. # from:sam\n{x: -> b}\n-> END\n=== b ===\n-> END\n';
    expect(run(s, (f) => ({ type: 'clearTarget', cstId: f.item('{x:') })).ink).toBe(
      '=== a ===\nHi. # from:sam\n-> END\n=== b ===\n-> END\n',
    );
    expect(run(s, (f) => ({ type: 'setTarget', cstId: f.item('{x:'), target: 'a' })).ink).toBe(
      s.replace('{x: -> b}', '{x: -> a}'),
    );
    const block = '=== a ===\n{\n- x:\n    -> b\n- else:\n    -> END\n}\n=== b ===\n-> END\n';
    expect(run(block, (f) => ({ type: 'clearTarget', cstId: f.item('    -> b') })).changed).toBe(
      false,
    );
  });
});

describe('addReply', () => {
  it('adds after a reply with its marker, after its body', () => {
    expectAllStyles(
      R,
      (f) => ({
        type: 'addReply',
        at: { cstId: f.item('* {seen}'), where: 'after' },
        reply: { label: 'Wait', target: 'b' },
      }),
      R.replace('    -> c\n', '    -> c\n* [Wait] -> b\n'),
      eq,
    );
    const r = run(R, (f) => ({
      type: 'addReply',
      at: { cstId: f.item('+ (again)'), where: 'before' },
      reply: { label: 'New' },
    }));
    expect(r.ink).toBe(R.replace('+ (again)', '* [New]\n+ (again)'));
    expect(r.selectedLine).toBe('* [New]');
  });

  it('starts replies at the end of a scene or before a rejoin point, with the right depth', () => {
    const s = '=== a ===\nHi. # from:sam\n';
    expect(
      run(s, (f) => ({
        type: 'addReply',
        at: { container: f.container('=== a'), where: 'end' },
        reply: { label: 'Yes' },
      })).ink,
    ).toBe(s + '* [Yes]\n');
    const nested = '=== a ===\n* [x]\n    Hm. # from:sam\n- Done.\n-> END\n';
    expectAllStyles(
      nested,
      (f) => ({
        type: 'addReply',
        at: { container: f.container('* [x]'), where: 'end' },
        reply: { label: 'y' },
      }),
      nested.replace('    Hm. # from:sam\n', '    Hm. # from:sam\n    ** [y]\n'),
      eq,
    );
    const afterGather = '=== a ===\n* [x]\n- - Then. # from:sam\n';
    expect(
      run(afterGather, (f) => ({
        type: 'addReply',
        at: { cstId: f.item('- - Then.'), where: 'after' },
        reply: { label: 'z' },
      })).ink,
    ).toBe(afterGather + '** [z]\n');
  });

  it('refuses places where the reply would swallow what follows, or never be reached', () => {
    for (const [text, where] of [
      ['Hi.', 'before'],
      ['-> END', 'after'],
    ] as const) {
      expect(
        run(R, (f) => ({
          type: 'addReply',
          at: { cstId: f.item(text), where },
          reply: { label: 'x' },
        })).changed,
      ).toBe(false);
    }
  });
});

describe('addReply before a final divert', () => {
  it('takes the divert over, so a new scene can get replies', () => {
    const s = '=== a ===\nHi. # from:sam\n-> END\n';
    const r = run(s, (f) => ({
      type: 'addReply',
      at: { cstId: f.item('Hi.'), where: 'after' },
      reply: { label: 'New reply' },
    }));
    expect(r.ink).toBe('=== a ===\nHi. # from:sam\n* [New reply] -> END\n');
    expect(r.selectedLine).toBe('* [New reply] -> END');
  });

  it('works after a rejoin point and inside a reply (one level deeper)', () => {
    expect(
      run(R, (f) => ({
        type: 'addReply',
        at: { cstId: f.item('- Fine.'), where: 'after' },
        reply: { label: 'x' },
      })).ink,
    ).toBe(R.replace('- Fine. # from:sam\n-> END', '- Fine. # from:sam\n* [x] -> END'));
    expect(
      run(R, (f) => ({
        type: 'addReply',
        at: { cstId: f.item('Okay.'), where: 'after' },
        reply: { label: 'x' },
      })).ink,
    ).toBe(R.replace('    -> c', '    ** [x] -> c'));
  });

  it('refuses when the reply already has a target, or the divert is not last', () => {
    const s = '=== a ===\nHi. # from:sam\n-> END\n';
    expect(
      run(s, (f) => ({
        type: 'addReply',
        at: { cstId: f.item('Hi.'), where: 'after' },
        reply: { label: 'x', target: 'a' },
      })).changed,
    ).toBe(false);
  });
});

describe('addRejoin', () => {
  it('adds a rejoin point and -> END after the last reply of a scene', () => {
    const s =
      '=== a ===\nHi. # from:sam\n* [x]\n    X. # from:sam\n* [y]\n\n// next\n=== b ===\n-> END\n';
    const r = run(s, (f) => ({ type: 'addRejoin', after: f.item('* [y]') }));
    expect(r.ink).toBe(
      '=== a ===\nHi. # from:sam\n* [x]\n    X. # from:sam\n* [y]\n-\n-> END\n\n// next\n=== b ===\n-> END\n',
    );
    expect(r.selectedLine).toBe('-');
  });

  it('inside a reply: matches the depth and indentation, no -> END', () => {
    const s =
      '=== a ===\n* [p]\n    * * [x]\n        X. # from:sam\n    * * [y]\n- Done. # from:sam\n-> END\n';
    expect(run(s, (f) => ({ type: 'addRejoin', after: f.item('* * [y]') })).ink).toBe(
      s.replace('    * * [y]\n', '    * * [y]\n    - -\n'),
    );
  });

  it('refuses anywhere but after the last reply of a block', () => {
    for (const text of ['* [Go]', 'Hi.']) {
      expect(run(R, (f) => ({ type: 'addRejoin', after: f.item(text) })).changed).toBe(false);
    }
  });
});

describe('replies with add, delete and move', () => {
  it('adding a message to a reply that jumps moves the jump below it', () => {
    expectAllStyles(
      R,
      (f) => ({
        type: 'addItem',
        at: { container: f.container('* [Go]'), where: 'start' },
        item: { kind: 'message', text: 'Off we go.', from: 'sam' },
      }),
      R.replace('* [Go] -> b\n', '* [Go]\n    Off we go. # from:sam\n    -> b\n'),
      eq,
    );
  });

  it('deletes a reply with its body, keeping trailing comments', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'deleteItem', cstId: f.item('* {seen}') }),
      R.replace('* {seen} [Stay]\n    Okay. # from:sam\n    -> c\n', ''),
      eq,
    );
    const s = '=== a ===\n* [x]\n    Hm.\n    // about y\n* [y] -> END\n';
    expect(run(s, (f) => ({ type: 'deleteItem', cstId: f.item('* [x]') })).ink).toBe(
      '=== a ===\n    // about y\n* [y] -> END\n',
    );
  });

  it('moves replies past replies, with their bodies, but not past other items', () => {
    expectAllStyles(
      R,
      (f) => ({ type: 'moveItem', cstId: f.item('* [Go]'), dir: 1 }),
      R.replace(
        '* [Go] -> b\n* {seen} [Stay]\n    Okay. # from:sam\n    -> c\n',
        '* {seen} [Stay]\n    Okay. # from:sam\n    -> c\n* [Go] -> b\n',
      ),
      eq,
    );
    expect(run(R, (f) => ({ type: 'moveItem', cstId: f.item('* [Go]'), dir: -1 })).changed).toBe(
      false,
    );
  });
});

describe('flow items', () => {
  const S = '=== a ===\nHi. # from:sam\n* [x]\n    Hm. # from:sam\n';
  it('adds a divert, a conditional divert and an ending', () => {
    expectAllStyles(
      S,
      (f) => ({
        type: 'addItem',
        at: { container: f.container('* [x]'), where: 'end' },
        item: { kind: 'divert', target: 'a' },
      }),
      S + '    -> a\n',
      eq,
    );
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hi.'), where: 'after' },
        item: { kind: 'condDivert', condition: 'seen', target: 'a' },
      })).ink,
    ).toBe(S.replace('Hi. # from:sam\n', 'Hi. # from:sam\n{seen: -> a}\n'));
    expectAllStyles(
      S,
      (f) => ({
        type: 'addItem',
        at: { container: f.container('* [x]'), where: 'end' },
        item: { kind: 'ending', ending: 'gone' },
      }),
      S + '    # ending:gone\n    -> END\n',
      eq,
    );
  });

  it('adds a divert or ending only where nothing would follow it', () => {
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hi.'), where: 'after' },
        item: { kind: 'divert', target: 'a' },
      })).changed,
    ).toBe(false);
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hm.'), where: 'after' },
        item: { kind: 'divert', target: 'bad name' },
      })).changed,
    ).toBe(false);
  });
});
