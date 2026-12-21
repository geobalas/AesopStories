/**
 * The save controller (CLAUDE.md §7.1): debounced auto-save of changed files,
 * version snapshots, external change detection and write-failure retry.
 * Pure logic with injected clock/timers, so it runs in Node tests.
 */
import type { FileKey, Sources } from '../edits/patch';
import { FILE_KEYS, type FileMeta, type ReadResult, type StoryFolder } from './adapter';
import { hashSources, hashText } from './hash';
import type { History, Snapshot, SnapshotReason } from './history';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'retrying' | 'browser' | 'paused';

export const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  unsaved: 'Unsaved changes',
  retrying: 'Not saved — retrying',
  browser: 'Saved in this browser',
  paused: 'Paused — file changed on disk',
};

export const AUTOSAVE_DELAY = 1500;
export const RETRY_DELAYS = [2000, 4000, 8000, 16000, 30000, 60000];

/**
 * Content written for a characters/endings file that doesn't exist yet.
 * intro.json is never created by saving: a missing one stays `null` (INTRO003)
 * until the writer adds a screen.
 */
export const MISSING_FILE_DEFAULTS: Record<'characters' | 'endings', string> = {
  characters: '[]\n',
  endings: '{}\n',
};

/** What a file reads as when it's missing on disk. */
function missingText(f: FileKey): string | null {
  return f === 'ink' ? '' : f === 'intro' ? null : MISSING_FILE_DEFAULTS[f];
}

export interface Timers {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface ExternalChange {
  files: FileKey[];
  /** The sources with the changed files as they are on disk now (other files: the editor's text). */
  theirs: Sources;
  /** What the changed files look like on disk now (`null`: deleted). */
  meta: Partial<Record<FileKey, FileMeta | null>>;
}

export interface SaveEvents {
  status?(status: SaveStatus, info: { lastSavedAt?: number; error?: string }): void;
  /** A file changed on disk while there were unsaved edits; auto-save is paused. */
  conflict?(change: ExternalChange): void;
  /** A file changed on disk and there were no local edits: load these sources. */
  reload?(sources: Sources, files: FileKey[]): void;
}

export interface SaveControllerOptions {
  folder: StoryFolder;
  history: History;
  /** What was read when the story was opened. */
  initial: ReadResult;
  timers?: Timers;
  events?: SaveEvents;
}

/**
 * Sources as the editor should hold them: missing characters/endings files
 * get their default content; a missing intro.json stays `null`.
 */
export function withDefaults(read: ReadResult): Sources {
  return {
    ink: read.sources.ink,
    characters: read.meta.characters ? read.sources.characters : MISSING_FILE_DEFAULTS.characters,
    endings: read.meta.endings ? read.sources.endings : MISSING_FILE_DEFAULTS.endings,
    intro: read.meta.intro ? read.sources.intro : null,
  };
}

/**
 * Whether the editor's text for a file differs from disk in a way saving
 * would write. An intro of `null` in the editor (e.g. after undoing its
 * creation) is never written: the editor never deletes intro.json.
 */
function differs(current: Sources, disk: Sources, f: FileKey): boolean {
  if (f === 'intro' && current.intro === null) return false;
  return current[f] !== disk[f];
}

export class SaveController {
  private readonly folder: StoryFolder;
  private readonly history: History;
  private readonly timers: Timers;
  private readonly events: SaveEvents;
  /** What we believe is on disk (missing files: their defaults, with meta null). */
  private disk: Sources;
  private meta: Record<FileKey, FileMeta | null>;
  private current: Sources;
  /** The sources as opened, to summarise the story's first version against. */
  private readonly opened: Sources;
  private timer: unknown;
  private saving: Promise<void> | undefined;
  private again = false;
  private attempt = 0;
  private paused = false;
  private _status: SaveStatus;
  lastSavedAt?: number;

