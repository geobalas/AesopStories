import { describe, expect, it } from 'vitest';
import { pickSources } from '../../src/storage/fallback';

describe('pickSources', () => {
  it('picks the four files by name, intro.json included', () => {
    const r = pickSources([
      { name: 'endings.json', text: '{}' },
      { name: 'story.ink', text: 'ink' },
      { name: 'characters.json', text: '[]' },
      { name: 'intro.json', text: 'x', lastModified: 3 },
      { name: 'notes.txt', text: 'ignored' },
    ]);
    expect(r).toEqual({
      ok: true,
      storyFile: 'story.ink',
      missing: [],
      lastModified: { intro: 3 },
      sources: { ink: 'ink', characters: '[]', endings: '{}', intro: 'x' },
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
    // A missing intro.json isn't created or listed here; validation reports it (INTRO003).
    expect(r.ok && r.sources.intro).toBeNull();
  });

  it('keeps modification times', () => {
    const r = pickSources([
      { name: 'story.ink', text: '', lastModified: 5 },
      { name: 'endings.json', text: '{}', lastModified: 7 },
    ]);
    expect(r.ok && r.lastModified).toEqual({ ink: 5, endings: 7 });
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
