import { describe, expect, it } from 'vitest';
import { memoryKv } from '../../src/storage/history';
import { MAX_RECENT, RecentStories, uniqueName } from '../../src/storage/recent';

describe('recent stories', () => {
  it('keeps the newest first, at most MAX_RECENT, and can update and forget', async () => {
    const r = new RecentStories(memoryKv());
    for (let i = 0; i < MAX_RECENT + 2; i++)
      await r.touch({ key: `k${i}`, name: `S${i}`, kind: 'fs', lastOpened: i });
    let list = await r.list();
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]!.key).toBe(`k${MAX_RECENT + 1}`);
    expect(list.map((e) => e.key)).not.toContain('k1');
    await r.touch({ key: 'k5', name: 'S5', kind: 'fs', lastOpened: 999 });
    const top = `k${MAX_RECENT + 1}`;
    expect((await r.list()).map((e) => e.key).slice(0, 2)).toEqual(['k5', top]);
    await r.update(top, { lastSavedAt: 7 });
    await r.update('missing', { lastSavedAt: 7 });
    expect((await r.list())[1]!.lastSavedAt).toBe(7);
    list = await r.forget('k5');
    expect(list.map((e) => e.key)).not.toContain('k5');
  });
});

describe('naming recent stories', () => {
  it('gives a new copy a name no other story has', () => {
    expect(uniqueName([], 'story')).toBe('story');
    expect(uniqueName(['story'], 'story')).toBe('story (2)');
    expect(uniqueName(['story', 'story (2)', 'Story (3)'], 'story')).toBe('story (4)');
  });

  it('a renamed story keeps its name when it is opened again', async () => {
    const r = new RecentStories(memoryKv());
    await r.touch({ key: 'a', name: 'folder', kind: 'fs', lastOpened: 1 });
    await r.rename('a', '  Night shift ');
    expect((await r.list())[0]).toMatchObject({ name: 'Night shift', renamed: true });
    await r.touch({ key: 'a', name: 'folder', kind: 'fs', lastOpened: 2 });
    expect((await r.list())[0]).toMatchObject({ name: 'Night shift', lastOpened: 2 });
    await r.rename('a', '   ');
    expect((await r.list())[0]!.name).toBe('Night shift');
  });

  it('finds the newest browser copy of the same files', async () => {
    const r = new RecentStories(memoryKv());
    await r.touch({ key: 'old', name: 'story', kind: 'fallback', lastOpened: 1 });
    await r.touch({ key: 'f', name: 'story', kind: 'fs', lastOpened: 2 });
    expect((await r.copyOf('story.ink'))?.key).toBe('old');
    await r.touch({
      key: 'new',
      name: 'story (2)',
      kind: 'fallback',
      lastOpened: 3,
      source: 'story.ink',
    });
    await r.rename('new', 'Night shift');
    expect((await r.copyOf('story.ink'))?.key).toBe('new');
    expect(await r.copyOf('other.ink')).toBeUndefined();
  });
});
