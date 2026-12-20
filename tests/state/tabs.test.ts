import { afterEach, describe, expect, it } from 'vitest';
import { tabsAfter } from '../../src/state/tabs';
import { useStore } from '../../src/state/store';

const st = () => useStore.getState();
const story = {
  key: 'k',
  name: 'n',
  kind: 'memory' as const,
  files: { ink: 'story.ink', characters: 'c', endings: 'e' },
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
    st().loadStory({ ink, characters: '', endings: '' }, story);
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
