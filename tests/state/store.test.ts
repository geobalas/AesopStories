import { afterEach, describe, expect, it } from 'vitest';
import { UNDO_LIMIT, useStore } from '../../src/state/store';

const st = () => useStore.getState();
const story = {
  key: 'k',
  name: 'n',
  kind: 'memory' as const,
  files: { ink: 'story.ink', characters: 'c', endings: 'e' },
  canWrite: true,
};

afterEach(() => st().closeStory());

describe('store', () => {
  it('ignores edits without a story, and caps the undo stack', () => {
    expect(st().dispatch({ type: 'moveCards', moves: [] })).toBe(false);
    st().undo();
    st().redo();
    st().loadStory({ ink: '=== a ===\n', characters: '', endings: '' }, story);
    for (let i = 0; i <= UNDO_LIMIT + 5; i++) {
      expect(st().dispatch({ type: 'moveCards', moves: [{ knot: 'a', x: i, y: 0 }] })).toBe(true);
    }
    expect(st().undoStack).toHaveLength(UNDO_LIMIT);
    expect(st().undoStack.at(-1)!.label).toBe('Move scene');
  });

  it('replaceSources is undoable; view settings, tabs and toasts', () => {
    st().loadStory({ ink: 'a', characters: '', endings: '' }, story);
    st().replaceSources({ ink: 'b', characters: '', endings: '' }, 'Restore version');
    expect(st().derived!.parse.cst).toBeDefined();
    st().undo();
    expect(st().sources!.ink).toBe('a');
    expect(st().redoStack.at(-1)!.label).toBe('Restore version');
    st().setViewSetting('backEdges', 'arrows');
    expect(st().viewSettings.backEdges).toBe('arrows');
    st().setViewSetting('backEdges', 'chips');
    st().setCondTab('a#0', 1);
    expect(st().condTabs['a#0']).toBe(1);
    st().showToast('hi');
    const id = st().toast!.id;
    st().showToast('again');
    expect(st().toast!.id).toBe(id + 1);
  });
});

describe('selection', () => {
  it('opens the condition tabs an item is in and asks the canvas to centre it', () => {
    st().loadStory(
      { ink: '=== a ===\n{f:\n  Yes\n- else:\n  No\n}\n', characters: '', endings: '' },
      story,
    );
    const cond = st().derived!.analysis.story.knots[0]!.body[0]!;
    if (cond.t !== 'cond') throw new Error('expected a condition');
    const no = cond.branches[1]!.body[0]!;
    st().select({ knot: 'a', cstId: no.cstId }, true);
    expect(st().condTabs['a#0']).toBe(1);
    expect(st().selection).toEqual({ knot: 'a', cstId: no.cstId });
    const n = st().focus!.n;
    st().select({ knot: 'a' });
    expect(st().focus!.n).toBe(n);
    st().select(null);
    expect(st().selection).toBeNull();
    st().setPanels({ problemsOpen: false });
    expect(st().panels.problemsOpen).toBe(false);
    st().setPanels({ problemsOpen: true });
  });
});
