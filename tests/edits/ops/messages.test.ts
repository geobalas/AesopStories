import { describe, expect, it } from 'vitest';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);

const S = `=== a ===
Hi there. # from:sam # delay:5m
* [Go]
    Okay. # from:sam
    Let's go. # from:sam # busy:sam:packing:10m
    -> b
* [Stay] -> b
- (rest) Fine. # from:sam
-> END
`;

describe('setMessageText', () => {
  it('replaces only the text, escaping Ink characters', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setMessageText', cstId: f.item('Okay.'), text: 'Sure # {now} // -> x' }),
      S.replace('Okay.', 'Sure \\# \\{now\\} /\\/ -\\> x'),
      eq,
    );
  });

  it('writes Ink text as is', () => {
    const out = run(S, (f) => ({
      type: 'setMessageText',
      cstId: f.item('Hi there.'),
      text: 'Hi {name}.',
      ink: true,
    }));
    expect(out.ink).toBe(S.replace('Hi there.', 'Hi {name}.'));
  });

  it('edits gather text and adds text to a gather without it', () => {
    expect(
      run(S, (f) => ({ type: 'setMessageText', cstId: f.item('Fine.'), text: 'Good' })).ink,
    ).toBe(S.replace('- (rest) Fine.', '- (rest) Good'));
    const g = '=== a ===\n* [x]\n- (g)\n-> END\n';
    expect(
      run(g, (f) => ({ type: 'setMessageText', cstId: f.item('- (g)'), text: 'Back' })).ink,
    ).toBe('=== a ===\n* [x]\n- (g) Back\n-> END\n');
  });

  it('adds text to tag-only and divert-only lines; empty text leaves tags', () => {
    expect(
      run('# from:sam\n', (f) => ({ type: 'setMessageText', cstId: f.item('#'), text: 'Hi' })).ink,
    ).toBe('Hi # from:sam\n');
    expect(
      run('Hi # from:sam\n', (f) => ({ type: 'setMessageText', cstId: f.item('Hi'), text: '' }))
        .ink,
    ).toBe('# from:sam\n');
    expect(
      run('Hi # from:sam\n', (f) => ({ type: 'setMessageText', cstId: f.item('Hi'), text: ' Hi ' }))
        .changed,
    ).toBe(false);
  });
});

describe('setSender', () => {
  it('changes the from tag, or adds one first', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setSender', cstId: f.item('Hi there.'), contact: 'lee' }),
      S.replace('Hi there. # from:sam', 'Hi there. # from:lee'),
      eq,
    );
    expect(
      run('Hi # delay:5m\n', (f) => ({ type: 'setSender', cstId: f.item('Hi'), contact: 'lee' }))
        .ink,
    ).toBe('Hi # from:lee # delay:5m\n');
    expect(
      run('Hi\n', (f) => ({ type: 'setSender', cstId: f.item('Hi'), contact: 'lee' })).ink,
    ).toBe('Hi # from:lee\n');
  });
});

