import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOSAVE_DELAY, findUnsavedWork, withDefaults } from '../../src/storage/autosave';
import { readStory } from '../../src/storage/read';
import { CHARS, ENDS, INK, setup } from './helpers';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00'));
});
afterEach(() => vi.useRealTimers());

const edit = (ink: string) => ({ ink, characters: CHARS, endings: ENDS, intro: null });

describe('auto-save', () => {
  it('opening without edits writes nothing', async () => {
    const t = await setup();
    t.ctl.update(withDefaults(t.initial));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.disk.writes).toEqual([]);
    expect(t.ctl.status).toBe('saved');
    expect(await t.history.list(t.folder.key)).toEqual([]);
  });

  it('is debounced 1.5 s after the last edit and writes only changed files', async () => {
    const t = await setup();
    t.ctl.update(edit(INK + 'a\n'));
    await vi.advanceTimersByTimeAsync(1000);
    t.ctl.update(edit(INK + 'ab\n'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY - 1);
    expect(t.disk.writes).toEqual([]);
    expect(t.ctl.status).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(1);
    expect(t.disk.writes).toEqual([{ folder: 's', file: 'story.ink', text: INK + 'ab\n' }]);
    expect(t.ctl.status).toBe('saved');
    expect(t.log).toEqual(['unsaved', 'unsaved', 'saving', 'saved']);
    const versions = await t.history.list(t.folder.key);
    expect(versions.map((v) => [v.reason, v.summary])).toEqual([['autosave', '+1 message']]);
  });

  it('editing back to the saved text cancels the pending save', async () => {
    const t = await setup();
    t.ctl.update(edit(INK + 'x'));
    t.ctl.update(edit(INK));
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.disk.writes).toEqual([]);
    expect(t.ctl.status).toBe('saved');
  });

  it('saveNow saves immediately; identical snapshots are not stored twice', async () => {
    const t = await setup();
    t.ctl.update(edit(INK + 'x\n'));
    await t.ctl.saveNow();
    expect(t.disk.read('s', 'story.ink')).toBe(INK + 'x\n');
    await t.ctl.saveNow(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.disk.writes).toHaveLength(1);
    expect(await t.history.list(t.folder.key)).toHaveLength(1);
  });

  it('creates missing JSON files on the first save, and only those', async () => {
    const t = await setup({ 'story.ink': INK, 'endings.json': '{ }' });
    expect(withDefaults(t.initial)).toEqual({
      ink: INK,
      characters: '[]\n',
      endings: '{ }',
      intro: null,
    });
    t.ctl.update(withDefaults(t.initial));
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.disk.writes).toEqual([]);
    t.ctl.update({ ink: INK + 'y\n', characters: '[]\n', endings: '{ }', intro: null });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.disk.writes.map((w) => [w.file, w.text])).toEqual([
      ['story.ink', INK + 'y\n'],
      ['characters.json', '[]\n'],
    ]);
  });

  it('saves edits made while a save is running', async () => {
    const t = await setup();
    t.ctl.update(edit('1'));
    const p = t.ctl.saveNow();
    t.ctl.update(edit('2'));
    await p;
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.disk.read('s', 'story.ink')).toBe('2');
    expect(t.ctl.status).toBe('saved');
  });
});

describe('write failures', () => {
  it('retries with backoff, keeps the work in versions, then recovers', async () => {
    const t = await setup();
    t.disk.failWrites = 2;
    t.ctl.update(edit('new'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.ctl.status).toBe('retrying');
    expect((await t.history.latest(t.folder.key))?.sources.ink).toBe('new');
    await vi.advanceTimersByTimeAsync(2000);
    expect(t.ctl.status).toBe('retrying');
    await vi.advanceTimersByTimeAsync(3999);
    expect(t.disk.read('s', 'story.ink')).toBe(INK);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.disk.read('s', 'story.ink')).toBe('new');
    expect(t.ctl.status).toBe('saved');
  });
});

