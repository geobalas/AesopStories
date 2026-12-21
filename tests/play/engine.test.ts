import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileInk } from '../../src/compiler/compile';
import { factValue, knotOfPath, PlayEngine, type PlayStep } from '../../src/play/engine';

const compiled = (ink: string) => {
  const { json, messages } = compileInk(ink);
  if (!json) throw new Error(messages.map((m) => m.raw).join('\n'));
  return new PlayEngine(json);
};
const anna = compiled(readFileSync('fixtures/anna/story.ink', 'utf8'));
const texts = (s: PlayStep) => s.lines.map((l) => l.text.trim());

describe('PlayEngine', () => {
  it('plays anna from the start, with tags and the scene of each line', () => {
    const s = anna.start({ knot: 'start' });
    expect(texts(s)).toEqual([
      'Hello?',
      'Is anyone there?',
      "Please. I've been messaging everyone in my contacts for an hour.",
    ]);
    expect(s.lines[0]).toEqual({ text: 'Hello?\n', tags: ['from:anna'], knot: 'start' });
    expect(s.choices).toEqual([
      { index: 0, text: "I'm here. Are you okay?" },
      { index: 1, text: 'Who is this?' },
    ]);
    expect(s.ended).toBe(false);
    expect(s.knot).toBe('start');
    expect(texts(anna.choose(1))[0]).toBe(
      "Sorry. Sorry, I'm shaking. You're the first person who's answered.",
    );
  });

  it('plays from the story start when no scene is given', () => {
    expect(texts(anna.start())[0]).toBe('Hello?');
  });

  it('starting again resets visits and facts', () => {
    const a = texts(anna.start({ knot: 'start' }));
    anna.choose(0);
    expect(texts(anna.start({ knot: 'start' }))).toEqual(a);
  });

  it('pre-set story facts pick the branch', () => {
    const front = texts(anna.start({ knot: 'j_event', facts: { barricade_spot: 'front' } }));
    expect(front).toContain("Anyway. I've got the shelves at the front.");
    expect(front).toContain('The shelves are moving. Something is pushing the shelves.');
    const back = texts(anna.start({ knot: 'j_event', facts: { barricade_spot: 'storage' } }));
    expect(back).toContain("Anyway. I've got the storage room door.");
    expect(back).not.toContain("Anyway. I've got the shelves at the front.");
  });

  it('reaches each ending of anna and then ends', () => {
    const seen = new Set<string>();
    // Breadth-first over reply paths (bounded), recording ending tags.
    let frontier: number[][] = [[]];
    for (let depth = 0; depth < 40 && frontier.length && seen.size < 3; depth++) {
      const next: number[][] = [];
      for (const path of frontier.slice(0, 60)) {
        let s = anna.start({ knot: 'start' });
        for (const i of path) s = anna.choose(i);
        for (const l of s.lines)
          for (const t of l.tags) if (t.startsWith('ending:')) seen.add(t.slice(7));
        if (s.ended) {
          expect(s.choices).toEqual([]);
          continue;
        }
        s.choices.forEach((c) => next.push([...path, c.index]));
      }
      frontier = next.sort(() => 0);
    }
    expect([...seen].sort()).toEqual(['hospital', 'roof_trapped', 'school']);
  });

  it('reports a scene that does not exist without throwing', () => {
    const s = anna.start({ knot: 'nowhere' });
    expect(s.ended).toBe(true);
    expect(s.errors.length).toBe(1);
    expect(s.lines).toEqual([]);
  });

  it('reports an unknown story fact and still plays', () => {
    const s = anna.start({ knot: 'start', facts: { no_such_fact: 1 } });
    expect(s.errors[0]).toMatch(/no_such_fact/);
    expect(texts(s)[0]).toBe('Hello?');
  });

  it('stops a loop without replies', () => {
    const loop = compiled('-> a\n=== a ===\nAgain # from:s\n-> a\n');
    const s = loop.start();
    expect(s.lines.length).toBe(2000);
    expect(s.ended).toBe(true);
    expect(s.errors[0]).toMatch(/loop/);
  });

  it('runtime problems appear as messages', () => {
    const open = compiled('-> a\n=== a ===\nHi # from:s\n');
    const s = open.start();
    expect(texts(s)).toEqual(['Hi']);
    expect(s.errors.join(' ')).toMatch(/ran out of content/i);
    anna.start({ knot: 'start' });
    const bad = anna.choose(99);
    expect(bad.ended).toBe(true);
    expect(bad.errors.length).toBe(1);
  });
});

describe('helpers', () => {
  it('knotOfPath', () => {
    expect(knotOfPath('hub.0.c-1')).toBe('hub');
    expect(knotOfPath('0.3')).toBeUndefined();
    expect(knotOfPath(undefined)).toBeUndefined();
  });

  it('factValue', () => {
    expect(factValue('true')).toBe(true);
    expect(factValue(' false ')).toBe(false);
    expect(factValue('-3')).toBe(-3);
    expect(factValue('2.5')).toBe(2.5);
    expect(factValue('"front \\"door\\""')).toBe('front "door"');
    expect(factValue('-> hub')).toBeUndefined();
  });
});