describe('addItem', () => {
  const msg = (text: string, tags?: string[]) => ({
    kind: 'message' as const,
    text,
    from: 'sam',
    ...(tags ? { tags } : {}),
  });

  it('adds after a message with its indentation, and selects it', () => {
    const r = run(S, (f) => ({
      type: 'addItem',
      at: { cstId: f.item('Okay.'), where: 'after' },
      item: msg('Wait.', ['busy:sam:x', 'delay:1m']),
    }));
    expect(r.ink).toBe(
      S.replace(
        '    Okay. # from:sam\n',
        '    Okay. # from:sam\n    Wait. # from:sam # delay:1m # busy:sam:x\n',
      ),
    );
    expect(r.selectedLine).toBe('    Wait. # from:sam # delay:1m # busy:sam:x');
    expectAllStyles(
      S,
      (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Okay.'), where: 'before' },
        item: msg('Hm.'),
      }),
      S.replace('    Okay.', '    Hm. # from:sam\n    Okay.'),
      eq,
    );
  });

  it('adds tag-only lines', () => {
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Hi there.'), where: 'after' },
        item: { kind: 'tags', tags: ['unlock:lee', 'busy:sam:out'] },
      })).ink,
    ).toBe(S.replace('# delay:5m\n', '# delay:5m\n# unlock:lee # busy:sam:out\n'));
  });

  it('adds before the first reply, but not between replies, before a rejoin point or after a reply', () => {
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('* [Go]'), where: 'before' },
        item: msg('So?'),
      })).ink,
    ).toBe(S.replace('* [Go]', 'So? # from:sam\n* [Go]'));
    for (const [text, where] of [
      ['* [Stay]', 'before'],
      ['- (rest)', 'before'],
      ['* [Go]', 'after'],
    ] as const) {
      expect(
        run(S, (f) => ({ type: 'addItem', at: { cstId: f.item(text), where }, item: msg('x') }))
          .changed,
      ).toBe(false);
    }
  });

  it('adds into empty containers with their inner indentation', () => {
    expect(
      run('=== e ===\n=== f ===\n', (f) => ({
        type: 'addItem',
        at: { container: f.container('=== e'), where: 'start' },
        item: msg('Hi'),
      })).ink,
    ).toBe('=== e ===\nHi # from:sam\n=== f ===\n');
    expect(
      run('=== e ===', (f) => ({
        type: 'addItem',
        at: { container: f.container('=== e'), where: 'end' },
        item: msg('Hi'),
      })).ink,
    ).toBe('=== e ===\nHi # from:sam');
    expectAllStyles(
      '=== e ===\n* [x]\n    -> END\n* [y]\n',
      (f) => ({
        type: 'addItem',
        at: { container: f.container('* [y]'), where: 'start' },
        item: msg('Yo'),
      }),
      '=== e ===\n* [x]\n    -> END\n* [y]\n    Yo # from:sam\n',
      eq,
    );
    const block = '=== e ===\n{x:\n- else:\n    No # from:sam\n}\n';
    expect(
      run(block, (f) => ({
        type: 'addItem',
        at: {
          container: f.container('- else:', 'CondBranch') /* the empty first branch starts here */,
          where: 'end',
        },
        item: msg('Yes'),
      })).ink,
    ).toBe('=== e ===\n{x:\n    Yes # from:sam\n- else:\n    No # from:sam\n}\n');
    const open = S.replace('-> END\n', '');
    expect(
      run(open, (f) => ({
        type: 'addItem',
        at: { container: f.container('=== a'), where: 'end' },
        item: msg('Bye'),
      })).ink,
    ).toBe(open + 'Bye # from:sam\n');
  });

  it('does not add after a line that leaves the scene (it would never be shown)', () => {
    const E = `=== a ===
Bye. # from:sam
# ending:gone
-> END
=== b ===
Go on. -> a # from:sam
`;
    const add = (at: Parameters<typeof run>[1]) =>
      run(E, (f) => ({ type: 'addItem', at: at(f), item: msg('x') }) as never).changed;
    expect(add((f) => ({ cstId: f.item('-> END'), where: 'after' }) as never)).toBe(false);
    expect(add((f) => ({ container: f.container('=== a'), where: 'end' }) as never)).toBe(false);
    expect(add((f) => ({ cstId: f.item('Go on.'), where: 'after' }) as never)).toBe(false);
    expect(add((f) => ({ container: f.container('=== b'), where: 'end' }) as never)).toBe(false);
    // Before the divert (e.g. last words before the ending) is fine.
    expect(add((f) => ({ cstId: f.item('-> END'), where: 'before' }) as never)).toBe(true);
    expect(add((f) => ({ cstId: f.item('# ending'), where: 'before' }) as never)).toBe(true);
    // In S, the reply body ends in `-> b`: nothing can follow it in that body.
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('    -> b'), where: 'after' },
        item: msg('x'),
      })).changed,
    ).toBe(false);
  });

  it('refuses empty messages', () => {
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Okay.'), where: 'after' },
        item: msg('  '),
      })).changed,
    ).toBe(false);
    expect(
      run(S, (f) => ({
        type: 'addItem',
        at: { cstId: f.item('Okay.'), where: 'after' },
        item: { kind: 'tags', tags: [] },
      })).changed,
    ).toBe(false);
  });
});

describe('deleteItem', () => {
  it('deletes the line and selects the previous item', () => {
    const r = run(S, (f) => ({ type: 'deleteItem', cstId: f.item("Let's go.") }));
    expect(r.ink).toBe(S.replace("    Let's go. # from:sam # busy:sam:packing:10m\n", ''));
    expect(r.selectedLine).toBe('    Okay. # from:sam');
    expectAllStyles(
      S,
      (f) => ({ type: 'deleteItem', cstId: f.item('Okay.') }),
      S.replace('    Okay. # from:sam\n', ''),
      eq,
    );
  });

  it('keeps a missing final newline missing, and keeps rejoin points', () => {
    expect(
      run('A # from:s\nB # from:s', (f) => ({ type: 'deleteItem', cstId: f.item('B') })).ink,
    ).toBe('A # from:s');
    expect(run(S, (f) => ({ type: 'deleteItem', cstId: f.item('Fine.') })).ink).toBe(
      S.replace('- (rest) Fine. # from:sam', '- (rest)'),
    );
    // Since stage 7 a reply can be deleted, with its body.
    expect(run(S, (f) => ({ type: 'deleteItem', cstId: f.item('* [Go]') })).ink).toBe(
      S.replace(
        "* [Go]\n    Okay. # from:sam\n    Let's go. # from:sam # busy:sam:packing:10m\n    -> b\n",
        '',
      ),
    );
  });

  it("won't empty a '- …:' branch (Ink rejects it), but may empty the first branch", () => {
    const block = '=== a ===\n{x:\n    A # from:s\n- else:\n    B # from:s\n}\n';
    expect(run(block, (f) => ({ type: 'deleteItem', cstId: f.item('B #') })).changed).toBe(false);
    expect(run(block, (f) => ({ type: 'deleteItem', cstId: f.item('A #') })).ink).toBe(
      block.replace('    A # from:s\n', ''),
    );
    expect(
      run('{x:\n    A # from:s\n}\n', (f) => ({ type: 'deleteItem', cstId: f.item('A #') }))
        .changed,
    ).toBe(false);
  });
});

