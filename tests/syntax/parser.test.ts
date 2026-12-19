import { describe, expect, it } from 'vitest';
import type {
  CondBlockNode,
  IncludeNode,
  LogicLineNode,
  RawNode,
  VarDeclNode,
} from '../../src/syntax';
import { parse } from '../../src/syntax';
import { body, collect, parseChecked } from './helpers';

describe('parser', () => {
  it('parses declarations and includes with spans', () => {
    const src = 'INCLUDE  a b.ink\nVAR   x   =   "v w"  // c\nCONST N = 3\n';
    const { cst } = parseChecked(src);
    const [inc, v, c] = cst.children as [IncludeNode, VarDeclNode, VarDeclNode];
    expect(inc.path).toBe('a b.ink');
    expect(v.name).toBe('x');
    expect(src.slice(v.valueSpan.start, v.valueSpan.end)).toBe('"v w"');
    expect(c.kind).toBe('ConstDecl');
    expect(c.value).toBe('3');
  });

  it('parses logic lines: assignments and other code', () => {
    const items = body(
      '=== k ===\n~ a = 1\n~ b += x * 2\n~ c -= 1\n~ d++\n~ e--\n~ temp t = 1\n~ f(2)\n~ g == 1\n~\n',
    ) as LogicLineNode[];
    expect(items.map((l) => l.assign?.op ?? null)).toEqual([
      '=',
      '+=',
      '-=',
      '++',
      '--',
      null,
      null,
      null,
      null,
    ]);
    expect(items[1]!.assign?.expr).toBe('x * 2');
    expect(items[5]!.code).toBe('temp t = 1');
    expect(items[8]!.code).toBe('');
  });

  it('parses stitches inside knots and closes open choices at a stitch', () => {
    const { cst } = parseChecked('=== k ===\n* [a]\n  text\n= s1\nA\n= s2(x)\nB\n');
    const k = cst.knots[0]!;
    expect(k.stitches.map((s) => s.name)).toEqual(['s1', 's2']);
    expect(k.stitches[1]!.header.hasParams).toBe(true);
    expect(k.children.map((n) => n.kind)).toEqual(['KnotHeader', 'Choice', 'Stitch', 'Stitch']);
  });

  it('keeps a stitch header outside any knot as raw', () => {
    const { cst, diagnostics } = parseChecked('= s\ntext\n');
    expect((cst.children[0] as RawNode).reason).toBe('stitchOutsideKnot');
    expect(diagnostics[0]!.severity).toBe('warning');
  });

  it('keeps functions as one raw node with an info diagnostic', () => {
    const { cst, diagnostics } = parseChecked(
      '=== function f(x) ===\n~ return x\n\n=== k ===\nA\n',
    );
    const raw = cst.children[0] as RawNode;
    expect(raw.reason).toBe('function');
    expect(raw.text).toBe('=== function f(x) ===\n~ return x\n\n');
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'SYN001', severity: 'info', nodeId: raw.id }),
    ]);
  });

  it('keeps multi-line sequences as raw', () => {
    const items = body('=== k ===\n{stopping:\n  - a\n  - b\n}\n{shuffle  once:\n- x: y\n}\n');
    expect(items.map((n) => (n as RawNode).reason)).toEqual([
      'multilineSequence',
      'multilineSequence',
    ]);
  });

  it('multi-branch blocks: leading lines form an implicit branch without a condition', () => {
    const [block] = body('=== k ===\n{\n  // note\n- a: A\n- else: -> END\n}\n') as [CondBlockNode];
    expect(block.headerCond).toBeUndefined();
    expect(block.branches.map((b) => [b.implicit, b.isElse, b.condition])).toEqual([
      [true, false, undefined],
      [false, false, 'a'],
      [false, true, undefined],
    ]);
    expect(block.branches[1]!.head?.inline[0]?.kind).toBe('Text');
    expect(block.branches[2]!.head?.divert?.target).toBe('END');
  });

  it('a block opener may carry content after the colon', () => {
    const [block] = body('=== k ===\n{x: Hello # from:a\n}\n') as [CondBlockNode];
    expect(block.open.inline[0]?.kind).toBe('Text');
    expect(block.open.tags[0]?.text).toBe('from:a');
  });

  it('a multi-branch block without branches has no branches', () => {
    const [block] = body('=== k ===\n{\n}\n') as [CondBlockNode];
    expect(block.branches).toEqual([]);
  });

  it('weave: deeper choices nest, gathers close choices of the same or deeper level', () => {
    const src = '=== k ===\n* a\n** b\n*** c\n-- g2\n- g1\n* d\n';
    const items = body(src);
    expect(items.map((n) => n.kind)).toEqual(['Choice', 'Gather', 'Choice']);
    const a = items[0]!;
    expect(a.children.map((n) => n.kind)).toEqual(['ChoiceHead', 'Choice', 'Gather']);
    expect(a.children[1]!.children.map((n) => n.kind)).toEqual(['ChoiceHead', 'Choice']);
  });

  it('trailing trivia of a container stays at that level', () => {
    const { cst } = parseChecked('=== k ===\n* [a]\n  A\n\n// banner\n=== j ===\n');
    expect(cst.knots[0]!.children.map((n) => n.kind)).toEqual([
      'KnotHeader',
      'Choice',
      'Trivia',
      'Trivia',
    ]);
  });

  it('records layout entries, including unknown and malformed ones', () => {
    const src =
      'A\n\n// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n//   plain\n// @future x=1\n// @pos k 1 -2\n\n';
    const { cst } = parseChecked(src);
    const entries = cst.layout!.entries;
    expect(entries.map((e) => [e.isHeader, e.directive, e.args])).toEqual([
      [true, undefined, []],
      [false, 'layout', ['v1']],
      [false, undefined, []],
      [false, 'future', ['x=1']],
      [false, 'pos', ['k', '1', '-2']],
    ]);
    expect(cst.children.map((n) => n.kind)).toEqual([
      'ContentLine',
      'Trivia',
      'LayoutBlock',
      'Trivia',
    ]);
  });

  it('divert lines: tunnels and parameter diverts are raw', () => {
    const items = body('=== k ===\n-> a ->\n-> f(1)\n->\n') as RawNode[];
    expect(items.map((n) => n.reason)).toEqual(['tunnel', 'invalidDivert', 'invalidDivert']);
  });

  it('every raw node has a diagnostic', () => {
    const src = 'LIST a = b\nEXTERNAL e()\n=== k ===\n<- t\n}\n== bad name ==\n';
    const { cst, diagnostics } = parseChecked(src);
    const raws = collect(cst, 'Raw');
    expect(raws.length).toBe(5);
    for (const r of raws) expect(diagnostics.some((d) => d.nodeId === r.id)).toBe(true);
  });

  it('never throws, even on hostile input', () => {
    const inputs = [
      '\0',
      '{'.repeat(1000),
      '}'.repeat(1000),
      '*'.repeat(500),
      '\r\r\r',
      '\\',
      '{"',
      '=== ==',
    ];
    for (const src of inputs) expect(() => parseChecked(src)).not.toThrow();
    expect(parse('{{{{').cst.children.length).toBe(1);
  });
});
