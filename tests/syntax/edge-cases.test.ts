/** One named test per edge case in docs/INK_FORMAT.md §7. */
import { describe, expect, it } from 'vitest';
import type {
  ChoiceNode,
  CondBlockNode,
  ContentLineNode,
  DivertLineNode,
  GatherNode,
  InlineCondNode,
} from '../../src/syntax';
import { body, collect, parseChecked } from './helpers';

describe('INK_FORMAT §7 edge cases', () => {
  it('a choice whose divert is on the next line at deeper indentation', () => {
    const [choice] = body('=== k ===\n* [Go]\n        -> elsewhere\n') as [ChoiceNode];
    expect(choice.kind).toBe('Choice');
    expect(choice.head.divert).toBeUndefined();
    const divert = choice.children[1] as DivertLineNode;
    expect(divert.kind).toBe('DivertLine');
    expect(divert.target).toBe('elsewhere');
  });

  it('a gather with content on the same line', () => {
    const items = body("=== k ===\n* [a]\n- I'm stuck here. # from:anna\n");
    const g = items[1] as GatherNode;
    expect(g.kind).toBe('Gather');
    expect(g.depth).toBe(1);
    expect(g.inline.map((n) => n.kind)).toEqual(['Text']);
    expect(g.tags.map((t) => t.text)).toEqual(['from:anna']);
  });

  it('a gather with a label, and diverts to labels', () => {
    const src =
      '=== knot ===\n* [a] -> regroup\n* [b] -> knot.regroup\n- (regroup) Back.\n-> regroup\n';
    const items = body(src);
    const g = items[2] as GatherNode;
    expect(g.labelName).toBe('regroup');
    expect(src.slice(g.labelNameSpan!.start, g.labelNameSpan!.end)).toBe('regroup');
    expect((items[0] as ChoiceNode).head.divert?.target).toBe('regroup');
    expect((items[1] as ChoiceNode).head.divert?.target).toBe('knot.regroup');
    expect((items[3] as DivertLineNode).target).toBe('regroup');
  });

  it('a conditional block where a branch has zero lines', () => {
    const [block] = body('=== c_body ===\n{c_body == 1:\n- else:\n    Back. # from:anna\n}\n') as [
      CondBlockNode,
    ];
    expect(block.kind).toBe('CondBlock');
    expect(block.branches).toHaveLength(2);
    const [first, second] = block.branches;
    expect(first!.implicit).toBe(true);
    expect(first!.condition).toBe('c_body == 1');
    expect(first!.span.start).toBe(first!.span.end);
    expect(second!.isElse).toBe(true);

    const [block2] = body('=== c_body ===\n{c_body == 1:\n    Hi. # from:anna\n- else:\n}\n') as [
      CondBlockNode,
    ];
    expect(block2.branches[1]!.isElse).toBe(true);
    expect(block2.branches[1]!.children).toHaveLength(1); // only the `- else:` head
  });

  it('nested conditional blocks inside choice bodies, and choices inside branches', () => {
    const src = [
      '=== k ===',
      '* [Ask]',
      '    {x:',
      '        {y:',
      '            Both. # from:anna',
      '        }',
      '    - else:',
      '        * * [Inner] -> END',
      '    }',
      '* [Leave] -> DONE',
      '',
    ].join('\n');
    const items = body(src);
    expect(items.map((n) => n.kind)).toEqual(['Choice', 'Choice']);
    const outer = (items[0] as ChoiceNode).children[1] as CondBlockNode;
    expect(outer.kind).toBe('CondBlock');
    const nested = outer.branches[0]!.children[0] as CondBlockNode;
    expect(nested.kind).toBe('CondBlock');
    expect(nested.headerCond).toBe('y');
    const inner = outer.branches[1]!.children[1] as ChoiceNode;
    expect(inner.kind).toBe('Choice');
    expect(inner.depth).toBe(2);
    expect(inner.head.divert?.target).toBe('END');
  });

  it('inline conditional: the tags belong to the whole line', () => {
    const [line] = body('=== k ===\n{has_backpack: A|B} # from:anna\n') as [ContentLineNode];
    expect(line.inline.map((n) => n.kind)).toEqual(['InlineCond']);
    const cond = line.inline[0] as InlineCondNode;
    expect(cond.condition).toBe('has_backpack');
    expect(cond.branches).toHaveLength(2);
    expect(line.tags.map((t) => t.text)).toEqual(['from:anna']);
  });

  it('a tag-only line between choices', () => {
    const items = body('=== k ===\n* [a]\n# ending:x\n* [b] -> END\n');
    expect(items.map((n) => n.kind)).toEqual(['Choice', 'Choice']);
    const tagLine = (items[0] as ChoiceNode).children[1]!;
    expect(tagLine.kind).toBe('TagLine');
  });

  it('a comment at the end of a content line is not part of the last tag', () => {
    const src = '=== k ===\nHello # from:anna // note # not a tag\n';
    const [line] = body(src) as [ContentLineNode];
    expect(line.tags.map((t) => t.text)).toEqual(['from:anna']);
    expect(line.comment?.text).toBe('// note # not a tag');
  });

  it('knot headers with trailing ===, without, and with extra spaces', () => {
    const { cst } = parseChecked('=== a ===\n== b\n==   c   ======   \n===d===\n');
    expect(cst.knots.map((k) => k.name)).toEqual(['a', 'b', 'c', 'd']);
    const c = cst.knots[2]!;
    expect(c.header.nameSpan.end - c.header.nameSpan.start).toBe(1);
  });

  it('-> END and -> DONE inside conditionals', () => {
    const src = '=== k ===\n{x:\n    -> END\n- else:\n    -> DONE\n}\n{y: -> END}\n';
    const diverts = collect(parseChecked(src).cst, 'DivertLine').map((d) => d.target);
    expect(diverts).toEqual(['END', 'DONE']);
    const inline = collect(parseChecked(src).cst, 'InlineDivert').map((d) => d.target);
    expect(inline).toEqual(['END']);
  });

  it('a file without a top-level divert, and a file with content before the first knot', () => {
    const a = parseChecked('=== start ===\nHi # from:anna\n');
    expect(collect(a.cst, 'DivertLine')).toHaveLength(0);
    expect(a.cst.children[0]!.kind).toBe('Knot');

    const b = parseChecked('Before. # from:anna\n-> start\n=== start ===\nHi\n');
    expect(b.cst.children.map((n) => n.kind)).toEqual(['ContentLine', 'DivertLine', 'Knot']);
  });

  it('an empty file', () => {
    const { cst, diagnostics } = parseChecked('');
    expect(cst.children).toEqual([]);
    expect(cst.span).toEqual({ start: 0, end: 0 });
    expect(diagnostics).toEqual([]);
  });

  it('a file containing only the layout block', () => {
    const src =
      '// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n// @pos a 1 2\n';
    const { cst } = parseChecked(src);
    expect(cst.children.map((n) => n.kind)).toEqual(['LayoutBlock']);
    expect(cst.layout?.entries.map((e) => e.directive)).toEqual([undefined, 'layout', 'pos']);
    expect(cst.layout?.entries[2]!.args).toEqual(['a', '1', '2']);
  });

  it('Unicode text: offsets are UTF-16 code units', () => {
    const src = '=== k ===\nEmoji 🧟 àéî שלום # from:anna\n';
    const [line] = body(src) as [ContentLineNode];
    const tag = line.tags[0]!;
    expect(src.slice(tag.span.start, tag.span.end)).toBe('# from:anna');
    expect(src.indexOf('#')).toBe(tag.span.start);
    expect(line.inline[0]!.kind).toBe('Text');
  });

  it('CRLF files: terminators are separate eol tokens and never part of text', () => {
    const src = '=== k ===\r\nHello # from:anna\r\n* [Go] -> END\r\n';
    const { cst } = parseChecked(src);
    const eols = collect(cst, 'Tok').filter((t) => t.role === 'eol');
    expect(eols.map((t) => t.text)).toEqual(['\r\n', '\r\n', '\r\n']);
    const [line] = body(src) as [ContentLineNode];
    expect(line.tags[0]!.text).toBe('from:anna');
    expect(collect(cst, 'Text').every((t) => !t.text.includes('\r'))).toBe(true);
  });

  // Very long lines and very many knots are covered in bench.test.ts.
});
