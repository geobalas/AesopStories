import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sources } from '../../src/edits';
import { Session } from '../../src/state/session';
import { useStore } from '../../src/state/store';
import { AUTOSAVE_DELAY, withDefaults } from '../../src/storage/autosave';
import { downloadSources } from '../../src/storage/fallback';
import { hashSources } from '../../src/storage/hash';
import { History, memoryKv } from '../../src/storage/history';
import { MemoryDisk } from '../../src/storage/memory';
import { RecentStories } from '../../src/storage/recent';
import { summarizeChange } from '../../src/storage/summary';
import { CHARS, ENDS, INK, setup } from './helpers';

const INTRO = '{\n  "screens": [\n    { "id": "s1", "text": "One." }\n  ]\n}\n';
const WITH_INTRO = {
  'story.ink': INK,
  'characters.json': CHARS,
  'endings.json': ENDS,
  'intro.json': INTRO,
};
const src = (ink: string, intro: string | null = INTRO): Sources => ({
  ink,
  characters: CHARS,
  endings: ENDS,
  intro,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-20T12:00:00'));
});
afterEach(() => vi.useRealTimers());

describe('auto-save and intro.json', () => {
  it('reads intro.json; a missing one is null', async () => {
    expect(withDefaults((await setup(WITH_INTRO)).initial).intro).toBe(INTRO);
    expect(withDefaults((await setup()).initial).intro).toBeNull();
  });

  it('writes intro.json only when it changed', async () => {
    const t = await setup(WITH_INTRO);
    t.ctl.update(src(INK + 'x\n'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.disk.writes.map((w) => w.file)).toEqual(['story.ink']);
    const edited = INTRO.replace('One.', 'Uno.');
    t.ctl.update(src(INK + 'x\n', edited));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.disk.writes.map((w) => w.file)).toEqual(['story.ink', 'intro.json']);
    expect(t.disk.read('s', 'intro.json')).toBe(edited);
  });

  it('never creates a missing intro.json on save, even a forced one', async () => {
    const t = await setup();
    t.ctl.update(src(INK + 'x\n', null));
    await t.ctl.saveNow(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.disk.read('s', 'intro.json')).toBeUndefined();
    expect(t.disk.writes.map((w) => w.file)).toEqual(['story.ink']);
  });

  it('creates it once it has text (a screen was added)', async () => {
    const t = await setup();
    t.ctl.update(src(INK, INTRO));
    expect(t.ctl.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(t.disk.writes.map((w) => w.file)).toEqual(['intro.json']);
    expect(t.disk.read('s', 'intro.json')).toBe(INTRO);
  });

  it('never deletes it: null in the editor (undoing its creation) writes nothing', async () => {
    const t = await setup(WITH_INTRO);
    t.ctl.update(src(INK, null));
    expect(t.ctl.dirty).toBe(false);
    await t.ctl.saveNow(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.disk.read('s', 'intro.json')).toBe(INTRO);
    expect(t.disk.writes).toEqual([]);
  });

  it('an external change to intro.json pauses auto-save when there are local edits', async () => {
    const t = await setup(WITH_INTRO);
    t.disk.writeExternal('s', 'intro.json', '{"screens":[]}');
    t.ctl.update(src(INK, INTRO.replace('One.', 'Mine.')));
    await t.ctl.checkExternal(); // on window focus
    expect(t.ctl.status).toBe('paused');
    expect(t.conflicts[0]?.files).toEqual(['intro']);
    expect(t.conflicts[0]?.theirs.intro).toBe('{"screens":[]}');
  });

  it('without local edits it reloads; a deleted intro.json reads as null', async () => {
    const t = await setup(WITH_INTRO);
    t.disk.writeExternal('s', 'intro.json', '{"screens":[]}');
    expect((await t.ctl.checkExternal())?.files).toEqual(['intro']);
    expect(t.reloads.at(-1)?.intro).toBe('{"screens":[]}');
    t.disk.deleteExternal('s', 'intro.json');
    expect((await t.ctl.checkExternal())?.theirs.intro).toBeNull();
  });

  it('versions include intro.json and summarise its changes', async () => {
    const t = await setup(WITH_INTRO);
    const edited = INTRO.replace('One.', 'Uno.');
    t.ctl.update(src(INK, edited));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    const [v] = await t.history.list(t.folder.key);
    expect(v?.summary).toBe('intro: 1 screen edited');
    expect((await t.history.get(v!.id))?.sources.intro).toBe(edited);
  });
});

describe('version summaries for the intro', () => {
  const two = '{"screens":[{"id":"s1","text":"A"},{"id":"s2","text":"B"}]}';
  const s = (intro: string | null) => src(INK, intro);
  it('names what changed', () => {
    expect(summarizeChange(s(null), s(two))).toBe('intro added');
    expect(
      summarizeChange(s(two), s('{"screens":[{"id":"s2","text":"B"},{"id":"s1","text":"A"}]}')),
    ).toBe('intro: screens reordered');
    expect(
      summarizeChange(s(two), s('{"screens":[{"id":"s1","text":"A"},{"id":"s3","text":""}]}')),
    ).toBe('intro: 1 screen added, 1 screen deleted');
    expect(summarizeChange(s(two), s(two.replace('"B"', '"C"')))).toBe('intro: 1 screen edited');
    expect(summarizeChange(s(two), s(two + '\n'))).toBe('intro edited');
    expect(summarizeChange(s(two), s('{'))).toBe('intro edited');
  });
});

describe('older versions (before intro.json was a story file)', () => {
  it('read as intro null and keep their hash', async () => {
    const kv = memoryKv();
    const history = new History(kv);
    const old = { ink: INK, characters: CHARS, endings: ENDS };
    const meta = await history.record('k', { ...old, intro: null }, 'autosave');
    // What an older version looks like in the store: no intro key at all.
    await kv.set(`snap:${meta!.id}`, old);
    expect((await history.get(meta!.id))?.sources).toEqual({ ...old, intro: null });
    expect(hashSources({ ...old, intro: null })).toBe(hashSources(old));
    expect(await history.record('k', { ...old, intro: null }, 'autosave')).toBeUndefined();
  });
});

describe('downloads (fallback)', () => {
  it('skip intro.json when there is none', () => {
    const names: string[] = [];
    const doc = {
      createElement: () => ({
        click() {},
        remove() {},
        set download(n: string) {
          names.push(n);
        },
      }),
      body: { appendChild() {} },
    };
    vi.stubGlobal('document', doc);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
    const files = {
      ink: 'story.ink',
      characters: 'characters.json',
      endings: 'endings.json',
      intro: 'intro.json',
    };
    downloadSources(src(INK, null), files);
    expect(names).toEqual(['story.ink', 'characters.json', 'endings.json']);
    names.length = 0;
    downloadSources(src(INK), files);
    expect(names).toEqual(['story.ink', 'characters.json', 'endings.json', 'intro.json']);
    vi.unstubAllGlobals();
  });
});

// ─── Session: round trip, new story, undo, restore ───────────────────────────

const read = (dir: string, f: string) => readFileSync(`fixtures/${dir}/${f}`, 'utf8');
const fixture = (dir: string) => ({
  'story.ink': read(dir, 'story.ink'),
  'characters.json': read(dir, 'characters.json'),
  'endings.json': read(dir, 'endings.json'),
  'intro.json': read(dir, 'intro.json'),
});

const withoutIntro = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).filter(([name]) => name !== 'intro.json'));

