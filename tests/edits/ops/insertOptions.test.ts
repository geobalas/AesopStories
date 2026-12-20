import { describe, expect, it } from 'vitest';
import { EditContext, insertOptions, type ItemAnchor } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { finder, type Finder } from './helpers';

const S = `=== a ===
Hi. # from:sam
* [Go] -> b
* [Stay]
    Okay. # from:sam
- Fine. # from:sam
Then. # from:sam
=== b ===
Bye. # from:sam
-> END
`;

function options(ink: string, at: (f: Finder) => ItemAnchor) {
  const f = finder(ink);
  const ctx = new EditContext(ink, f.cst, analyse(f.cst, ink).story);
  return insertOptions(ctx, at(f));
}

describe('insertOptions', () => {
  it('offers lines only where a reply list cannot start', () => {
    expect(options(S, (f) => ({ cstId: f.item('Hi.'), where: 'before' }))).toEqual({
      lines: true,
      reply: false,
      leave: false,
      rejoin: false,
    });
  });

  it('offers a reply (and only that) between replies', () => {
    expect(options(S, (f) => ({ cstId: f.item('* [Go]'), where: 'after' }))).toEqual({
      lines: false,
      reply: true,
      leave: false,
      rejoin: false,
    });
  });

  it('offers everything after the last line of a scene that just runs out', () => {
    expect(options(S, (f) => ({ cstId: f.item('Then.'), where: 'after' }))).toEqual({
      lines: true,
      reply: true,
      leave: true,
      rejoin: false,
    });
  });

  it('offers nothing new after a line that leaves the scene', () => {
    expect(options(S, (f) => ({ cstId: f.item('-> END'), where: 'after' }))).toEqual({
      lines: false,
      reply: false,
      leave: false,
      rejoin: false,
    });
  });

  it('maps "start of a scene" to before its first item for replies', () => {
    const s = '=== a ===\n* [Go] -> END\n';
    expect(options(s, (f) => ({ container: f.container('=== a ==='), where: 'start' }))).toEqual({
      lines: true,
      reply: true,
      leave: false,
      rejoin: false,
    });
  });

  it('offers a rejoin point after the last reply of a block only', () => {
    const s = '=== a ===\nHi. # from:sam\n* [x]\n* [y]\n';
    expect(options(s, (f) => ({ cstId: f.item('* [y]'), where: 'after' })).rejoin).toBe(true);
    expect(options(s, (f) => ({ cstId: f.item('* [x]'), where: 'after' })).rejoin).toBe(false);
    expect(options(s, (f) => ({ cstId: f.item('Hi.'), where: 'after' })).rejoin).toBe(false);
  });
});
