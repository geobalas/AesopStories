import { describe, expect, it } from 'vitest';
import { canInsertAt, messageEditText, neighbourItem } from '../../src/edits';
import { defaultSender, editContextOf, findItem } from '../../src/state/editing';
import { derive } from '../../src/view/derive';

const CHARS =
  '[{"id":"sam","name":"Sam","avatarColor":"#112233","startsUnlocked":true},{"id":"lee","name":"Lee","avatarColor":"#445566","startsUnlocked":true}]';
const INK =
  '=== a ===\nHi # from:lee\n* [x]\n  In {f} # from:sam\n- Back # from:lee\n=== b ===\n=== lee_start ===\n';

describe('editing helpers', () => {
  const d = derive({ ink: INK, characters: CHARS, endings: '', intro: null });
  const ctx = editContextOf(d);
  const knotA = d.analysis.story.knots[0]!;
  const [hi, choice, gather] = knotA.body;

  it('caches one context per derived state', () => {
    expect(editContextOf(d)).toBe(ctx);
  });

  it('finds items, including the message of a gather', () => {
    expect(findItem(d.analysis.story, hi!.cstId)?.t).toBe('message');
    expect(findItem(d.analysis.story, gather!.cstId)?.t).toBe('message');
    expect(findItem(d.analysis.story, -5)).toBeUndefined();
    if (choice?.t !== 'choice') throw new Error('choice');
    expect(findItem(d.analysis.story, choice.body[0]!.cstId)?.t).toBe('message');
  });

  it('picks the sender of the nearest earlier message, else the lane', () => {
    if (choice?.t !== 'choice') throw new Error('choice');
    expect(defaultSender(d, 'a', choice.body[0]!.cstId)).toBe('sam');
    expect(defaultSender(d, 'a', hi!.cstId)).toBe('lee');
    expect(defaultSender(d, 'a')).toBe('lee');
    // An empty scene with no incoming route is Unassigned: the first character.
    expect(defaultSender(d, 'lee_start')).toBe('sam');
    expect(defaultSender(d, 'b')).toBe('sam');
    expect(defaultSender(d, 'nope')).toBeUndefined();
  });

  it('answers the UI queries', () => {
    if (choice?.t !== 'choice') throw new Error('choice');
    expect(messageEditText(ctx, hi!.cstId)).toEqual({ text: 'Hi', ink: false });
    expect(messageEditText(ctx, choice.body[0]!.cstId)).toEqual({ text: 'In {f}', ink: true });
    expect(messageEditText(ctx, choice.cstId)).toBeUndefined();
    expect(neighbourItem(ctx, choice.cstId, -1)).toEqual({ cstId: hi!.cstId, kind: 'ContentLine' });
    expect(neighbourItem(ctx, hi!.cstId, -1)).toBeUndefined();
    expect(neighbourItem(ctx, -1, 1)).toBeUndefined();
    expect(canInsertAt(ctx, { cstId: hi!.cstId, where: 'after' })).toBe(true);
    expect(canInsertAt(ctx, { cstId: gather!.cstId, where: 'before' })).toBe(false);
  });
});
