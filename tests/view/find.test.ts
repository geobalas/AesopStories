import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyse } from '../../src/semantics';
import { parse } from '../../src/syntax';
import { findInStory } from '../../src/view/find';

const storyOf = (src: string) => analyse(parse(src).cst, src).story;
const SRC = `=== hub ===
Café first? # from:anna # busy:anna:resting
* [Go to the hub] -> roof
* [Stay]
    The hub is quiet. # from:anna
- {&One|Two} # from:anna
=== roof ===
# unlock:marek
Up. # from:anna
-> END
`;

describe('find', () => {
  const story = storyOf(SRC);
  const find = (q: string) => findInStory(story, q).map((h) => [h.knot, h.kind, h.text]);

  it('finds scene names, messages, replies and tags in source order', () => {
    expect(find('hub')).toEqual([
      ['hub', 'scene', 'hub'],
      ['hub', 'reply', 'Go to the hub'],
      ['hub', 'message', 'The hub is quiet.'],
    ]);
    expect(find('busy')).toEqual([['hub', 'tag', '#busy:anna:resting']]);
    expect(find('#unlock')).toEqual([['roof', 'tag', '#unlock:marek']]);
    expect(find('two')).toEqual([['hub', 'message', '{&One|Two}']]);
  });

  it('ignores case, accents and surrounding spaces; empty finds nothing', () => {
    expect(find('  CAFE ')).toEqual([['hub', 'message', 'Café first?']]);
    expect(find('   ')).toEqual([]);
    expect(find('nowhere')).toEqual([]);
  });

  it('an item counts once, by its text before its tags', () => {
    expect(find('anna').map((h) => h[1])).toEqual(['tag', 'tag', 'tag', 'tag']);
    expect(findInStory(story, 'first')[0]?.cstId).toBeDefined();
  });

  it('runs on a real story', () => {
    const src = readFileSync('fixtures/anna/story.ink', 'utf8');
    expect(findInStory(storyOf(src), 'gary').length).toBeGreaterThan(3);
  });
});
