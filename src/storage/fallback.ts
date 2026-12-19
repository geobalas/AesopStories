/**
 * Fallback storage helpers (no File System Access API). For now: turning a set
 * of picked files into the three sources.
 */
import { CHARACTERS_FILE, ENDINGS_FILE, STORY_FILE } from '../format/contract';
import type { Sources } from '../edits/patch';

export interface PickedFile {
  name: string;
  text: string;
}

export type PickResult =
  | { ok: true; sources: Sources; storyFile: string; missing: string[] }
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
  return {
    ok: true,
    storyFile: base(story!.name),
    missing,
    sources: {
      ink: story!.text,
      characters: byName.get(CHARACTERS_FILE)?.text ?? '',
      endings: byName.get(ENDINGS_FILE)?.text ?? '',
    },
  };
}
