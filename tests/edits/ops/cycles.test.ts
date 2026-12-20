import { describe, expect, it } from 'vitest';
import { parse, walk, type SequenceNode } from '../../../src/syntax';
import { sequenceVariants } from '../../../src/edits';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);
const S = '=== a ===\n{&So what?|What now?|Okay.} # from:anna\n-> END\n';

function firstSeq(ink: string): SequenceNode {
  let found: SequenceNode | undefined;
  walk(parse(ink).cst, (n) => {
    if (!found && n.kind === 'Sequence') found = n;
  });
  return found!;
}

describe('setVariants', () => {
  it('rewrites the variants, keeping the kind and the rest of the line', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setVariants', cstId: seqId(f, S), variants: ['So?', 'And now?'] }),
      S.replace('{&So what?|What now?|Okay.}', '{&So?|And now?}'),
      eq,
    );
  });

  it('changes the kind', () => {
    expect(
      run(S, (f) => ({
        type: 'setVariants',
        cstId: seqId(f, S),
        variants: ['a', 'b'],
        seqType: 'shuffle',
      })).ink,
    ).toBe(S.replace('{&So what?|What now?|Okay.}', '{~a|b}'));
  });

  it('escapes | : { } # and kind marks at the start of a stopping sequence', () => {
    expect(
      run(S, (f) => ({
        type: 'setVariants',
        cstId: seqId(f, S),
        variants: ['&first: a|b', '{x} #1'],
        seqType: 'stopping',
      })).ink,
    ).toBe(S.replace('{&So what?|What now?|Okay.}', '{\\&first\\: a\\|b|\\{x\\} \\#1}'));
  });

  it('reads plain variants back (unescaped), and not ones with more than text', () => {
    expect(sequenceVariants(firstSeq(S))).toEqual(['So what?', 'What now?', 'Okay.']);
    expect(sequenceVariants(firstSeq('{a\\|b|c}\n'))).toEqual(['a|b', 'c']);
    expect(sequenceVariants(firstSeq('{a {x}|c}\n'))).toBeUndefined();
  });
});

function seqId(_f: unknown, ink: string): number {
  return firstSeq(ink).id;
}
