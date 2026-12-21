/**
 * The editing session: connects the store with a story folder, the save
 * controller, version history and recent stories. One per page.
 */
import type { Sources } from '../edits/patch';
import { starterFiles, type StarterInput } from '../format/starter';
import type { AdapterKind, StoryFolder } from '../storage/adapter';
import {
  SaveController,
  findUnsavedWork,
  withDefaults,
  type ExternalChange,
  type Timers,
} from '../storage/autosave';
import { BrowserFolder, downloadSources, pickSources, type PickedFile } from '../storage/fallback';
import {
  FsFolder,
  ensurePermission,
  hasFsAccess,
  listFileNames,
  pickDirectory,
  type DirHandle,
} from '../storage/fsAccess';
import type { History, SnapshotMeta } from '../storage/history';
import { MemoryDisk } from '../storage/memory';
import { readStory } from '../storage/read';
import { uniqueName, type RecentStories, type RecentStory } from '../storage/recent';
import { useStore } from './store';

export interface SessionEnv {
  /** How stories are opened: folder access, picked files, or in-memory folders (tests). */
  kind: AdapterKind;
  history: History;
  recents: RecentStories;
  disk?: MemoryDisk;
  timers?: Timers;
  /** Ask the browser not to evict our storage (once per browser). */
  persist?: () => Promise<boolean | undefined>;
}

export type OpenResult =
  | { ok: true }
  | { ok: false; error: string }
  | { ok: false; cancelled: true }
  /** These files were opened in this browser before: continue that copy, or open a new one? */
  | { ok: false; copyOf: RecentStory };

