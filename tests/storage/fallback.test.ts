import { describe, expect, it } from 'vitest';
import { pickSources } from '../../src/storage/fallback';

describe('pickSources', () => {
  it('picks the three files by name', () => {
    const r = pickSources([
      { name: 'endings.json', text: '{}' },
      { name: 'story.ink', text: 'ink' },
      { name: 'characters.json', text: '[]' },
      { name: 'intro.json', text: 'x' },
    ]);
    expect(r).toEqual({
      ok: true,
      storyFile: 'story.ink',
      missing: [],
      sources: { ink: 'ink', characters: '[]', endings: '{}' },
    });
  });

  it('accepts a single differently named .ink file and reports missing JSON files', () => {
    const r = pickSources([{ name: 'dir/Chapter.INK', text: 'x' }]);
    expect(r).toMatchObject({
      ok: true,
      storyFile: 'Chapter.INK',
      missing: ['characters.json', 'endings.json'],
    });
    expect(r.ok && r.sources.characters).toBe('');
  });

  it('refuses no .ink file or several', () => {
    expect(pickSources([{ name: 'characters.json', text: '[]' }]).ok).toBe(false);
    expect(
      pickSources([
        { name: 'a.ink', text: '' },
        { name: 'b.ink', text: '' },
      ]).ok,
    ).toBe(false);
  });
});
