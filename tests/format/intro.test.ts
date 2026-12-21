import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameIntroSchema, nextScreenId, parseIntro } from '../../src/format';

const ANNA = readFileSync('fixtures/anna/intro.json', 'utf8');
const TWO = readFileSync('fixtures/two-characters/intro.json', 'utf8');

const game = (data: unknown) => GameIntroSchema.safeParse(data).success;

describe('intro.json: the game schema (mirrors the game)', () => {
  it('accepts the fixtures', () => {
    expect(game(JSON.parse(ANNA))).toBe(true);
    expect(game(JSON.parse(TWO))).toBe(true);
  });

  it('rejects each rule violation', () => {
    expect(game({ screens: [] })).toBe(false);
    expect(game({ screens: [{ id: 's1', text: '' }] })).toBe(false);
    expect(game({ screens: [{ id: 's1', text: '   ' }] })).toBe(false);
    expect(game({ screens: [{ id: '', text: 'a' }] })).toBe(false);
    expect(
      game({
        screens: [
          { id: 's1', text: 'a' },
          { id: 's1', text: 'b' },
        ],
      }),
    ).toBe(false);
  });

  it('rejects wrong types', () => {
    expect(game({})).toBe(false);
    expect(game({ screens: {} })).toBe(false);
    expect(game({ screens: [{ id: 1, text: 'a' }] })).toBe(false);
    expect(game({ screens: [{ id: 's1', text: ['a'] }] })).toBe(false);
    expect(game([])).toBe(false);
  });

  it('allows unknown keys (the game strips them)', () => {
    expect(game({ screens: [{ id: 's1', text: 'a', note: 'x' }], title: 'Intro' })).toBe(true);
  });
});

describe('intro.json: what the editor can edit (structure only)', () => {
  it('parses the fixtures', () => {
    const r = parseIntro(ANNA);
    expect(r.ok && r.value.screens.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(r.ok && r.missing).toBe(false);
  });

  it('treats no file or a blank file as missing', () => {
    expect(parseIntro(null)).toEqual({ ok: true, value: { screens: [] }, missing: true });
    expect(parseIntro(' \n')).toEqual({ ok: true, value: { screens: [] }, missing: true });
  });

  it('accepts rule violations (validation reports them, editing stays allowed)', () => {
    const r = parseIntro('{"screens":[{"id":"s1","text":""},{"id":"s1","text":"a"}],"title":"x"}');
    expect(r.ok).toBe(true);
    expect(parseIntro('{"screens":[]}').ok).toBe(true);
  });

  it('keeps unknown keys', () => {
    const r = parseIntro('{"screens":[{"id":"s1","text":"a","note":1}],"title":"x"}');
    expect(r.ok && r.value).toMatchObject({ title: 'x', screens: [{ note: 1 }] });
  });

  it('reports JSON and structural errors', () => {
    const bad = (t: string) => {
      const r = parseIntro(t);
      return r.ok ? '' : r.error;
    };
    expect(bad('{')).toMatch(/Not valid JSON/);
    expect(bad('[]')).not.toBe('');
    expect(bad('{}')).not.toBe('');
    expect(bad('{"screens":{}}')).not.toBe('');
    expect(bad('{"screens":[{"id":1,"text":"a"}]}')).toMatch(/screens\.0\.id/);
    expect(bad('{"screens":["a"]}')).not.toBe('');
  });
});

describe('nextScreenId', () => {
  it('uses the smallest free s<n>', () => {
    expect(nextScreenId([])).toBe('s1');
    expect(nextScreenId(['s1', 's2'])).toBe('s3');
    expect(nextScreenId(['s1', 's3'])).toBe('s2');
    expect(nextScreenId(['s2', 'intro', 's01'])).toBe('s1');
  });
});