const uuid = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export class Session {
  private controller?: SaveController;
  private folder?: StoryFolder;
  private quietReload = false;
  private readonly unsubscribe: () => void;

  constructor(readonly env: SessionEnv) {
    this.unsubscribe = useStore.subscribe((s, prev) => {
      if (s.sources && s.sources !== prev.sources) this.controller?.update(s.sources);
    });
  }

  /** Stops listening to the store (tests). */
  dispose(): void {
    this.unsubscribe();
    this.controller?.dispose();
  }

  get storyFolder(): StoryFolder | undefined {
    return this.folder;
  }

  get hasFolderAccess(): boolean {
    return this.env.kind === 'fs';
  }

  // ── opening ────────────────────────────────────────────────

  async openFolder(folder: StoryFolder, extra: Partial<RecentStory> = {}): Promise<void> {
    await this.flushAndDispose();
    const read = await readStory(folder);
    const sources = withDefaults(read);
    this.folder = folder;
    this.controller = new SaveController({
      folder,
      history: this.env.history,
      initial: read,
      ...(this.env.timers ? { timers: this.env.timers } : {}),
      events: {
        status: (status, info) => {
          useStore.getState().set({ save: { status, ...info } });
          if (status === 'saved' && info.lastSavedAt) {
            void this.env.recents.update(folder.key, { lastSavedAt: info.lastSavedAt });
          }
        },
        conflict: (change) => useStore.getState().set({ conflict: change }),
        reload: (next, files) => {
          const st = useStore.getState();
          st.replaceSources(next, 'Reload from disk');
          if (!this.quietReload) {
            const names = files.map((f) => folder.files[f]).join(', ');
            st.showToast(`${names} changed outside the editor and was reloaded.`);
          }
        },
      },
    });
    useStore.getState().loadStory(sources, {
      key: folder.key,
      name: folder.name,
      kind: folder.kind,
      files: folder.files,
      canWrite: folder.canWrite,
    });
    await this.env.recents.touch({
      key: folder.key,
      name: folder.name,
      kind: folder.kind,
      lastOpened: Date.now(),
      ...extra,
    });
    const offer = await findUnsavedWork(this.env.history, folder.key, read);
    if (offer) useStore.getState().set({ restoreOffer: offer });
    // A browser-only story lives in versions: make sure there is one to continue from.
    if (!folder.canWrite) await this.env.history.record(folder.key, sources, 'autosave');
    void this.requestPersistOnce();
  }

  /** "Open story folder…" (folder access). */
  async openWithPicker(): Promise<OpenResult> {
    const handle = await pickDirectory();
    if (!handle) return { ok: false, cancelled: true };
    const names = await listFileNames(handle);
    if (!names.some((n) => n.toLowerCase().endsWith('.ink'))) {
      return {
        ok: false,
        error: `“${handle.name}” has no .ink file. Choose a story folder, or start a new story.`,
      };
    }
    await this.openHandle(handle);
    return { ok: true };
  }

  /** "Open files…" or files dropped on the page (fallback). */
  async openFiles(files: PickedFile[], asNewCopy = false): Promise<OpenResult> {
    const picked = pickSources(files);
    if (!picked.ok) return picked;
    if (!asNewCopy) {
      const copy = await this.env.recents.copyOf(picked.storyFile);
      if (copy) return { ok: false, copyOf: copy };
    }
    const present: Partial<Sources> = { ink: picked.sources.ink };
    if (!picked.missing.includes('characters.json')) present.characters = picked.sources.characters;
    if (!picked.missing.includes('endings.json')) present.endings = picked.sources.endings;
    if (picked.sources.intro !== null) present.intro = picked.sources.intro;
    const names = (await this.env.recents.list()).map((r) => r.name);
    const name = uniqueName(names, picked.storyFile.replace(/\.ink$/i, ''));
    await this.openFolder(
      new BrowserFolder(`browser:${uuid()}`, name, present, picked.lastModified, picked.storyFile),
      { source: picked.storyFile },
    );
    return { ok: true };
  }

  /** "Continue" on the start screen. */
  async continueRecent(entry: RecentStory): Promise<OpenResult> {
    if (entry.kind === 'fs') {
      const handle = entry.handle as DirHandle | undefined;
      if (!handle)
        return { ok: false, error: 'This folder can no longer be opened. Open it again.' };
      if (!(await ensurePermission(handle))) {
        return { ok: false, error: `The editor needs permission to open “${entry.name}”.` };
      }
      await this.openFolder(await FsFolder.open(handle, entry.key), { handle });
      return { ok: true };
    }
    if (entry.kind === 'memory') {
      if (!this.env.disk?.folders.has(entry.name))
        return { ok: false, error: 'This story is gone.' };
      await this.openFolder(this.env.disk.open(entry.name));
      return { ok: true };
    }
    const latest = await this.env.history.latest(entry.key);
    if (!latest)
      return { ok: false, error: 'No saved version of this story was found in this browser.' };
    const t = latest.timestamp;
    await this.openFolder(
      new BrowserFolder(entry.key, entry.name, latest.sources, {
        ink: t,
        characters: t,
        endings: t,
        intro: t,
      }),
    );
    return { ok: true };
  }

  /** Opens a memory folder by name (tests, `?storage=memory`). */
  async openMemory(name: string): Promise<OpenResult> {
    if (!this.env.disk?.folders.has(name))
      return { ok: false, error: `No story called “${name}”.` };
    await this.openFolder(this.env.disk.open(name));
    return { ok: true };
  }

  /** "New story…": writes the starter files into an empty folder (or the browser). */
  async newStory(input: StarterInput): Promise<OpenResult> {
    const files = starterFiles(input);
    if (this.env.kind === 'fs') {
      const handle = await pickDirectory();
      if (!handle) return { ok: false, cancelled: true };
      const names = (await listFileNames(handle)).filter((n) => !n.startsWith('.'));
      if (names.length > 0) {
        return {
          ok: false,
          error: `“${handle.name}” isn't empty. Choose or create an empty folder for the new story.`,
        };
      }
      const key = uuid();
      const folder = await FsFolder.open(handle, key);
      for (const f of ['ink', 'characters', 'endings', 'intro'] as const) {
        const text = files[f];
        if (text !== null) await folder.write(f, text);
      }
      await this.openFolder(folder, { handle });
      return { ok: true };
    }
    const name = input.title.trim() || 'Untitled story';
    if (this.env.kind === 'memory' && this.env.disk) {
      this.env.disk.setFolder(name, {
        'story.ink': files.ink,
        'characters.json': files.characters,
        'endings.json': files.endings,
        'intro.json': files.intro ?? undefined,
      });
      await this.openFolder(this.env.disk.open(name));
      return { ok: true };
    }
    await this.openFolder(new BrowserFolder(`browser:${uuid()}`, name, files));
    return { ok: true };
  }

  async close(): Promise<void> {
    await this.flushAndDispose();
    this.folder = undefined;
    useStore.getState().closeStory();
  }

  // ── saving ─────────────────────────────────────────────────

  saveNow(): Promise<void> {
    return this.controller?.saveNow(true) ?? Promise.resolve();
  }

  checkExternal(): Promise<ExternalChange | undefined> {
    return this.controller?.checkExternal() ?? Promise.resolve(undefined);
  }

  async loadTheirs(): Promise<void> {
    const change = useStore.getState().conflict;
    if (!change || !this.controller) return;
    useStore.getState().set({ conflict: undefined, compare: undefined });
    this.quietReload = true;
    try {
      await this.controller.loadTheirs(change);
    } finally {
      this.quietReload = false;
    }
  }

  async keepMine(): Promise<void> {
    const change = useStore.getState().conflict;
    if (!change || !this.controller) return;
    useStore.getState().set({ conflict: undefined, compare: undefined });
    await this.controller.keepMine(change);
  }

  download(): void {
    const { sources } = useStore.getState();
    if (sources && this.folder) downloadSources(sources, this.folder.files);
  }

  // ── versions ───────────────────────────────────────────────

  listVersions(): Promise<SnapshotMeta[]> {
    return this.folder ? this.env.history.list(this.folder.key) : Promise.resolve([]);
  }

  getVersion(id: string) {
    return this.env.history.get(id);
  }

  async saveVersion(name: string): Promise<void> {
    await this.controller?.saveVersion(name);
  }

  /** Restores a version; the current work is kept as a "before restore" version first. */
  async restoreVersion(id: string): Promise<void> {
    const snap = await this.env.history.get(id);
    if (!snap || !this.controller) return;
    await this.controller.snapshot('before-restore');
    useStore.getState().replaceSources(restoredSources(snap.sources), 'Restore version');
  }

  async acceptRestoreOffer(): Promise<void> {
    const offer = useStore.getState().restoreOffer;
    if (!offer || !this.controller) return;
    useStore.getState().set({ restoreOffer: undefined });
    await this.controller.snapshot('before-restore');
    useStore.getState().replaceSources(restoredSources(offer.sources), 'Restore unsaved work');
  }

  // ── internals ──────────────────────────────────────────────

  private async openHandle(handle: DirHandle): Promise<void> {
    const recent = await this.env.recents.list();
    let key: string | undefined;
    for (const r of recent) {
      const h = r.handle as DirHandle | undefined;
      if (r.kind === 'fs' && h && (await h.isSameEntry(handle).catch(() => false))) key = r.key;
    }
    await this.openFolder(await FsFolder.open(handle, key ?? uuid()), { handle });
  }

  private async flushAndDispose(): Promise<void> {
    if (!this.controller) return;
    try {
      if (!this.controller.isPaused) await this.controller.saveNow();
      await this.controller.idle();
    } finally {
      this.controller.dispose();
      this.controller = undefined;
    }
  }

  private async requestPersistOnce(): Promise<void> {
    const KEY = 'story-graph:persist';
    try {
      if (globalThis.localStorage?.getItem(KEY)) return;
      const result = await this.env.persist?.();
      if (result !== undefined)
        globalThis.localStorage?.setItem(KEY, result ? 'granted' : 'denied');
    } catch {
      // Not supported: carry on.
    }
  }
}

/**
 * A version's sources as restored. A version without intro.json (recorded
 * before the intro existed) keeps the current intro: restoring never removes
 * the file (CLAUDE.md §7.1).
 */
export function restoredSources(snapshot: Sources): Sources {
  const current = useStore.getState().sources;
  return snapshot.intro === null && current ? { ...snapshot, intro: current.intro } : snapshot;
}

/** Whether the browser has promised not to clear our storage. */
export async function storagePersisted(): Promise<boolean | undefined> {
  try {
    return await navigator.storage?.persisted?.();
  } catch {
    return undefined;
  }
}

export function defaultAdapterKind(search: string): AdapterKind {
  const p = new URLSearchParams(search);
  if (p.get('storage') === 'memory' || p.has('fixture')) return 'memory';
  if (p.get('storage') === 'fallback') return 'fallback';
  return hasFsAccess() ? 'fs' : 'fallback';
}