describe('session and intro.json', () => {
  let session: Session;
  let disk: MemoryDisk;
  let history: History;
  const st = () => useStore.getState();

  beforeEach(() => {
    disk = new MemoryDisk();
    const kv = memoryKv();
    history = new History(kv);
    session = new Session({ kind: 'memory', history, recents: new RecentStories(kv), disk });
  });
  afterEach(() => {
    session.dispose();
    st().closeStory();
  });

  for (const dir of ['anna', 'two-characters']) {
    it(`${dir}: open and save without changes leaves every file byte-identical`, async () => {
      const files = fixture(dir);
      disk.setFolder(dir, files);
      await session.openMemory(dir);
      expect(st().sources!.intro).toBe(files['intro.json']);
      await session.saveNow();
      await vi.advanceTimersByTimeAsync(5000);
      expect(disk.writes).toEqual([]);
      for (const [name, text] of Object.entries(files)) expect(disk.read(dir, name)).toBe(text);
    });
  }

  it('a story without intro.json stays without it after saving, and shows INTRO003', async () => {
    const rest = withoutIntro(fixture('anna'));
    disk.setFolder('bare', rest);
    await session.openMemory('bare');
    expect(st().sources!.intro).toBeNull();
    expect(st().derived!.problems.filter((p) => p.rule === 'INTRO003')).toHaveLength(1);
    st().dispatch({ type: 'moveCards', moves: [{ knot: 'start', x: 1, y: 2 }] });
    await session.saveNow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.read('bare', 'intro.json')).toBeUndefined();
    expect(disk.writes.map((w) => w.file)).toEqual(['story.ink']);
  });

  it('"New story" writes the starter intro.json, which raises only INTRO005', async () => {
    await session.newStory({ title: 'Night', characterName: 'Sam', color: '#112233' });
    expect(disk.read('Night', 'intro.json')).toBe(
      '{\n  "screens": [\n    { "id": "s1", "text": "Write the first intro line here." }\n  ]\n}\n',
    );
    const ps = st().derived!.problems.filter((p) => p.severity !== 'info');
    expect(ps.map((p) => p.rule)).toEqual(['INTRO005']);
  });

  it('adding a screen creates the file; undo leaves it on disk (never deleted)', async () => {
    const rest = withoutIntro(fixture('anna'));
    disk.setFolder('bare', rest);
    await session.openMemory('bare');
    expect(st().dispatch({ type: 'addIntroScreen', text: 'Hello.' })).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    const created = disk.read('bare', 'intro.json');
    expect(created).toBe('{\n  "screens": [\n    { "id": "s1", "text": "Hello." }\n  ]\n}\n');
    st().undo();
    expect(st().sources!.intro).toBeNull();
    await session.saveNow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(disk.read('bare', 'intro.json')).toBe(created);
  });

  it('typing in one screen merges into one undo step', async () => {
    disk.setFolder('anna', fixture('anna'));
    await session.openMemory('anna');
    for (const text of ['N', 'No', 'Noo']) {
      st().dispatch({ type: 'setIntroText', index: 1, text }, { merge: 'field:1' });
    }
    expect(st().undoStack.map((u) => u.label)).toEqual(['Edit intro screen']);
    st().undo();
    expect(st().sources!.intro).toBe(read('anna', 'intro.json'));
  });

  it('restoring a version brings the intro back', async () => {
    disk.setFolder('anna', fixture('anna'));
    await session.openMemory('anna');
    st().dispatch({ type: 'deleteIntroScreen', index: 0 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    const first = (await session.listVersions()).at(-1)!;
    st().dispatch({ type: 'moveIntroScreen', from: 2, to: 0 });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    const edited = st().sources!.intro;
    await session.restoreVersion(first.id);
    expect(st().sources!.intro).not.toBe(edited);
    expect(st().sources!.intro).toBe((await history.get(first.id))!.sources.intro);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY);
    expect(disk.read('anna', 'intro.json')).toBe(st().sources!.intro);
  });

  it('restoring a version from before the intro existed keeps the current intro', async () => {
    disk.setFolder('anna', fixture('anna'));
    await session.openMemory('anna');
    const old = { ink: read('anna', 'story.ink'), characters: CHARS, endings: ENDS };
    const meta = await history.record(st().story!.key, { ...old, intro: null }, 'manual', 'old');
    await session.restoreVersion(meta!.id);
    expect(st().sources!.characters).toBe(CHARS);
    expect(st().sources!.intro).toBe(read('anna', 'intro.json'));
  });
});
