import { describe, expect, it } from 'vitest';
import { memoryKv } from '../../src/storage/history';
import { MAX_RECENT, RecentStories } from '../../src/storage/recent';

describe('recent stories', () => {
  it('keeps the newest first, at most 8, and can update and forget', async () => {
    const r = new RecentStories(memoryKv());
    for (let i = 0; i < 10; i++)
      await r.touch({ key: `k${i}`, name: `S${i}`, kind: 'fs', lastOpened: i });
    let list = await r.list();
    expect(list).toHaveLength(MAX_RECENT);
    expect(list[0]!.key).toBe('k9');
    await r.touch({ key: 'k5', name: 'S5', kind: 'fs', lastOpened: 99 });
    expect((await r.list()).map((e) => e.key).slice(0, 2)).toEqual(['k5', 'k9']);
    await r.update('k9', { lastSavedAt: 7 });
    await r.update('missing', { lastSavedAt: 7 });
    expect((await r.list())[1]!.lastSavedAt).toBe(7);
    list = await r.forget('k5');
    expect(list.map((e) => e.key)).not.toContain('k5');
  });
});
