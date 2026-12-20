import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileInk } from '../../../src/compiler/compile';
import { analyse } from '../../../src/semantics';
import { NOTES_HEADER as H, parse } from '../../../src/syntax';
import { run } from './helpers';

const set = (ink: string, text: string) => run(ink, () => ({ type: 'setNotes', text })).ink;
const crlf = (s: string) => s.replace(/\n/g, '\r\n');

const VARS = `VAR x = 1\n\n-> a\n=== a ===\nHi # from:s\n-> END\n`;
const KNOT = `=== a ===\nHi # from:s\n-> END\n`;

describe('setNotes', () => {
  it('creates the block at the top, followed by one blank line', () => {
    expect(set(VARS, 'Outline')).toBe(`${H}\n// Outline\n\n${VARS}`);
    expect(set(KNOT, 'Outline')).toBe(`${H}\n// Outline\n\n${KNOT}`);
    expect(set(crlf(KNOT), 'a\nb')).toBe(crlf(`${H}\n// a\n// b\n\n${KNOT}`));
  });

  it('creates after a BOM, and in an empty file', () => {
    expect(set(`\uFEFF${KNOT}`, 'n')).toBe(`\uFEFF${H}\n// n\n\n${KNOT}`);
    expect(set('', 'n')).toBe(`${H}\n// n\n`);
    expect(set('\uFEFF', 'n')).toBe(`\uFEFF${H}\n// n\n`);
  });

  it('adds nothing for empty notes, and changes nothing when the text is the same', () => {
    expect(run(KNOT, () => ({ type: 'setNotes', text: '' })).changed).toBe(false);
    const withNotes = `${H}\n// a\n\n${KNOT}`;
    expect(run(withNotes, () => ({ type: 'setNotes', text: 'a' })).changed).toBe(false);
  });

  it('edits only the block', () => {
    const src = `${H}\n// old\n// lines\n\n// comment\n${VARS}`;
    expect(set(src, 'new')).toBe(`${H}\n// new\n\n// comment\n${VARS}`);
    expect(set(crlf(src), 'new\n\nmore')).toBe(
      crlf(`${H}\n// new\n//\n// more\n\n// comment\n${VARS}`),
    );
  });

  it('clears: removes the block and its blank line', () => {
    expect(set(`${H}\n// a\n//\n// b\n\n${VARS}`, '')).toBe(VARS);
    expect(set(crlf(`${H}\n// a\n\n${KNOT}`), '')).toBe(crlf(KNOT));
    expect(set(`\uFEFF${H}\n// a\n\n${KNOT}`, '')).toBe(`\uFEFF${KNOT}`);
    // No blank line after it: only the block goes.
    expect(set(`${H}\n// a\n${KNOT}`, '')).toBe(KNOT);
    // A block that is the whole file.
    expect(set(`${H}\n// a`, '')).toBe('');
    expect(set(`${H}\n// a\n`, '')).toBe('');
  });

  it('keeps a missing final newline when the block is the whole file', () => {
    expect(set(`${H}\n// a`, 'b\nc')).toBe(`${H}\n// b\n// c`);
  });

  it('create, edit and clear round-trips to the original file', () => {
    for (const src of [VARS, KNOT, crlf(VARS), `\uFEFF${KNOT}`]) {
      const a = set(src, 'one');
      const b = set(a, 'two\n\nthree');
      expect(parse(b).cst.notes?.notes).toBe('two\n\nthree');
      expect(set(b, '')).toBe(src);
    }
  });

  it('writes tricky lines as comments that read back exactly', () => {
    const text = [
      'Act 1',
      '',
      '// already a comment',
      '*/ closes nothing',
      '/* opens nothing',
      '{ brace',
      '# tag:like',
      '-> END',
      '* [a reply]',
      '=== not_a_scene ===',
      'VAR nope = 1',
      'Ünïcödé — 「メモ」 ✓ 😀',
      '  indented',
    ].join('\n');
    const out = set(VARS, text);
    expect(out).toBe(
      `${H}\n// Act 1\n//\n// // already a comment\n// */ closes nothing\n// /* opens nothing\n` +
        `// { brace\n// # tag:like\n// -> END\n// * [a reply]\n// === not_a_scene ===\n` +
        `// VAR nope = 1\n// Ünïcödé — 「メモ」 ✓ 😀\n//   indented\n\n${VARS}`,
    );
    const { cst } = parse(out);
    expect(cst.notes?.notes).toBe(text);
    const { story } = analyse(cst, out);
    expect(story.notes).toBe(text);
    expect(story.knots.map((k) => k.name)).toEqual(['a']);
    expect(story.vars.map((v) => v.name)).toEqual(['x']);
    expect(compileInk(out).messages.filter((m) => m.severity === 'error')).toEqual([]);
  });

  it('turns any line break into the file line ending', () => {
    expect(set(crlf(KNOT), 'a\nb\r\nc')).toBe(crlf(`${H}\n// a\n// b\n// c\n\n${KNOT}`));
  });
});

describe('setNotes on the fixtures', () => {
  const text = 'Outline\n\n// two slashes\n*/ { # -> END\nÜnïcödé ✓';
  for (const name of ['anna', 'two-characters', 'notes']) {
    it(`${name} still compiles and gives the same story`, () => {
      const src = readFileSync(`fixtures/${name}/story.ink`, 'utf8');
      const before = compileInk(src);
      for (const notes of [text, '']) {
        const out = set(src, notes);
        expect(parse(out).cst.notes?.notes).toBe(notes === '' ? undefined : notes);
        const after = compileInk(out);
        expect(after.messages.filter((m) => m.severity === 'error')).toEqual([]);
        expect(after.json).toBe(before.json);
      }
    });
  }
});

describe('other ops keep the notes block', () => {
  const NOTED = `${H}\n// plan\n\n${KNOT}`;
  const notesOf = (s: string) => parse(s).cst.notes?.notes;

  it('adding the first story fact goes below the notes', () => {
    const out = run(NOTED, () => ({ type: 'addVar', name: 'met', value: 'false' })).ink;
    expect(out).toBe(`${H}\n// plan\n\nVAR met = false\n\n${KNOT}`);
    expect(notesOf(out)).toBe('plan');
  });

  it('adding the first story fact to a notes-only file goes after it', () => {
    const out = run(`${H}\n// plan\n`, () => ({ type: 'addVar', name: 'met', value: 'false' })).ink;
    expect(out).toBe(`${H}\n// plan\n\nVAR met = false\n`);
    expect(notesOf(out)).toBe('plan');
  });

  it('moving a card and creating a scene leave the notes alone', () => {
    const moved = run(NOTED, () => ({ type: 'moveCards', moves: [{ knot: 'a', x: 1, y: 2 }] })).ink;
    expect(moved.startsWith(`${H}\n// plan\n\n`)).toBe(true);
    expect(notesOf(moved)).toBe('plan');
    const created = run(NOTED, () => ({ type: 'createScene', name: 'b' })).ink;
    expect(notesOf(created)).toBe('plan');
  });
});
