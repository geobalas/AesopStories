import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DAY,
  HOUR,
  History,
  MINUTE,
  memoryKv,
  retainedIds,
  type SnapshotMeta,
} from '../../src/storage/history';
import { summarizeChange } from '../../src/storage/summary';

const NOW = new Date('2026-12-20T12:00:00').getTime();
const meta = (
  id: string,
  age: number,
  reason: SnapshotMeta['reason'] = 'autosave',
): SnapshotMeta => ({
  id,
  storyKey: 's',
  timestamp: NOW - age,
  reason,
  summary: '',
  hash: id,
});
const src = (ink: string) => ({ ink, characters: '[]', endings: '{}', intro: null });

describe('retention', () => {
  it('keeps everything from the last hour', () => {
    const m = [meta('a', 59 * MINUTE), meta('b', 58 * MINUTE), meta('c', 0)];
    expect([...retainedIds(m, NOW)].sort()).toEqual(['a', 'b', 'c']);
  });

  it('keeps the newest per 10 minutes between 1 h and 24 h', () => {
    // NOW is on a 10-minute boundary, so ages 61..69 min share one bucket.
    const m = [
      meta('old', 69 * MINUTE),
      meta('new', 61 * MINUTE),
      meta('other', 71 * MINUTE),
      meta('now', 0),
    ];
    expect([...retainedIds(m, NOW)].sort()).toEqual(['new', 'now', 'other']);
    const edge = [meta('in', 24 * HOUR - 1), meta('in2', 24 * HOUR - 2), meta('now', 0)];
    expect(retainedIds(edge, NOW).has('in')).toBe(false);
  });

  it('keeps the newest per day between 24 h and 30 days, and drops older ones', () => {
    const m = [
      meta('d2-early', 2 * DAY + 2 * HOUR),
      meta('d2-late', 2 * DAY),
      meta('d3', 3 * DAY),
      meta('d29', 29 * DAY),
      meta('d31', 31 * DAY),
      meta('now', 0),
    ];
    expect([...retainedIds(m, NOW)].sort()).toEqual(['d2-late', 'd29', 'd3', 'now']);
  });

  it('keeps manual and before-… snapshots forever, and always the newest', () => {
    const m = [
      meta('manual', 90 * DAY, 'manual'),
      meta('restore', 90 * DAY, 'before-restore'),
      meta('reload', 90 * DAY, 'before-reload'),
      meta('auto', 60 * DAY),
      meta('newest', 40 * DAY),
    ];
    expect([...retainedIds(m, NOW)].sort()).toEqual(['manual', 'newest', 'reload', 'restore']);
  });
});

describe('History', () => {
  it('records, lists newest first, dedupes autosaves and prunes', async () => {
    let now = NOW - 40 * DAY;
    const kv = memoryKv();
    const h = new History(kv, () => now);
    const first = await h.record('s', src('a'), 'autosave');
    expect(first?.summary).toBe('First version');
    now += 1000;
    expect(await h.record('s', src('a'), 'autosave')).toBeUndefined();
    expect(await h.record('s', src('a'), 'manual', 'Draft 1')).toMatchObject({
      name: 'Draft 1',
      reason: 'manual',
    });
    now = NOW;
    await h.record('s', src('b'), 'autosave');
    await h.record('other', src('z'), 'autosave');
    const list = await h.list('s');
    expect(list.map((m) => [m.reason, m.name])).toEqual([
      ['autosave', undefined],
      ['manual', 'Draft 1'],
    ]);
    expect(kv.data.has(`snap:${first!.id}`)).toBe(false);
    expect((await h.get(list[1]!.id))?.sources.ink).toBe('a');
    expect((await h.latest('s'))?.sources.ink).toBe('b');
    expect(await h.list('missing')).toEqual([]);
  });

  it('gives snapshots strictly increasing timestamps', async () => {
    const h = new History(memoryKv(), () => NOW);
    const a = await h.record('s', src('a'), 'autosave');
    const b = await h.record('s', src('b'), 'autosave');
    expect(b!.timestamp).toBeGreaterThan(a!.timestamp);
  });
});

describe('change summary', () => {
  const anna = readFileSync('fixtures/anna/story.ink', 'utf8');
  const s = (ink: string, characters = '[]', endings = '{}') => ({
    ink,
    characters,
    endings,
    intro: null,
  });

  it('describes message, reply and scene changes', () => {
    const k = '=== a ===\nHi # from:x\n* [Yes] -> b\n=== b ===\nOk # from:x\n';
    expect(summarizeChange(s(k), s(k + 'More # from:x\nAgain # from:x\n'))).toBe('+2 messages');
    expect(summarizeChange(s(k), s(k.replace('Ok # from:x\n', '')))).toBe('−1 message');
    expect(summarizeChange(s(k), s(k.replace('* [Yes] -> b\n', '')))).toBe('−1 reply');
    expect(summarizeChange(s(k), s(k.replaceAll('b', 'c')))).toBe('1 scene renamed');
    expect(summarizeChange(s(k), s(k + '=== c ===\n=== d ===\n'))).toBe('2 scenes added');
    expect(summarizeChange(s(k), s(k.replace('Hi', 'Hello')))).toBe('text edited');
    expect(summarizeChange(s(k), s(k, '[ ]', '{ }'))).toBe('characters edited, endings edited');
    expect(summarizeChange(s(k), s(k))).toBe('No changes');
  });

  it('notices moved scenes', () => {
    const moved = `${anna}\n// ═══ story-graph · editor layout · safe to delete ═══\n// @pos hub 1 2\n`;
    expect(summarizeChange(s(anna), s(moved))).toBe('scenes moved');
  });
});
