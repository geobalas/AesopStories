import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session } from '../../src/state/session';
import { useStore } from '../../src/state/store';
import { AUTOSAVE_DELAY } from '../../src/storage/autosave';
import { History, memoryKv } from '../../src/storage/history';
import { MemoryDisk } from '../../src/storage/memory';
import { RecentStories } from '../../src/storage/recent';
import { LAYOUT_HEADER } from '../../src/syntax';

const fx = (dir: string) => ({
  'story.ink': readFileSync(`fixtures/${dir}/story.ink`, 'utf8'),
  'characters.json': readFileSync(`fixtures/${dir}/characters.json`, 'utf8'),
  'endings.json': readFileSync(`fixtures/${dir}/endings.json`, 'utf8'),
});

let session: Session;
let disk: MemoryDisk;
let history: History;
let recents: RecentStories;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00'));
  disk = new MemoryDisk();
  disk.setFolder('anna', fx('anna'));
  disk.setFolder('two', fx('two-characters'));
  const kv = memoryKv();
  history = new History(kv);
  recents = new RecentStories(kv);
  session = new Session({ kind: 'memory', history, recents, disk });
});
afterEach(() => {
  session.dispose();
  useStore.getState().closeStory();
  vi.useRealTimers();
});

const st = () => useStore.getState();

