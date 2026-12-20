import { describe, expect, it } from 'vitest';
import { scanJson, styleOf } from '../../src/edits/json';

describe('scanJson', () => {
  it('keeps offsets of members and items', () => {
    const t = '{ "a": [1, "x"], "b": {"c": true} }';
    const v = scanJson(t)!;
    expect(v.t).toBe('object');
    if (v.t !== 'object') return;
    expect(v.members.map((m) => m.key)).toEqual(['a', 'b']);
    const a = v.members[0]!.value;
    expect(t.slice(a.start, a.end)).toBe('[1, "x"]');
    expect(t.slice(v.members[1]!.keyStart, v.members[1]!.keyEnd)).toBe('"b"');
  });

  it('is total: invalid JSON gives undefined', () => {
    for (const t of ['', '{', '[1,]', '{"a" 1}', '"\\x"', '[1] 2', 'nul', '{"a":1,}', '"a\nb"'])
      expect(scanJson(t)).toBeUndefined();
    expect(scanJson('﻿[]')?.t).toBe('array');
    expect(scanJson('"\\u00e9"')).toMatchObject({ t: 'string', value: 'é' });
  });

  it('reads the style of a container', () => {
    expect(styleOf('[{"a":1}]', scanJson('[{"a":1}]')!)).toMatchObject({
      multiline: false,
      spaced: false,
      colonSpace: false,
    });
    const four = '[\n    {\n        "a": 1\n    }\n]';
    expect(styleOf(four, scanJson(four)!)).toMatchObject({
      multiline: true,
      indent: '    ',
      step: '    ',
    });
  });
});
