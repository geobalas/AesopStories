/**
 * Storage adapters (CLAUDE.md §7.1). A story is a folder with four files; an
 * adapter opens it as a StoryFolder. Implementations: fsAccess (File System
 * Access API), fallback (picked files; saving goes to browser versions only)
 * and memory (tests and e2e, `?storage=memory`).
 */
import type { FileKey, Sources } from '../edits/patch';

export type AdapterKind = 'fs' | 'fallback' | 'memory';

export const FILE_KEYS: readonly FileKey[] = ['ink', 'characters', 'endings', 'intro'];

/** What we know about a file on disk: when it last changed and a hash of its content. */
export interface FileMeta {
  lastModified: number;
  hash: string;
}

export interface FileState {
  text: string;
  lastModified: number;
}

export interface ReadResult {
  sources: Sources;
  /** `null` when the file doesn't exist in the folder. */
  meta: Record<FileKey, FileMeta | null>;
}

export interface StoryFolder {
  readonly kind: AdapterKind;
  /** Stable id of the story, used for versions and recent stories. */
  readonly key: string;
  /** Shown to the writer (the folder name). */
  readonly name: string;
  /** File name of each source in the folder. */
  readonly files: Record<FileKey, string>;
  /** False when the app can't write to the folder (fallback): work is saved in the browser. */
  readonly canWrite: boolean;
  /** Reads one file; `null` when it doesn't exist. */
  readFile(file: FileKey): Promise<FileState | null>;
  /** When the file last changed, without reading it; `null` when it doesn't exist. */
  stat(file: FileKey): Promise<number | null>;
  /** Writes one file atomically and returns its new modification time. */
  write(file: FileKey, text: string): Promise<number>;
}

/** Thrown by `write` when the app has no permission to write to the folder. */
export class PermissionError extends Error {
  constructor(message = 'No permission to write to the folder') {
    super(message);
    this.name = 'PermissionError';
  }
}
