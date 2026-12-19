import { describe, expect, it } from 'vitest';
import { lex, type LineKind } from '../../src/syntax';
import { findLayoutBlock, splitPhysicalLines } from '../../src/syntax/lexer';

const kinds = (src: string): LineKind[] => lex(src).map((l) => l.kind);
const reasons = (src: string) => lex(src).map((l) => l.rawReason);

describe('lexer', () => {
  it('splits physical lines keeping terminators', () => {
    const src = 'a\r\nb\n\nc';
    const lines = splitPhysicalLines(src);
    expect(lines.map((l) => src.slice(l.start, l.eolEnd))).toEqual(['a\r\n', 'b\n', '\n', 'c']);
    expect(lines.map((l) => src.slice(l.start, l.end))).toEqual(['a', 'b', '', 'c']);
  });

  it('turns a BOM into its own pseudo-line', () => {
    expect(kinds('\uFEFFHello')).toEqual(['bom', 'content']);
    expect(kinds('\uFEFF')).toEqual(['bom']);
  });

  it('classifies every line kind', () => {
    const src = [
      'INCLUDE x.ink',
      'VAR a = 1',
      'CONST B = 2',
      'LIST l = a, b',
      'EXTERNAL f(x)',
      '// comment',
      'TODO: later',
      '',
      '=== k ===',
      '= s',
      '* [c]',
      '- gather',
      '~ a = 2',
      '-> k',
      '<- t',
      '{a:',
      '- else:',
      '}',
      '# tag',
      'text',
    ].join('\n');
    expect(kinds(src)).toEqual([
      'include',
      'var',
      'const',
      'raw',
      'raw',
      'comment',
      'todo',
      'blank',
      'knot',
      'stitch',
      'choice',
      'gather',
      'logic',
      'divert',
      'raw',
      'condOpen',
      'condBranch',
      'condClose',
      'tagOnly',
      'content',
    ]);
  });

  it('records matching block lines', () => {
    const lines = lex('{a:\n  {b:\n  }\n- else:\n}\n');
    expect(lines[0]!.closeLine).toBe(4);
    expect(lines[1]!.closeLine).toBe(2);
    expect(lines[3]!.openLine).toBe(0);
    expect(lines.map((l) => l.blockLevel)).toEqual([0, 1, 2, 1, 1]);
  });

  it('tracks block comments across lines', () => {
    expect(kinds('/* a\nb\n*/\ntext')).toEqual([
      'blockComment',
      'blockComment',
      'blockComment',
      'content',
    ]);
    expect(kinds('/* one line */\ntext')).toEqual(['blockComment', 'content']);
    expect(kinds('/* x */ text')).toEqual(['raw']);
    expect(kinds('/* a\n*/ text')).toEqual(['blockComment', 'raw']);
    expect(kinds('Hello /* inline */\nHi /* open\nstill\n*/')).toEqual([
      'raw',
      'raw',
      'blockComment',
      'blockComment',
    ]);
  });

  it('separates trailing comments from code', () => {
    const [line] = lex('Hello # from:a // note');
    expect(line!.commentStart).toBe(15);
    expect(line!.codeEnd).toBe(15);
    expect(lex('Escaped \\// not a comment')[0]!.commentStart).toBeUndefined();
    expect(lex('http:/\\/x')[0]!.commentStart).toBeUndefined();
  });

  it('treats function blocks as raw until the next knot', () => {
    expect(kinds('=== function f(x) ===\n~ return x\n== not a knot ==\n=== k ===\ntext')).toEqual([
      'functionHeader',
      'functionBody',
      'functionBody',
      'knot',
      'content',
    ]);
  });

  it('marks malformed lines as raw with a reason', () => {
    expect(reasons('== bad header ==')).toEqual(['invalidHeader']);
    expect(reasons('= bad stitch name')).toEqual(['invalidHeader']);
    expect(reasons('VAR x')).toEqual(['invalidDecl']);
    expect(reasons('CONST x')).toEqual(['invalidDecl']);
    expect(reasons('}')).toEqual(['strayClose']);
    expect(reasons('} {')).toEqual(['unbalancedBraces']);
    expect(reasons('* {x [a]')).toEqual(['unbalancedBraces']);
    expect(reasons('- {x')).toEqual(['unbalancedBraces']);
    expect(reasons('->-> ')).toEqual(['tunnel']);
    expect(reasons('<- thread')).toEqual(['thread']);
    expect(reasons('{a} {')).toEqual(['unbalancedBraces']);
    expect(reasons('{x:\n- no colon here\n}')).toEqual([undefined, 'dashInBlock', undefined]);
  });

  it('re-lexes after an unclosed block so later lines keep their kinds', () => {
    expect(kinds('=== k ===\n{ open\n- gather\n=== j ===\n')).toEqual([
      'knot',
      'raw',
      'gather',
      'knot',
    ]);
    expect(reasons('{ a:\n{ b:\n}\n')[0]).toBe('unclosedBlock');
    expect(kinds('{ a:\n{ b:\n}\n')).toEqual(['raw', 'condOpen', 'condClose']);
    expect(kinds('{a:\n= stitch\n')).toEqual(['raw', 'stitch']);
  });

  it('does not count braces inside strings in expressions', () => {
    expect(kinds('{x == "}":\n  a\n}')).toEqual(['condOpen', 'content', 'condClose']);
  });

  describe('layout block detection', () => {
    const H = '// ═══ story-graph · editor layout · safe to delete ═══';
    const find = (src: string) => findLayoutBlock(src, splitPhysicalLines(src));

    it('finds the trailing block and ignores blank lines after it', () => {
      expect(find(`text\n\n${H}\n// @layout v1\n\n\n`)).toEqual([2, 3]);
      expect(kinds(`text\n${H}\n// @layout v1\n\n`)).toEqual([
        'content',
        'layout',
        'layout',
        'blank',
      ]);
    });

    it('starts at the header even if other comments come right before it', () => {
      expect(find(`// note\n${H}\n// @pos a 1 2`)).toEqual([1, 2]);
    });

    it('is not a layout block unless it is the last content', () => {
      expect(find(`${H}\n// @layout v1\ntext\n`)).toBeUndefined();
      expect(find(`// just a comment\n`)).toBeUndefined();
      expect(find(`// ═══ story-graph · editor layout ═══\n`)).toBeUndefined();
      expect(find('')).toBeUndefined();
    });
  });
});
