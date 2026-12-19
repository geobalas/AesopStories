import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCharacters, parseEndings } from '../../src/format';

describe('characters.json', () => {
  it('parses the fixtures', () => {
    const r = parseCharacters(readFileSync('fixtures/two-characters/characters.json', 'utf8'));
    expect(r.ok && r.value.map((c) => c.id)).toEqual(['anna', 'marek']);
    expect(r.ok && r.missing).toBe(false);
  });

  it('treats an empty file as missing', () => {
    expect(parseCharacters('')).toEqual({ ok: true, value: [], missing: true });
    expect(parseEndings('  \n')).toEqual({ ok: true, value: {}, missing: true });
  });

  it('keeps unknown properties', () => {
    const r = parseCharacters(
      '[{"id":"a","name":"A","avatarColor":"#000000","startsUnlocked":true,"extra":1}]',
    );
    expect(r.ok && r.value[0]).toMatchObject({ extra: 1 });
  });

  it('reports JSON and schema errors', () => {
    const bad = (text: string) => {
      const r = parseCharacters(text);
      return r.ok ? '' : r.error;
    };
    expect(bad('[')).toMatch(/Not valid JSON/);
    expect(bad('{}')).not.toBe('');
    expect(bad('[{"id":"A","name":"x","avatarColor":"#000000","startsUnlocked":true}]')).toMatch(
      /0\.id/,
    );
    expect(bad('[{"id":"a","name":"x","avatarColor":"red","startsUnlocked":true}]')).toMatch(
      /avatarColor/,
    );
    const dup = '{"id":"a","name":"x","avatarColor":"#000000","startsUnlocked":true}';
    expect(bad(`[${dup},${dup}]`)).toMatch(/duplicate id "a"/);
    expect(parseCharacters('﻿[]').ok).toBe(true);
  });
});

describe('endings.json', () => {
  it('parses the fixtures', () => {
    const r = parseEndings(readFileSync('fixtures/anna/endings.json', 'utf8'));
    expect(r.ok && Object.keys(r.value)).toEqual(['school', 'hospital', 'roof_trapped']);
  });

  it('rejects entries without title or body', () => {
    expect(parseEndings('{"x":{"title":"t"}}').ok).toBe(false);
    expect(parseEndings('[]').ok).toBe(false);
  });
});
