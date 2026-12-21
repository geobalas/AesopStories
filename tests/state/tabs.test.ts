import { afterEach, describe, expect, it } from 'vitest';
import { tabsAfter } from '../../src/state/tabs';
import { useStore } from '../../src/state/store';

const st = () => useStore.getState();
const story = {
  key: 'k',
  name: 'n',
  kind: 'memory' as const,
  files: { ink: 'story.ink', characters: 'c', endings: 'e', intro: 'i' },
  canWrite: true,
};
afterEach(() => st().closeStory());

describe('remembered condition tabs follow their scene', () => {
  const tabs = { 'a#0': 1, 'a#2': 0, 'ab#0': 1, 'b#0': 1 };

  it('moves, drops and copies entries, and leaves other scenes alone', () => {
    expect(tabsAfter(tabs, { type: 'renameScene', from: 'a', to: 'z' })).toEqual({
      'z#0': 1,
      'z#2': 0,
      'ab#0': 1,
      'b#0': 1,
    });
    expect(tabsAfter(tabs, { type: 'deleteScene', name: 'a' })).toEqual({ 'ab#0': 1, 'b#0': 1 });
    expect(tabsAfter(tabs, { type: 'duplicateScene', name: 'b', newName: 'c' })).toEqual({
      ...tabs,
      'c#0': 1,
    });
    expect(tabsAfter(tabs, { type: 'renameScene', from: 'q', to: 'r' })).toBeUndefined();
    expect(tabsAfter(tabs, { type: 'deleteItem', cstId: 1 })).toBeUndefined();
  });

  it('renaming a scene keeps the tab selected in each of its condition blocks', () => {
    const ink =
      '-> a\n=== a ===\n{x:\n    A # from:s\n- else:\n    B # from:s\n}\n{y:\n    C # from:s\n- else:\n    D # from:s\n}\n-> END\n';
    st().loadStory({ ink, characters: '', endings: '', intro: null }, story);
    st().setCondTab('a#0', 1);
    st().setCondTab('a#1', 1);
    expect(st().dispatch({ type: 'renameScene', from: 'a', to: 'hall' })).toBe(true);
    expect(st().condTabs['hall#0']).toBe(1);
    expect(st().condTabs['hall#1']).toBe(1);
    expect(st().condTabs['a#0']).toBeUndefined();
    const keys = st().derived!.view.cards[0]!.items.flatMap((i) =>
      'tabKey' in i ? [i.tabKey] : [],
    );
    expect(keys).toEqual(['hall#0', 'hall#1']);
  });
});

describe('remembered tabs follow their block when blocks are added or removed above', () => {
  const ink =
    '-> a\n=== a ===\nHi. # from:s\n{y:\n    C # from:s\n- else:\n    D # from:s\n}\n-> END\n';
  const blockId = (line: string) => {
    const d = st().derived!;
    const at = d.validation.src.indexOf(line);
    return [...d.nodes.values()].find((n) => n.kind === 'CondBlock' && n.span.start === at)!.id;
  };
  const itemId = (line: string) => {
    const d = st().derived!;
    const at = d.validation.src.indexOf(line);
    return [...d.nodes.values()].find((n) => n.kind === 'ContentLine' && n.span.start === at)!.id;
  };

  it('wrapping an item above in a new condition, then removing it again', () => {
    st().loadStory({ ink, characters: '', endings: '', intro: null }, story);
    st().setCondTab('a#0', 1); // the y block shows "otherwise"
    const hi = itemId('Hi.');
    expect(st().dispatch({ type: 'wrapInCondition', from: hi, to: hi, condition: 'x' })).toBe(true);
    // The new block is a#0 now; the y block moved to a#1 and still shows "otherwise".
    expect(st().condTabs['a#1']).toBe(1);
    expect(st().condTabs['a#0']).toBeUndefined();
    expect(st().dispatch({ type: 'unwrapCondition', block: blockId('{x:'), keep: 0 })).toBe(true);
    expect(st().condTabs['a#0']).toBe(1);
    expect(st().condTabs['a#1']).toBeUndefined();
  });

  it('adding a condition block above with the insert menu', () => {
    st().loadStory({ ink, characters: '', endings: '', intro: null }, story);
    st().setCondTab('a#0', 1);
    expect(
      st().dispatch({
        type: 'addItem',
        at: { cstId: itemId('Hi.'), where: 'after' },
        item: { kind: 'condition', condition: 'z', text: 'New', from: 's' },
      }),
    ).toBe(true);
    expect(st().condTabs['a#1']).toBe(1);
    expect(st().condTabs['a#0']).toBeUndefined();
  });

  it('a scene created between other changes keeps the tabs of blocks in between', () => {
    const two =
      '-> a\n=== a ===\n* [Go]\n    {y:\n        C # from:s\n    - else:\n        D # from:s\n    }\n=== b ===\n-> END\n';
    st().loadStory({ ink: two, characters: '', endings: '', intro: null }, story);
    st().setCondTab('a#0', 1);
    const d = st().derived!;
    const go = [...d.nodes.values()].find((n) => n.kind === 'Choice')!.id;
    expect(st().dispatch({ type: 'createScene', name: 'c', after: 'b', wire: go })).toBe(true);
    expect(st().condTabs['a#0']).toBe(1);
  });
});
