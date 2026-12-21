import { describe, expect, it } from 'vitest';
import { PlaySession } from '../../src/play/session';

const INK = '-> a\n=== a ===\nHi # from:s\n* [Go]\n    Bye # from:s\n    -> END\n';

describe('PlaySession', () => {
  it('starts, chooses and starts again', () => {
    const s = new PlaySession();
    const a = s.handle({ play: 'start', id: 1, ink: INK, options: {} });
    expect(a.step?.lines.map((l) => l.text)).toEqual(['Hi\n']);
    const b = s.handle({ play: 'choose', id: 2, index: 0 });
    expect(b.step?.lines.map((l) => l.text)).toEqual(['Bye\n']);
    expect(b.step?.ended).toBe(true);
    const c = s.handle({ play: 'start', id: 3, ink: INK, options: { knot: 'a' } });
    expect(c.step?.choices).toHaveLength(1);
  });

  it('reports compile errors and plays nothing', () => {
    const s = new PlaySession();
    const r = s.handle({ play: 'start', id: 1, ink: '-> nowhere\n', options: {} });
    expect(r.step).toBeUndefined();
    expect(r.compileErrors!.length).toBeGreaterThan(0);
    expect(s.handle({ play: 'choose', id: 2, index: 0 }).compileErrors!.length).toBeGreaterThan(0);
  });
});