describe('session', () => {
  it('open → save with no edits → files byte-identical, no layout block added', async () => {
    const before = fx('anna');
    await session.openMemory('anna');
    expect(st().story).toMatchObject({ name: 'anna', kind: 'memory', canWrite: true });
    await session.saveNow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.writes).toEqual([]);
    expect(disk.read('anna', 'story.ink')).toBe(before['story.ink']);
    expect(disk.read('anna', 'story.ink')).not.toContain(LAYOUT_HEADER);
    expect(st().save.status).toBe('saved');
  });

  it('moving cards: one line per move after the first, auto-saved; undo and redo', async () => {
    await session.openMemory('two');
    const src = st().sources!.ink;
    expect(
      st().dispatch({ type: 'moveCards', moves: [{ knot: 'anna_wait', x: 350, y: 60 }] }),
    ).toBe(true);
    expect(st().save.status).toBe('unsaved');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    const saved = disk.read('two', 'story.ink')!;
    expect(saved).toBe(src.replace('// @pos anna_wait 340 40', '// @pos anna_wait 350 60'));
    expect(disk.writes.map((w) => w.file)).toEqual(['story.ink']);

    expect(
      st().dispatch({ type: 'moveCards', moves: [{ knot: 'anna_wait', x: 350, y: 60 }] }),
    ).toBe(false);
    st().undo();
    expect(st().sources!.ink).toBe(src);
    expect(st().redoStack).toHaveLength(1);
    st().redo();
    expect(st().sources!.ink).toBe(saved);
    st().undo();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(disk.read('two', 'story.ink')).toBe(src);
    expect(st().undoStack.map((u) => u.label)).toEqual([]);
    expect(st().redoStack.map((u) => u.label)).toEqual(['Move scene']);
  });

  it('restoring a version records "before restore" first, and can be restored back', async () => {
    await session.openMemory('two');
    const original = st().sources!.ink;
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'start', x: 5, y: 5 }] });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    vi.advanceTimersByTime(60_000);
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'start', x: 9, y: 9 }] });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    let versions = await session.listVersions();
    expect(versions.map((v) => v.reason)).toEqual(['autosave', 'autosave']);

    await session.restoreVersion(versions[1]!.id);
    versions = await session.listVersions();
    expect(versions[0]!.reason).toBe('before-restore');
    expect(st().sources!.ink).toContain('// @pos start 5 5');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(disk.read('two', 'story.ink')).toContain('// @pos start 5 5');

    const before = (await session.listVersions()).find((v) => v.reason === 'before-restore')!;
    await session.restoreVersion(before.id);
    expect(st().sources!.ink).toContain('// @pos start 9 9');
    expect(original).toContain('// @pos start 0 40');
  });

  it('named versions and the restore offer after a crash', async () => {
    await session.openMemory('two');
    await session.saveVersion('Before the twist');
    expect((await session.listVersions())[0]).toMatchObject({
      reason: 'manual',
      name: 'Before the twist',
    });

    // Simulate a crash: a newer version than the files exists.
    vi.advanceTimersByTime(60_000);
    const crashed = { ...st().sources!, ink: st().sources!.ink + '\n// unsaved\n' };
    await history.record(st().story!.key, crashed, 'autosave');
    await session.close();
    await session.openMemory('two');
    expect(st().restoreOffer?.sources.ink).toBe(crashed.ink);
    await session.acceptRestoreOffer();
    expect(st().sources!.ink).toBe(crashed.ink);
    expect(st().restoreOffer).toBeUndefined();
  });

  it('an external change with local edits raises the banner; Keep mine overwrites', async () => {
    await session.openMemory('two');
    disk.writeExternal('two', 'endings.json', '{}');
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'start', x: 1, y: 1 }] });
    // The changed file is checked on focus.
    await session.checkExternal();
    expect(st().conflict?.files).toEqual(['endings']);
    expect(st().save.status).toBe('paused');
    await session.keepMine();
    expect(st().conflict).toBeUndefined();
    expect(disk.read('two', 'endings.json')).toBe(fx('two-characters')['endings.json']);
    expect(disk.read('two', 'story.ink')).toContain('// @pos start 1 1');
  });

  it('an external change without local edits reloads and shows a toast; Load theirs', async () => {
    await session.openMemory('two');
    disk.writeExternal('two', 'story.ink', '=== x ===\n');
    await session.checkExternal();
    expect(st().sources!.ink).toBe('=== x ===\n');
    expect(st().toast?.text).toBe('story.ink changed outside the editor and was reloaded.');

    disk.writeExternal('two', 'story.ink', '=== y ===\n');
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'x', x: 1, y: 1 }] });
    await session.checkExternal();
    expect(st().conflict).toBeDefined();
    await session.loadTheirs();
    expect(st().sources!.ink).toBe('=== y ===\n');
    expect((await session.listVersions())[0]?.reason).toBe('before-reload');
    expect(st().save.status).toBe('saved');
  });

  it('remembers recent stories, newest first', async () => {
    await session.openMemory('anna');
    await session.openMemory('two');
    expect((await recents.list()).map((r) => r.name)).toEqual(['two', 'anna']);
    await session.close();
    expect((await session.continueRecent((await recents.list())[1]!)).ok).toBe(true);
    expect(st().story?.name).toBe('anna');
  });

  it('new story in memory, and browser-only stories (fallback) continue from versions', async () => {
    expect(
      (await session.newStory({ title: 'Night', characterName: 'Sam', color: '#112233' })).ok,
    ).toBe(true);
    expect(disk.read('Night', 'characters.json')).toContain('"id": "sam"');
    expect(st().derived!.view.cards.map((c) => c.id)).toEqual(['sam_start']);

    const fb = new Session({ kind: 'fallback', history, recents });
    session.dispose();
    session = fb;
    const r = await fb.openFiles([{ name: 'story.ink', text: '=== a ===\nHi # from:x\n' }]);
    expect(r.ok).toBe(true);
    expect(st().story).toMatchObject({ kind: 'fallback', canWrite: false, name: 'story' });
    expect(st().save.status).toBe('browser');
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'a', x: 1, y: 2 }] });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(st().save.status).toBe('browser');
    const entry = (await recents.list())[0]!;
    await fb.close();
    await fb.continueRecent(entry);
    expect(st().sources!.ink).toContain('// @pos a 1 2');
    expect(st().sources!.characters).toBe('[]\n');
  });

  it('opening the same files again asks first; a new copy gets its own name', async () => {
    const fb = new Session({ kind: 'fallback', history, recents });
    session.dispose();
    session = fb;
    const files = [{ name: 'story.ink', text: '=== a ===\nHi # from:x\n' }];
    expect((await fb.openFiles(files)).ok).toBe(true);
    const first = (await recents.list())[0]!;
    expect(first).toMatchObject({ name: 'story', source: 'story.ink' });
    await fb.close();
    const again = await fb.openFiles(files);
    expect(again).toEqual({ ok: false, copyOf: expect.objectContaining({ key: first.key }) });
    expect(st().story).toBeUndefined();
    expect((await fb.openFiles(files, true)).ok).toBe(true);
    expect(st().story?.name).toBe('story (2)');
    expect((await recents.list()).map((r) => r.name)).toEqual(['story (2)', 'story']);
    // The newest copy is the one offered next time.
    await fb.close();
    const third = await fb.openFiles(files);
    expect(!third.ok && 'copyOf' in third && third.copyOf.name).toBe('story (2)');
  });
});

describe('raw Ink editor', () => {
  it('applying invalid Ink still saves, and reports SYN and compiler problems', async () => {
    await session.openMemory('two');
    const text = '=== anna_relief ===\n{broken\nGood. # from:anna\n-> nowhere\n';
    expect(st().dispatch({ type: 'replaceSceneText', name: 'anna_relief', text })).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY + 100);
    expect(disk.read('two', 'story.ink')).toContain(text);
    const ids = st().derived!.problems.map((p) => p.id.split('@')[0]);
    expect(ids).toContain('SYN001');
    expect(ids).toContain('FLOW001');
    const { compileInk } = await import('../../src/compiler/compile');
    expect(compileInk(st().sources!.ink).messages.some((m) => m.severity === 'error')).toBe(true);
  });
});