describe('moveItem', () => {
  it('swaps with the neighbour in the same container', () => {
    const r = run(S, (f) => ({ type: 'moveItem', cstId: f.item('Okay.'), dir: 1 }));
    expect(r.ink).toBe(
      S.replace(
        "    Okay. # from:sam\n    Let's go. # from:sam # busy:sam:packing:10m\n",
        "    Let's go. # from:sam # busy:sam:packing:10m\n    Okay. # from:sam\n",
      ),
    );
    expect(r.selectedLine).toBe('    Okay. # from:sam');
    const up = run(S, (f) => ({ type: 'moveItem', cstId: f.item("Let's go."), dir: -1 }));
    expect(up.ink).toBe(r.ink);
    expect(up.selectedLine).toBe("    Let's go. # from:sam # busy:sam:packing:10m");
    expectAllStyles(
      S,
      (f) => ({ type: 'moveItem', cstId: f.item('-> b'), dir: -1 }),
      S.replace(
        "    Let's go. # from:sam # busy:sam:packing:10m\n    -> b",
        "    -> b\n    Let's go. # from:sam # busy:sam:packing:10m",
      ),
      eq,
    );
  });

  it('keeps comment lines in place and handles a last line without newline', () => {
    expect(
      run('A # from:s\n// note\nB # from:s', (f) => ({
        type: 'moveItem',
        cstId: f.item('B'),
        dir: -1,
      })).ink,
    ).toBe('B # from:s\n// note\nA # from:s');
  });

  it("doesn't leave its container or pass replies", () => {
    expect(run(S, (f) => ({ type: 'moveItem', cstId: f.item('Okay.'), dir: -1 })).changed).toBe(
      false,
    );
    expect(run(S, (f) => ({ type: 'moveItem', cstId: f.item('Hi there.'), dir: 1 })).changed).toBe(
      false,
    );
    expect(run(S, (f) => ({ type: 'moveItem', cstId: f.item('Hi there.'), dir: -1 })).changed).toBe(
      false,
    );
  });
});

describe('splitMessage and mergeMessage', () => {
  const L = '=== a ===\n    One two. Three. -> b # from:sam # delay:5m # busy:sam:x // c\n';

  it('splits: waits before stay on the first part, the rest moves to the second', () => {
    const r = run(L, (f) => ({ type: 'splitMessage', cstId: f.item('One'), at: 9 }));
    expect(r.ink).toBe(
      '=== a ===\n    One two. # from:sam # delay:5m\n    Three. -> b # from:sam # busy:sam:x // c\n',
    );
    expect(r.selectedLine).toBe('    Three. -> b # from:sam # busy:sam:x // c');
    expectAllStyles(
      'X\n    A B # from:s\n',
      (f) => ({ type: 'splitMessage', cstId: f.item('A B'), at: 1 }),
      'X\n    A # from:s\n    B # from:s\n',
      eq,
    );
  });

  it('only splits plain text in the middle', () => {
    expect(run(L, (f) => ({ type: 'splitMessage', cstId: f.item('One'), at: 0 })).changed).toBe(
      false,
    );
    expect(
      run('Hi {x} there # from:s\n', (f) => ({ type: 'splitMessage', cstId: f.item('Hi'), at: 2 }))
        .changed,
    ).toBe(false);
  });

  it('merges with the next line, keeping the first wait and the second divert', () => {
    const r = run('A. # from:s # delay:1m\nB. -> x # from:s # delay:2m # kill:s\n', (f) => ({
      type: 'mergeMessage',
      cstId: f.item('A.'),
    }));
    expect(r.ink).toBe('A. B. -> x # from:s # delay:1m # kill:s\n');
    expectAllStyles(
      '=== a ===\n    A # from:s\n    B # from:s\n',
      (f) => ({ type: 'mergeMessage', cstId: f.item('A #') }),
      '=== a ===\n    A B # from:s\n',
      eq,
    );
    expect(
      run('A # from:s\n\nB # from:s\n', (f) => ({ type: 'mergeMessage', cstId: f.item('A') }))
        .changed,
    ).toBe(false);
  });

  it('split then merge gives back the text', () => {
    const src = '=== a ===\nHello there friend # from:s\n';
    const split = run(src, (f) => ({ type: 'splitMessage', cstId: f.item('Hello'), at: 5 })).ink;
    expect(run(split, (f) => ({ type: 'mergeMessage', cstId: f.item('Hello') })).ink).toBe(src);
  });
});
