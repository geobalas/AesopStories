/**
 * Text patches: the only way the editor changes sources (CLAUDE.md §6.6).
 */

export type FileKey = 'ink' | 'characters' | 'endings';

export interface Sources {
  ink: string;
  characters: string;
  endings: string;
}

/** Replace `[start, end)` of `file` with `text`. Offsets are UTF-16 code units. */
export interface TextPatch {
  file: FileKey;
  start: number;
  end: number;
  text: string;
}

export class PatchConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PatchConflictError';
  }
}

/**
 * Returns a description of the first problem with a patch set, or undefined if
 * it can be applied: ranges must be inside the file, and patches to the same
 * file must not overlap. Two insertions at the same offset also conflict (their
 * order would be ambiguous). An insertion at the start or end of a replaced
 * range is fine.
 */
export function findPatchConflict(
  sources: Sources,
  patches: readonly TextPatch[],
): string | undefined {
  for (const p of patches) {
    const len = sources[p.file].length;
    if (
      !(Number.isInteger(p.start) && Number.isInteger(p.end)) ||
      p.start < 0 ||
      p.end < p.start ||
      p.end > len
    ) {
      return `patch [${p.start}, ${p.end}) is outside ${p.file} (length ${len})`;
    }
  }
  for (let i = 0; i < patches.length; i++) {
    for (let j = i + 1; j < patches.length; j++) {
      const a = patches[i]!;
      const b = patches[j]!;
      if (a.file !== b.file) continue;
      const overlap = a.start < b.end && b.start < a.end;
      const sameInsert = a.start === a.end && b.start === b.end && a.start === b.start;
      if (overlap || sameInsert) {
        return `patches [${a.start}, ${a.end}) and [${b.start}, ${b.end}) overlap in ${a.file}`;
      }
    }
  }
  return undefined;
}

/** Applies patches to one string, from the end backwards. Assumes no conflicts. */
function applyToText(text: string, patches: TextPatch[]): string {
  // Later starts first; for equal starts, the replacement before the insertion,
  // so an insertion at the start of a replaced range ends up in front of it.
  const sorted = [...patches].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const p of sorted) out = out.slice(0, p.start) + p.text + out.slice(p.end);
  return out;
}

/** Applies a patch set to the sources. Throws PatchConflictError if it conflicts. */
export function applyPatches(sources: Sources, patches: readonly TextPatch[]): Sources {
  const conflict = findPatchConflict(sources, patches);
  if (conflict) throw new PatchConflictError(conflict);
  const result: Sources = { ...sources };
  for (const file of ['ink', 'characters', 'endings'] as const) {
    const mine = patches.filter((p) => p.file === file);
    if (mine.length > 0) result[file] = applyToText(sources[file], mine);
  }
  return result;
}