  constructor(opts: SaveControllerOptions) {
    this.folder = opts.folder;
    this.history = opts.history;
    this.timers = opts.timers ?? realTimers;
    this.events = opts.events ?? {};
    this.disk = withDefaults(opts.initial);
    this.meta = { ...opts.initial.meta };
    this.current = this.disk;
    this.opened = this.disk;
    this._status = this.folder.canWrite ? 'saved' : 'browser';
  }

  get status(): SaveStatus {
    return this._status;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Whether the editor holds changes that aren't on disk (or, in fallback, in versions). */
  get dirty(): boolean {
    return FILE_KEYS.some((f) => differs(this.current, this.disk, f));
  }

  /** The editor's sources changed. Schedules an auto-save if they differ from disk. */
  update(sources: Sources): void {
    this.current = sources;
    if (this.paused) return;
    if (!this.dirty) {
      this.cancelTimer();
      if (!this.saving && this._status === 'unsaved') this.setStatus(this.idleStatus());
      return;
    }
    if (this._status !== 'retrying') this.setStatus('unsaved');
    this.schedule(AUTOSAVE_DELAY);
  }

  /** Saves now (Cmd/Ctrl+S, tab hidden, page hide). Also creates missing files. */
  saveNow(force = false): Promise<void> {
    this.cancelTimer();
    return this.save(force);
  }

  /** Waits for a running save to finish. */
  async idle(): Promise<void> {
    while (this.saving) await this.saving;
  }

  /**
   * Looks for changes made outside the editor (on window focus). Without local
   * edits the new content is reloaded; with local edits auto-save pauses.
   */
  async checkExternal(): Promise<ExternalChange | undefined> {
    if (!this.folder.canWrite || this.paused) return undefined;
    await this.idle();
    const change = await this.detect(FILE_KEYS);
    if (!change) return undefined;
    if (this.dirty) this.pause(change);
    else {
      this.acceptTheirs(change);
      this.events.reload?.(this.current, change.files);
    }
    return change;
  }

  /** "Load theirs": current work goes to versions, then the disk content is loaded. */
  async loadTheirs(change: ExternalChange): Promise<void> {
    await this.record(this.current, 'before-reload');
    this.acceptTheirs(change);
    this.paused = false;
    this.events.reload?.(this.current, change.files);
    this.update(this.current);
    if (!this.dirty) this.setStatus(this.idleStatus());
  }

  /** "Keep mine": overwrite the changed files on disk with the editor's version. */
  async keepMine(change: ExternalChange): Promise<void> {
    for (const f of change.files) {
      this.meta[f] = change.meta[f] ?? null;
      this.disk = { ...this.disk, [f]: change.theirs[f] };
    }
    this.paused = false;
    await this.save(true, true);
  }

  /** Records a named version of the current sources. */
  saveVersion(name: string) {
    return this.record(this.current, 'manual', name);
  }

  /** Records a snapshot for a reason other than auto-save (e.g. before restoring). */
  snapshot(reason: SnapshotReason) {
    return this.record(this.current, reason);
  }

  dispose(): void {
    this.cancelTimer();
  }

  // ── internals ──────────────────────────────────────────────

  private record(sources: Sources, reason: SnapshotReason, name?: string) {
    return this.history.record(this.folder.key, sources, reason, name, this.opened);
  }

  private idleStatus(): SaveStatus {
    return this.folder.canWrite ? 'saved' : 'browser';
  }

  private setStatus(status: SaveStatus, error?: string) {
    this._status = status;
    this.events.status?.(status, { lastSavedAt: this.lastSavedAt, error });
  }

  private schedule(ms: number) {
    this.cancelTimer();
    this.timer = this.timers.setTimeout(() => {
      this.timer = undefined;
      void this.save(false);
    }, ms);
  }

  private cancelTimer() {
    if (this.timer !== undefined) this.timers.clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * Files whose editor text differs from disk, plus (optionally) files
   * missing on disk. A missing intro.json is only written once it has text.
   */
  private changedFiles(includeMissing: boolean): FileKey[] {
    return FILE_KEYS.filter(
      (f) =>
        differs(this.current, this.disk, f) ||
        (includeMissing && this.meta[f] === null && this.current[f] !== null),
    );
  }

  private save(force: boolean, overwrite = false): Promise<void> {
    if (this.saving) {
      this.again = true;
      return this.saving;
    }
    const run = async () => {
      try {
        do {
          this.again = false;
          await this.saveOnce(force, overwrite);
          force = false;
        } while (this.again && !this.paused);
      } finally {
        this.saving = undefined;
      }
    };
    this.saving = run();
    return this.saving;
  }

  private async saveOnce(force: boolean, overwrite: boolean): Promise<void> {
    if (this.paused) return;
    const sources = this.current;
    const changed = this.changedFiles(force || this.dirty);
    if (changed.length === 0 && !force) return;
    await this.record(sources, 'autosave');

    if (!this.folder.canWrite) {
      this.disk = sources;
      this.lastSavedAt = this.timers.now();
      this.setStatus('browser');
      return;
    }
    if (changed.length === 0) return;

    this.setStatus('saving');
    try {
      if (!overwrite) {
        const change = await this.detect(changed);
        if (change) {
          this.pause(change);
          return;
        }
      }
      for (const f of changed) {
        const text = sources[f];
        if (text === null) continue; // never deletes a file
        const lastModified = await this.folder.write(f, text);
        this.meta[f] = { lastModified, hash: hashText(text) };
        this.disk = { ...this.disk, [f]: text };
      }
      this.attempt = 0;
      this.lastSavedAt = this.timers.now();
      if (this.dirty) {
        this.setStatus('unsaved');
        this.schedule(AUTOSAVE_DELAY);
      } else this.setStatus('saved');
    } catch (e) {
      const delay = RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)]!;
      this.attempt++;
      this.setStatus('retrying', e instanceof Error ? e.message : String(e));
      this.schedule(delay);
    }
  }

