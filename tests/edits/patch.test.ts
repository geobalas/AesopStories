import { describe, expect, it } from 'vitest';
import {
  PatchConflictError,
  applyPatches,
  findPatchConflict,
  type Sources,
} from '../../src/edits/patch';

const sources: Sources = { ink: 'Hello world\n', characters: '[]', endings: '{}', intro: null };

describe('applyPatches', () => {
  it('applies replacements, insertions and deletions from the end backwards', () => {
    const out = applyPatches(sources, [
      { file: 'ink', start: 0, end: 5, text: 'Goodbye' },
      { file: 'ink', start: 11, end: 11, text: '!' },
      { file: 'ink', start: 5, end: 6, text: '' },
    ]);
    expect(out.ink).toBe('Goodbyeworld!\n');
    expect(out.characters).toBe('[]');
  });

  it('patches several files independently and leaves the input untouched', () => {
    const out = applyPatches(sources, [
      { file: 'characters', start: 1, end: 1, text: '1' },
      { file: 'endings', start: 0, end: 2, text: '{"a":1}' },
    ]);
    expect(out).toEqual({ ink: sources.ink, characters: '[1]', endings: '{"a":1}', intro: null });
    expect(sources.characters).toBe('[]');
  });

  it('an insertion at the start of a replaced range lands in front of the replacement', () => {
    const out = applyPatches(sources, [
      { file: 'ink', start: 0, end: 5, text: 'Hi' },
      { file: 'ink', start: 0, end: 0, text: '> ' },
      { file: 'ink', start: 5, end: 5, text: ',' },
    ]);
    expect(out.ink).toBe('> Hi, world\n');
  });

  it('returns the same text for an empty patch list', () => {
    expect(applyPatches(sources, [])).toEqual(sources);
  });

  it('rejects overlapping patches, duplicate insertions and out-of-range patches', () => {
    const conflicts = [
      [
        { file: 'ink', start: 0, end: 5, text: 'a' },
        { file: 'ink', start: 4, end: 6, text: 'b' },
      ],
      [
        { file: 'ink', start: 2, end: 2, text: 'a' },
        { file: 'ink', start: 2, end: 2, text: 'b' },
      ],
      [
        { file: 'ink', start: 0, end: 8, text: '' },
        { file: 'ink', start: 3, end: 3, text: 'x' },
      ],
      [{ file: 'ink', start: 5, end: 4, text: '' }],
      [{ file: 'ink', start: -1, end: 0, text: '' }],
      [{ file: 'characters', start: 0, end: 3, text: '' }],
      [{ file: 'ink', start: 0.5, end: 1, text: '' }],
    ] as const;
    for (const set of conflicts) {
      expect(findPatchConflict(sources, set)).toBeDefined();
      expect(() => applyPatches(sources, set)).toThrow(PatchConflictError);
    }
    expect(
      findPatchConflict(sources, [
        { file: 'ink', start: 0, end: 5, text: '' },
        { file: 'characters', start: 0, end: 2, text: '' },
        { file: 'ink', start: 5, end: 6, text: '' },
      ]),
    ).toBeUndefined();
  });
});
