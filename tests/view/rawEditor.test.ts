import { describe, expect, it } from 'vitest';
import { editorLine, previewSceneEdit } from '../../src/view/rawEditor';

const ink = '-> a\n=== a ===\nHi. # from:sam\n-> b\n\n=== b ===\n-> END\n';
const sources = { ink, characters: '', endings: '', intro: null };

describe('previewSceneEdit', () => {
  it('replaces only the scene and reports where it starts', () => {
    const p = previewSceneEdit(sources, 'b', '=== b ===\nBye. # from:sam\n-> END\n');
    expect(p.ink).toBe(
      '-> a\n=== a ===\nHi. # from:sam\n-> b\n\n=== b ===\nBye. # from:sam\n-> END\n',
    );
    expect(p.firstLine).toBe(6);
    expect(p.lineCount).toBe(3);
    expect(p.diagnostics).toEqual([]);
    expect(p.renamedTo).toBeUndefined();
    expect(editorLine(p, 7)).toBe(2);
    expect(editorLine(p, 2)).toBeUndefined();
  });

  it('lists lines kept as raw Ink, by editor line', () => {
    const p = previewSceneEdit(sources, 'a', '=== a ===\nHi. # from:sam\n{oops\n-> b\n');
    expect(p.diagnostics.map((d) => d.line)).toContain(3);
  });

  it('warns when the header names another scene, or is gone', () => {
    expect(previewSceneEdit(sources, 'a', '=== start ===\n-> b\n').renamedTo).toBe('start');
    expect(previewSceneEdit(sources, 'a', 'Hi.\n-> b\n').noHeader).toBe(true);
  });

  it('unchanged text: the story is unchanged', () => {
    const p = previewSceneEdit(sources, 'a', '=== a ===\nHi. # from:sam\n-> b\n');
    expect(p.ink).toBe(ink);
    expect(p.firstLine).toBe(2);
  });
});
