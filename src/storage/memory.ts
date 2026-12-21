/**
 * In-memory storage for tests and e2e (`?storage=memory`). A MemoryDisk holds
 * folders of files; tests can change files "outside the editor" and make
 * writes fail.
 */
import type { FileKey } from '../edits/patch';
import { CHARACTERS_FILE, ENDINGS_FILE, INTRO_FILE, STORY_FILE } from '../format/contract';
import { PermissionError, type FileState, type StoryFolder } from './adapter';

export class MemoryDisk {
  readonly folders = new Map<string, Map<string, FileState>>();
  /** Number of upcoming writes that fail (Infinity = all). */
  failWrites = 0;
  writes: Array<{ folder: string; file: string; text: string }> = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  /**
   * Creates or replaces a folder. Files with `undefined` text are left out.
   * `lastModified` sets their time (e.g. old files); by default it's now.
   */
  setFolder(name: string, files: Record<string, string | undefined>, lastModified?: number): void {
    const map = new Map<string, FileState>();
    for (const [f, text] of Object.entries(files)) {
      if (text !== undefined) map.set(f, { text, lastModified: lastModified ?? this.tick() });
    }
    this.folders.set(name, map);
  }

  /** Changes a file as another program would. */
  writeExternal(folder: string, file: string, text: string): void {
    this.ensure(folder).set(file, { text, lastModified: this.tick() });
  }

  deleteExternal(folder: string, file: string): void {
    this.ensure(folder).delete(file);
  }

  read(folder: string, file: string): string | undefined {
    return this.folders.get(folder)?.get(file)?.text;
  }

  open(name: string): MemoryFolder {
    return new MemoryFolder(this, name);
  }

  private last = 0;
  /** Strictly increasing modification times, like a real file system would mostly give. */
  tick(): number {
    this.last = Math.max(this.last + 1, this.now());
    return this.last;
  }

  ensure(name: string): Map<string, FileState> {
    let f = this.folders.get(name);
    if (!f) this.folders.set(name, (f = new Map()));
    return f;
  }
}

export class MemoryFolder implements StoryFolder {
  readonly kind = 'memory' as const;
  readonly canWrite = true;
  readonly key: string;
  readonly files: Record<FileKey, string>;

  constructor(
    private readonly disk: MemoryDisk,
    readonly name: string,
  ) {
    this.key = `memory:${name}`;
    const names = [...disk.ensure(name).keys()];
    const inks = names.filter((n) => n.toLowerCase().endsWith('.ink'));
    const ink = names.includes(STORY_FILE) || inks.length !== 1 ? STORY_FILE : inks[0]!;
    this.files = { ink, characters: CHARACTERS_FILE, endings: ENDINGS_FILE, intro: INTRO_FILE };
  }

  async readFile(file: FileKey): Promise<FileState | null> {
    const s = this.disk.folders.get(this.name)?.get(this.files[file]);
    return Promise.resolve(s ? { ...s } : null);
  }

  async stat(file: FileKey): Promise<number | null> {
    return Promise.resolve(
      this.disk.folders.get(this.name)?.get(this.files[file])?.lastModified ?? null,
    );
  }

  async write(file: FileKey, text: string): Promise<number> {
    if (this.disk.failWrites > 0) {
      this.disk.failWrites--;
      return Promise.reject(new PermissionError());
    }
    const lastModified = this.disk.tick();
    this.disk.ensure(this.name).set(this.files[file], { text, lastModified });
    this.disk.writes.push({ folder: this.name, file: this.files[file], text });
    return Promise.resolve(lastModified);
  }
}
