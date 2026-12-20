import { describe, expect, it } from 'vitest';
import {
  detectIndentUnit,
  detectTagStyle,
  escapeText,
  indentAt,
  unescapeText,
} from '../../src/edits';
import { analyse } from '../../src/semantics';
import { parse } from '../../src/syntax';

const messagePlain = (line: string) => {
  const src = `=== a ===\n${line} # from:s\n`;
  const item = analyse(parse(src).cst, src).story.knots[0]!.body[0]!;
  return item.t === 'message' ? item.text.plain : `(${item.t})`;
};
const labelPlain = (label: string) => {
  const src = `=== a ===\n* [${label}] -> END\n`;
  const item = analyse(parse(src).cst, src).story.knots[0]!.body[0]!;
  return item.t === 'choice' ? item.label : `(${item.t})`;
};

describe('escaping', () => {
  const cases = [
    'Price #1 {cheap}',
    'a // not a comment',
    'go -> there',
    '<> glue <- thread',
    '* star',
    '+ plus',
    '- dash',
    '= equals',
    '~ tilde',
    'back\\slash',
    'VAR x = 1',
    'TODO: later',
    'Emoji 🙂 é עברית',
    'a | b',
  ];
  it.each(cases)('messages round-trip: %s', (text) => {
    expect(messagePlain(escapeText(text))).toBe(text);
    expect(unescapeText(escapeText(text))).toBe(text);
  });
  it.each([...cases, '[brackets]', 'a ] b'])('reply labels round-trip: %s', (text) => {
    expect(labelPlain(escapeText(text, { label: true }))).toBe(text);
  });
  it('leaves ordinary text alone and turns line breaks into spaces', () => {
    expect(escapeText("It's fine, (really).")).toBe("It's fine, (really).");
    expect(escapeText('a\nb\r\nc')).toBe('a b c');
  });
});

describe('style detection', () => {
  it('finds the indent unit from replies and conditions', () => {
    const d = (s: string) => detectIndentUnit(s, parse(s).cst);
    expect(d('A\n')).toBe('    ');
    expect(d('* [a]\n  x\n* [b]\n  y\n{c:\n  z\n}\n')).toBe('  ');
    expect(d('* [a]\n\tx\n')).toBe('\t');
    expect(indentAt('  a\n\t\tb\n', 5)).toBe('\t\t');
  });
  it('finds the tag spacing', () => {
    const d = (s: string) => detectTagStyle(s, parse(s).cst);
    expect(d('A\n')).toEqual({ before: ' ', after: ' ' });
    expect(d('A #from:s\nB  #delay:1s\nC #x\n# kill:s\n')).toEqual({ before: ' ', after: '' });
  });
});
