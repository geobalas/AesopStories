import { describe, expect, it } from 'vitest';
import { EditContext, messageAbove, strayStatus } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { finder, run as runInk } from './helpers';

const ctxOf = (src: string) => {
  const f = finder(src);
  return { ctx: new EditContext(src, f.cst, analyse(f.cst, src).story), f };
};

const SRC = `=== a ===
First. # from:anna
# busy:anna:resting:1m
Second. # from:anna
-> END
`;

describe('status lines', () => {
  it('finds the message directly above a place', () => {
    const { ctx, f } = ctxOf(SRC);
    const second = f.item('Second.');
    const first = f.item('First.');
    expect(messageAbove(ctx, { cstId: first, where: 'after' })?.id).toBe(first);
    expect(messageAbove(ctx, { cstId: first, where: 'before' })).toBeUndefined();
    expect(messageAbove(ctx, { cstId: second, where: 'before' })).toBeUndefined(); // a tag line
  });

  it('a status line followed by a message is stray, and can move onto the message above', () => {
    const { ctx, f } = ctxOf(SRC);
    const s = strayStatus(ctx, f.item('# busy'))!;
    expect(s.bodies).toEqual(['busy:anna:resting:1m']);
    expect(s.next.id).toBe(f.item('Second.'));
    expect(s.above?.id).toBe(f.item('First.'));
  });

  it('skips lines that output nothing when looking for the next message', () => {
    const src = '=== a ===\n# busy:anna:x\n~ x = 1\n# delay:1m\nHi. # from:anna\n';
    const { ctx, f } = ctxOf(src);
    const s = strayStatus(ctx, f.item('# busy'))!;
    expect(s.next.id).toBe(f.item('Hi.'));
    expect(s.above).toBeUndefined();
  });

  it('is not stray before a reply, a go-to line or the end of the scene, nor for waits', () => {
    for (const [src, line] of [
      ['Hi. # from:anna\n# busy:anna:x\n* [Ok] -> END\n', '# busy'],
      ['Hi. # from:anna\n# kill:anna\n-> END\n', '# kill'],
      ['Hi. # from:anna\n# unlock:marek\n', '# unlock'],
      ['Hi. # from:anna\n# delay:1m\nThere. # from:anna\n', '# delay'],
    ] as const) {
      const { ctx, f } = ctxOf(src);
      expect(strayStatus(ctx, f.item(line))).toBeUndefined();
    }
  });

  it('cannot move a line with a comment, a wait, or a tag the message above already has', () => {
    for (const [above, line] of [
      ['Hi. # from:anna', '# busy:anna:x // why'],
      ['Hi. # from:anna', '# busy:anna:x # delay:1m'],
      ['Hi. # from:anna # busy:anna:z', '# busy:anna:y'],
    ] as const) {
      const src = `${above}\n${line}\nThere. # from:anna\n`;
      const { ctx, f } = ctxOf(src);
      const s = strayStatus(ctx, f.item(line));
      expect(s).toBeDefined();
      expect(s!.above).toBeUndefined();
    }
  });
});

describe('moveStatusUp', () => {
  it('moves every tag onto the message above and removes the line', () => {
    const src = `=== a ===
First. # from:anna
# busy:anna:resting:1m # unlock:marek
Second. # from:anna
`;
    expect(runInk(src, (f) => ({ type: 'moveStatusUp', cstId: f.item('# busy') })).ink)
      .toBe(`=== a ===
First. # from:anna # unlock:marek # busy:anna:resting:1m
Second. # from:anna
`);
  });

  it('keeps CRLF and changes nothing for a line that cannot move', () => {
    const src = 'Hi. # from:anna\r\n# kill:anna\r\nBye. # from:anna\r\n';
    expect(runInk(src, (f) => ({ type: 'moveStatusUp', cstId: f.item('# kill') })).ink).toBe(
      'Hi. # from:anna # kill:anna\r\nBye. # from:anna\r\n',
    );
    const stays = 'Hi. # from:anna\n# delay:1m\nBye. # from:anna\n';
    expect(runInk(stays, (f) => ({ type: 'moveStatusUp', cstId: f.item('# delay') })).ink).toBe(
      stays,
    );
  });
});
