/**
 * File System Access API adapter (Chromium). Manual checklist only: this
 * can't be automated reliably (CLAUDE.md §8).
 */
import type { FileKey } from '../edits/patch';
import { CHARACTERS_FILE, ENDINGS_FILE, INTRO_FILE, STORY_FILE } from '../format/contract';
import { PermissionError, type FileState, type StoryFolder } from './adapter';

/* Minimal typings for the parts of the API we use (not in lib.dom for all TS versions). */
interface PermissionDescriptor {
  mode: 'read' | 'readwrite';
}
export interface DirHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
  queryPermission(d: PermissionDescriptor): Promise<PermissionState>;
  requestPermission(d: PermissionDescriptor): Promise<PermissionState>;
  isSameEntry(other: DirHandle): Promise<boolean>;
}
interface FileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
type DirectoryPicker = (opts: { mode: 'readwrite'; id?: string }) => Promise<DirHandle>;

export function hasFsAccess(): boolean {
  return (
    typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export async function pickDirectory(): Promise<DirHandle | undefined> {
  const picker = (globalThis as unknown as { showDirectoryPicker: DirectoryPicker })
    .showDirectoryPicker;
  try {
    return await picker({ mode: 'readwrite', id: 'story-graph' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return undefined;
    throw e;
  }
}

/** Asks for read/write permission (needs a user gesture when not yet granted). */
export async function ensurePermission(handle: DirHandle): Promise<boolean> {
  const d: PermissionDescriptor = { mode: 'readwrite' };
  if ((await handle.queryPermission(d)) === 'granted') return true;
  return (await handle.requestPermission(d)) === 'granted';
}

export async function listFileNames(handle: DirHandle): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of handle.values()) if (entry.kind === 'file') names.push(entry.name);
  return names;
}

/** story.ink, or the only .ink file in the folder (CLAUDE.md §7.1). */
export function inkFileName(names: readonly string[]): string {
  if (names.includes(STORY_FILE)) return STORY_FILE;
  const inks = names.filter((n) => n.toLowerCase().endsWith('.ink'));
  return inks.length === 1 ? inks[0]! : STORY_FILE;
}

export class FsFolder implements StoryFolder {
  readonly kind = 'fs' as const;
  readonly canWrite = true;

  private constructor(
    readonly handle: DirHandle,
    readonly key: string,
    readonly files: Record<FileKey, string>,
  ) {}

  get name(): string {
    return this.handle.name;
  }

  static async open(handle: DirHandle, key: string): Promise<FsFolder> {
    const names = await listFileNames(handle);
    return new FsFolder(handle, key, {
      ink: inkFileName(names),
      characters: CHARACTERS_FILE,
      endings: ENDINGS_FILE,
      intro: INTRO_FILE,
    });
  }

  private async file(file: FileKey): Promise<File | null> {
    try {
      const fh = await this.handle.getFileHandle(this.files[file]);
      return await fh.getFile();
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return null;
      throw e;
    }
  }

  async readFile(file: FileKey): Promise<FileState | null> {
    const f = await this.file(file);
    return f ? { text: await f.text(), lastModified: f.lastModified } : null;
  }

  async stat(file: FileKey): Promise<number | null> {
    return (await this.file(file))?.lastModified ?? null;
  }

  async write(file: FileKey, text: string): Promise<number> {
    try {
      const fh = await this.handle.getFileHandle(this.files[file], { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close(); // commits atomically
      return (await fh.getFile()).lastModified;
    } catch (e) {
      if (
        e instanceof DOMException &&
        (e.name === 'NotAllowedError' || e.name === 'SecurityError')
      ) {
        throw new PermissionError();
      }
      throw e;
    }
  }
}
