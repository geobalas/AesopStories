import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/semantics';
import { parse } from '../../src/syntax';
import { characterUses, endingUses, messageCounts } from '../../src/view/uses';

const ink = [
  '=== a ===',
  'Hi. # from:sam',
  '# unlock:lee',
  '* [Ok] # busy:lee:away',
  '  Bye. # from:lee',
  '  -> b',
  '=== b ===',
  '{x:',
  '  Later. # from:sam',
  '}',
  'The end. # from:sam # ending:home',
  '-> END',
  '',
].join('\n');
const { story } = analyse(parse(ink).cst, ink);

describe('uses', () => {
  it('lists the items that name a character or an ending', () => {
    expect(characterUses(story, 'lee').map((u) => [u.knot, u.text])).toEqual([
      ['a', '#unlock:lee'],
      ['a', 'reply “Ok”'],
      ['a', '“Bye.”'],
    ]);
    expect(characterUses(story, 'sam')).toHaveLength(3);
    expect(endingUses(story, 'home').map((u) => u.knot)).toEqual(['b']);
    expect(endingUses(story, 'other')).toEqual([]);
  });

  it('counts messages per sender', () => {
    expect(Object.fromEntries(messageCounts(story))).toEqual({ sam: 3, lee: 1 });
  });
});
