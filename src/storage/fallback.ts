/**
 * Fallback storage (no File System Access API, CLAUDE.md §7.1): stories come
 * from picked or dropped files, auto-save goes to browser versions only, and
 * Download hands over the three files.
 */
import { CHARACTERS_FILE, ENDINGS_FILE, STORY_FILE } from '../format/contract';
import type { FileKey, Sources } from '../edits/patch';
import type { FileState, StoryFolder } from './adapter';

export interface PickedFile {
  name: string;
  text: string;
  lastModified?: number;
}

export type PickResult =
  | {
      ok: true;
      sources: Sources;
      storyFile: string;
      missing: string[];
      lastModified: Partial<Record<FileKey, number>>;
    }
  | { ok: false; error: string };

/**
 * Picks story.ink (or the only .ink file), characters.json and endings.json
 * from a list of files. Missing JSON files become empty sources.
 */
export function pickSources(files: readonly PickedFile[]): PickResult {
  const base = (n: string) => n.split(/[\\/]/).pop() ?? n;
  const byName = new Map(files.map((f) => [base(f.name), f]));
  let story = byName.get(STORY_FILE);
  if (!story) {
    const inks = files.filter((f) => base(f.name).toLowerCase().endsWith('.ink'));
    if (inks.length === 1) story = inks[0];
    else if (inks.length === 0)
      return {
        ok: false,
        error: `Choose ${STORY_FILE} (and optionally ${CHARACTERS_FILE} and ${ENDINGS_FILE}).`,
      };
    else return { ok: false, error: `Several .ink files were chosen. Choose only ${STORY_FILE}.` };
  }
  const missing = [CHARACTERS_FILE, ENDINGS_FILE].filter((n) => !byName.has(n));
  const lastModified: Partial<Record<FileKey, number>> = {};
  if (story!.lastModified !== undefined) lastModified.ink = story!.lastModified;
  const c = byName.get(CHARACTERS_FILE)?.lastModified;
  const e = byName.get(ENDINGS_FILE)?.lastModified;
  if (c !== undefined) lastModified.characters = c;
  if (e !== undefined) lastModified.endings = e;
  return {
    ok: true,
    storyFile: base(story!.name),
    missing,
    lastModified,
    sources: {
      ink: story!.text,
      characters: byName.get(CHARACTERS_FILE)?.text ?? '',
      endings: byName.get(ENDINGS_FILE)?.text ?? '',
    },
  };
}

/**
 * A story held in the browser: read-only "folder" over picked files (or a
 * version). `canWrite` is false, so the save controller stores versions only.
 */
export class BrowserFolder implements StoryFolder {
  readonly kind = 'fallback' as const;
  readonly canWrite = false;
  readonly files: Record<FileKey, string>;

  constructor(
    readonly key: string,
    readonly name: string,
    private readonly sources: Partial<Sources>,
    private readonly modified: Partial<Record<FileKey, number>> = {},
    storyFile = STORY_FILE,
  ) {
    this.files = { ink: storyFile, characters: CHARACTERS_FILE, endings: ENDINGS_FILE };
  }

  readFile(file: FileKey): Promise<FileState | null> {
    const text = this.sources[file];
    return Promise.resolve(
      text === undefined ? null : { text, lastModified: this.modified[file] ?? 0 },
    );
  }

  stat(file: FileKey): Promise<number | null> {
    return Promise.resolve(this.sources[file] === undefined ? null : (this.modified[file] ?? 0));
  }

  write(): Promise<number> {
    return Promise.reject(new Error('This browser saves stories in its own storage.'));
  }
}

/** Starts one download per file (no zip without an extra dependency). */
export function downloadSources(sources: Sources, files: Record<FileKey, string>): void {
  for (const f of ['ink', 'characters', 'endings'] as const) {
    const blob = new Blob([sources[f]], {
      type: f === 'ink' ? 'text/plain;charset=utf-8' : 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = files[f];
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