  /** Compares files on disk with what we last read or wrote. */
  private async detect(files: readonly FileKey[]): Promise<ExternalChange | undefined> {
    const changedFiles: FileKey[] = [];
    const theirs: Sources = { ...this.current };
    const meta: ExternalChange['meta'] = {};
    for (const f of files) {
      const known = this.meta[f];
      const stat = await this.folder.stat(f);
      if (stat === null && known === null) continue;
      if (stat !== null && known !== null && stat === known.lastModified) continue;
      const state = await this.folder.readFile(f);
      const hash = state ? hashText(state.text) : null;
      if (state && known && hash === known.hash) {
        known.lastModified = state.lastModified; // touched, not changed
        continue;
      }
      if (!state && !known) continue;
      changedFiles.push(f);
      // Sources is indexed by a union key here, so TS wants a value valid for every file.
      (theirs as Record<FileKey, string | null>)[f] = state ? state.text : missingText(f);
      meta[f] = state ? { lastModified: state.lastModified, hash: hash! } : null;
    }
    if (changedFiles.length === 0) return undefined;
    return { files: changedFiles, theirs, meta };
  }

  private pause(change: ExternalChange) {
    this.cancelTimer();
    this.paused = true;
    this.setStatus('paused');
    this.events.conflict?.(change);
  }

  /** Takes the disk content of the changed files as the new baseline and editor text. */
  private acceptTheirs(change: ExternalChange) {
    for (const f of change.files) {
      this.meta[f] = change.meta[f] ?? null;
      this.disk = { ...this.disk, [f]: change.theirs[f] };
      this.current = { ...this.current, [f]: change.theirs[f] };
    }
  }
}

/**
 * Session restore: the newest snapshot, if it differs from the files on disk
 * and is newer than all of them (e.g. the tab crashed before a write).
 */
export async function findUnsavedWork(
  history: History,
  storyKey: string,
  read: ReadResult,
): Promise<Snapshot | undefined> {
  const latest = await history.latest(storyKey);
  if (!latest) return undefined;
  if (hashSources(latest.sources) === hashSources(withDefaults(read))) return undefined;
  const newestFile = Math.max(0, ...FILE_KEYS.map((f) => read.meta[f]?.lastModified ?? 0));
  return latest.timestamp > newestFile ? latest : undefined;
}
