import { describe, expect, it } from 'vitest';
import { NOTES_HEADER, decodeNotes, encodeNotes } from '../../src/syntax';
import { parseChecked } from './helpers';

const H = NOTES_HEADER;
const LH = '// ═══ story-graph · editor layout · safe to delete ═══';

const kinds = (src: string) => parseChecked(src).cst.children.map((n) => n.kind);
const notes = (src: string) => parseChecked(src).cst.notes?.notes;

describe('notes block', () => {
  it('is the header comment run at the top of the file', () => {
    const src = `${H}\n// one\n//\n// two\n\nVAR x = 1\n`;
    expect(kinds(src)).toEqual(['NotesBlock', 'Trivia', 'VarDecl']);
    expect(notes(src)).toBe('one\n\ntwo');
    const { cst } = parseChecked(src);
    expect(cst.notes!.span).toEqual({ start: 0, end: src.indexOf('\n\nVAR') + 1 });
  });

  it('ends at the first line that is not a // comment', () => {
    const src = `${H}\n// one\n=== a ===\n// not a note\n`;
    expect(notes(src)).toBe('one');
    expect(kinds(src)).toEqual(['NotesBlock', 'Knot']);
  });

  it('may follow a BOM and blank lines', () => {
    expect(kinds(`\uFEFF${H}\n// a\n`)).toEqual(['Trivia', 'NotesBlock']);
    expect(notes(`\uFEFF${H}\n// a\n`)).toBe('a');
    expect(kinds(`\n\n${H}\n// a\n`)).toEqual(['Trivia', 'Trivia', 'NotesBlock']);
  });

  it('handles CRLF, no final newline and a block that is the whole file', () => {
    expect(notes(`${H}\r\n// a\r\n//\r\n// b`)).toBe('a\n\nb');
    expect(kinds(`${H}\r\n// a\r\n//\r\n// b`)).toEqual(['NotesBlock']);
    expect(notes(H)).toBe('');
    expect(notes(`${H}\n`)).toBe('');
  });

  it('strips exactly one // and one space', () => {
    expect(notes(`${H}\n////x\n//  two spaces\n//nospace\n`)).toBe('//x\n two spaces\nnospace');
  });

  it('is ordinary trivia anywhere else', () => {
    expect(kinds(`VAR x = 1\n${H}\n// a\n`)).toEqual(['VarDecl', 'Trivia', 'Trivia']);
    expect(kinds(`// first\n${H}\n// a\n`)).toEqual(['Trivia', 'Trivia', 'Trivia']);
    expect(notes(`=== a ===\nHi\n${H}\n// a\n-> END\n`)).toBeUndefined();
    // The header must be exact.
    expect(notes(`// ═══ story-graph · notes ═══ extra\n// a\n`)).toBeUndefined();
  });

  it('stops before a layout block directly below it', () => {
    const src = `${H}\n// a\n${LH}\n// @layout v1\n`;
    const { cst } = parseChecked(src);
    expect(cst.children.map((n) => n.kind)).toEqual(['NotesBlock', 'LayoutBlock']);
    expect(cst.notes!.notes).toBe('a');
    expect(cst.layout!.entries).toHaveLength(2);
  });

  it('decode and encode are inverse', () => {
    for (const text of ['a', 'a\n\nb', '', '\n', '//x', ' lead', 'x\n', 'ü — ✓', '*/ { # -> END']) {
      for (const eol of ['\n', '\r\n']) {
        const block = encodeNotes(text, eol);
        expect(block.startsWith(H + eol)).toBe(true);
        expect(block.endsWith(eol)).toBe(true);
        expect(decodeNotes(block)).toBe(text);
        expect(notes(block)).toBe(text);
      }
    }
    expect(encodeNotes('a\n\nb', '\n')).toBe(`${H}\n// a\n//\n// b\n`);
    expect(encodeNotes('x\r\ny', '\n')).toBe(`${H}\n// x\n// y\n`);
  });
});
