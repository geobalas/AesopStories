import { afterEach, describe, expect, it } from 'vitest';
import { UNDO_LIMIT, useStore } from '../../src/state/store';

const st = () => useStore.getState();
const story = {
  key: 'k',
  name: 'n',
  kind: 'memory' as const,
  files: { ink: 'story.ink', characters: 'c', endings: 'e', intro: 'i' },
  canWrite: true,
};

afterEach(() => st().closeStory());

describe('store', () => {
  it('ignores edits without a story, and caps the undo stack', () => {
    expect(st().dispatch({ type: 'moveCards', moves: [] })).toBe(false);
    st().undo();
    st().redo();
    st().loadStory({ ink: '=== a ===\n', characters: '', endings: '', intro: null }, story);
    for (let i = 0; i <= UNDO_LIMIT + 5; i++) {
      expect(st().dispatch({ type: 'moveCards', moves: [{ knot: 'a', x: i, y: 0 }] })).toBe(true);
    }
    expect(st().undoStack).toHaveLength(UNDO_LIMIT);
    expect(st().undoStack.at(-1)!.label).toBe('Move scene');
  });

  it('replaceSources is undoable; view settings, tabs and toasts', () => {
    st().loadStory({ ink: 'a', characters: '', endings: '', intro: null }, story);
    st().replaceSources({ ink: 'b', characters: '', endings: '', intro: null }, 'Restore version');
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
      {
        ink: '=== a ===\n{f:\n  Yes\n- else:\n  No\n}\n',
        characters: '',
        endings: '',
        intro: null,
      },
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

describe('editing in the store', () => {
  const INK = '=== a ===\nOne # from:s\nTwo # from:s\nThree # from:s\n';
  const ids = () => {
    const body = st().derived!.analysis.story.knots[0]!.body;
    return body.map((i) => i.cstId);
  };

  it('merges edits with the same key into one undo step', () => {
    st().loadStory({ ink: INK, characters: '', endings: '', intro: null }, story);
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'T' }, { merge: 'f1' });
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'Tw' }, { merge: 'f1' });
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'Twice' }, { merge: 'f1' });
    expect(st().undoStack).toHaveLength(1);
    expect(st().undoStack[0]!.label).toBe('Edit message');
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'Twice!' }, { merge: 'f2' });
    st().dispatch({ type: 'addTag', cstId: ids()[1]!, body: 'delay:5m' });
    st().dispatch({ type: 'addTag', cstId: ids()[1]!, body: 'typing:2s' }, { merge: 'f2' });
    expect(st().undoStack).toHaveLength(4);
    st().undo();
    st().undo();
    st().undo();
    expect(st().sources!.ink).toBe(INK.replace('Two', 'Twice'));
    st().undo();
    expect(st().sources!.ink).toBe(INK);
    // After an undo, the same key starts a new step.
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'x' }, { merge: 'f1' });
    expect(st().undoStack).toHaveLength(1);
  });

  it('keeps the selection on the same item when ids change, and follows the op', () => {
    st().loadStory({ ink: INK, characters: '', endings: '', intro: null }, story);
    const three = ids()[2]!;
    st().select({ knot: 'a', cstId: three });
    st().dispatch({
      type: 'addItem',
      at: { cstId: ids()[0]!, where: 'before' },
      item: { kind: 'message', text: 'Zero', from: 's' },
    });
    // The op selects the new message.
    expect(st().selection).toEqual({ knot: 'a', cstId: ids()[0] });
    st().select({ knot: 'a', cstId: ids()[3]! });
    st().dispatch({ type: 'setMessageText', cstId: ids()[0]!, text: 'Zero, longer now' });
    expect(st().selection).toEqual({ knot: 'a', cstId: ids()[3] });
    const text = (id: number) => {
      const n = st().derived!.nodes.get(id)!;
      return st().sources!.ink.slice(n.span.start, n.span.end);
    };
    expect(text(st().selection!.cstId!)).toBe('Three # from:s\n');
    st().undo();
    expect(text(st().selection!.cstId!)).toBe('Three # from:s\n');
    // Deleting the selected item selects the one before it.
    st().dispatch({ type: 'deleteItem', cstId: st().selection!.cstId! });
    expect(text(st().selection!.cstId!)).toBe('Two # from:s\n');
  });

  it('keeps the edited item when inline editing, and ends editing on undo', () => {
    st().loadStory({ ink: INK, characters: '', endings: '', intro: null }, story);
    st().select({ knot: 'a', cstId: ids()[1]! });
    st().setEditing({ mode: 'text', cstId: ids()[1]! });
    st().dispatch({ type: 'setMessageText', cstId: ids()[0]!, text: 'Uno uno' });
    expect(st().editing).toEqual({ mode: 'text', cstId: ids()[1] });
    st().undo();
    expect(st().editing).toBeNull();
    st().setEditing({ mode: 'draft', knot: 'a', anchor: { cstId: ids()[0]!, where: 'after' } });
    st().select({ knot: 'a', cstId: ids()[2]! });
    expect(st().editing).toBeNull();
  });

  it('selecting changes the selection key; edits do not', () => {
    st().loadStory({ ink: INK, characters: '', endings: '', intro: null }, story);
    st().select({ knot: 'a', cstId: ids()[1]! });
    const k = st().selectionKey;
    st().dispatch({ type: 'setMessageText', cstId: ids()[1]!, text: 'B' });
    expect(st().selectionKey).toBe(k);
    st().select({ knot: 'a' });
    expect(st().selectionKey).toBe(k + 1);
  });
});