describe('external changes', () => {
  it('with local edits: pauses auto-save and reports the conflict', async () => {
    const t = await setup();
    t.disk.writeExternal('s', 'story.ink', 'theirs');
    t.ctl.update(edit('mine'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.ctl.status).toBe('paused');
    expect(t.conflicts.map((c) => [c.files, c.theirs.ink])).toEqual([[['ink'], 'theirs']]);
    expect(t.disk.read('s', 'story.ink')).toBe('theirs');
    t.ctl.update(edit('mine 2'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.disk.read('s', 'story.ink')).toBe('theirs');
  });

  it('Keep mine overwrites; Load theirs keeps current work in versions first', async () => {
    const a = await setup();
    a.disk.writeExternal('s', 'story.ink', 'theirs');
    a.ctl.update(edit('mine'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    await a.ctl.keepMine(a.conflicts[0]!);
    expect(a.disk.read('s', 'story.ink')).toBe('mine');
    expect(a.ctl.status).toBe('saved');

    const b = await setup();
    b.disk.writeExternal('s', 'story.ink', 'theirs');
    b.ctl.update(edit('mine'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    await b.ctl.loadTheirs(b.conflicts[0]!);
    expect(b.reloads.at(-1)?.ink).toBe('theirs');
    const versions = await b.history.list(b.folder.key);
    expect(versions[0]?.reason).toBe('before-reload');
    expect((await b.history.get(versions[0]!.id))?.sources.ink).toBe('mine');
    expect(b.ctl.status).toBe('saved');
    expect(b.ctl.dirty).toBe(false);
  });

  it('without local edits: reloads on focus', async () => {
    const t = await setup();
    expect(await t.ctl.checkExternal()).toBeUndefined();
    t.disk.writeExternal('s', 'characters.json', '[]');
    const change = await t.ctl.checkExternal();
    expect(change?.files).toEqual(['characters']);
    expect(t.reloads).toEqual([{ ink: INK, characters: '[]', endings: ENDS, intro: null }]);
    expect(await t.ctl.checkExternal()).toBeUndefined();
  });

  it('a touched file with the same content is not a change; a deleted file is', async () => {
    const t = await setup();
    t.disk.writeExternal('s', 'story.ink', INK);
    expect(await t.ctl.checkExternal()).toBeUndefined();
    t.disk.deleteExternal('s', 'endings.json');
    expect((await t.ctl.checkExternal())?.theirs.endings).toBe('{}\n');
  });
});

describe('fallback (no folder access)', () => {
  it('saves to versions only and says so', async () => {
    const t = await setup();
    const folder = Object.assign(
      Object.create(Object.getPrototypeOf(t.folder) as object),
      t.folder,
      {
        canWrite: false,
      },
    ) as typeof t.folder;
    const { SaveController } = await import('../../src/storage/autosave');
    const ctl = new SaveController({ folder, history: t.history, initial: t.initial });
    expect(ctl.status).toBe('browser');
    ctl.update(edit('x'));
    expect(ctl.status).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(ctl.status).toBe('browser');
    expect(t.disk.writes).toEqual([]);
    expect((await t.history.latest(folder.key))?.sources.ink).toBe('x');
    expect(await ctl.checkExternal()).toBeUndefined();
  });
});

describe('session restore', () => {
  it('offers the newest snapshot only when it is newer than the files and different', async () => {
    const t = await setup();
    expect(await findUnsavedWork(t.history, t.folder.key, t.initial)).toBeUndefined();
    vi.setSystemTime(new Date('2026-12-20T12:05:00'));
    await t.history.record(t.folder.key, edit('crashed'), 'autosave');
    const found = await findUnsavedWork(t.history, t.folder.key, await readStory(t.folder));
    expect(found?.sources.ink).toBe('crashed');
    vi.setSystemTime(new Date('2026-12-20T12:10:00'));
    t.disk.writeExternal('s', 'story.ink', 'edited later');
    expect(
      await findUnsavedWork(t.history, t.folder.key, await readStory(t.folder)),
    ).toBeUndefined();
    await t.history.record(t.folder.key, edit('edited later'), 'autosave');
    expect(
      await findUnsavedWork(t.history, t.folder.key, await readStory(t.folder)),
    ).toBeUndefined();
  });
});
