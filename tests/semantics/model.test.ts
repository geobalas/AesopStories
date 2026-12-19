import { describe, expect, it } from 'vitest';
import type { ChoiceItem, CondItem, Item, MessageItem } from '../../src/semantics';
import { forEachItem } from '../../src/semantics';
import { analyseSrc } from './helpers';

const items = (body: string): Item[] => analyseSrc(`=== k ===\n${body}`).story.knots[0]!.body;
const kinds = (list: Item[]) => list.map((i) => i.t);

describe('story model', () => {
  it('maps every line kind to an item', () => {
    const list = items(
      'Hi # from:a\n# ending:x\n* [c]\n- (g) Gathered. # from:a\n~ x = 1\n~ f()\n-> END\n<- t\n{x:\n  A\n}\n',
    );
    expect(kinds(list)).toEqual([
      'message',
      'tagline',
      'choice',
      'gather',
      'message',
      'set',
      'logic',
      'divert',
      'raw',
      'cond',
    ]);
    expect(list[3]).toMatchObject({ t: 'gather', depth: 1, labelName: 'g' });
    expect((list[4] as MessageItem).cstId).toBe(list[3]!.cstId);
  });

  it('gathers with only tags or a divert produce tagline and divert items', () => {
    expect(kinds(items('- # ending:x\n'))).toEqual(['gather', 'tagline']);
    expect(kinds(items('- -> END\n'))).toEqual(['gather', 'divert']);
  });

  it('nests replies by weave depth and keeps message diverts', () => {
    const [c1, gather, c3] = items('* [a]\n  A -> END\n  ** [b] -> DONE\n- \n* [c]\n') as [
      ChoiceItem,
      Item,
      ChoiceItem,
    ];
    expect(gather.t).toBe('gather');
    expect(kinds(c1.body)).toEqual(['message', 'choice']);
    expect((c1.body[0] as MessageItem).divert?.kind).toBe('end');
    expect((c1.body[1] as ChoiceItem).depth).toBe(2);
    expect(c3.sticky).toBe(false);
  });

  it('builds choice labels for every style and combines conditions', () => {
    const list = items(
      '* {a} {b > 1} [Br\\[x\\]]\n+ Hello [there] friend\n* Plain\n* -> END\n',
    ) as ChoiceItem[];
    expect(list.map((c) => [c.labelStyle, c.label])).toEqual([
      ['bracketed', 'Br[x]'],
      ['mixed', 'Hello [there] friend'],
      ['plain', 'Plain'],
      ['none', ''],
    ]);
    expect(list[0]!.condition).toEqual({ text: '(a) and (b > 1)', refs: ['a', 'b'] });
    expect(list[0]!.conditions.map((c) => c.text)).toEqual(['a', 'b > 1']);
  });

  it('parses inline segments and unescapes text', () => {
    const [m] = items('A \\# b {v} <> {&x|y} {c: p|q} {v + 1}\n') as [MessageItem];
    expect(m.text.segments.map((s) => s.k)).toEqual([
      'text',
      'interp',
      'text',
      'glue',
      'text',
      'seq',
      'text',
      'cond',
      'text',
      'raw',
    ]);
    expect(m.text.plain).toBe('A # b {v} <> {&x|y} {c: p|q} {v + 1}');
    expect(m.from).toBeUndefined();
  });

  it('a line made only of an inline conditional divert is a conditional divert', () => {
    const [c] = items('{flag: -> a|-> b}\n') as [CondItem];
    expect(c).toMatchObject({ t: 'cond', kind: 'if', inline: true });
    expect(c.branches.map((b) => [b.condition?.text, b.isElse, b.body[0]?.t])).toEqual([
      ['flag', false, 'divert'],
      [undefined, true, 'divert'],
    ]);
    const [half] = items('{flag: -> a|}\n') as [CondItem];
    expect(half.branches[1]!.body).toEqual([]);
    for (const notOne of [
      '{flag: text -> a}\n',
      '{flag: -> a} # t\n',
      '{flag: x}\n',
      'Hi {flag: -> a}\n',
    ]) {
      expect(items(notOne)[0]!.t, notOne).toBe('message');
    }
  });

  it('detects visit conditionals for first and later visits only in their own knot', () => {
    const first = items('{k == 1:\n  A\n- else:\n  B\n}\n')[0] as CondItem;
    expect([first.kind, first.visitFirst]).toEqual(['visit', 'first']);
    const later = items('{ k>1 :\n  A\n- else:\n  B\n}\n')[0] as CondItem;
    expect([later.kind, later.visitFirst]).toEqual(['visit', 'later']);
    expect((items('{other == 1:\n  A\n- else:\n  B\n}\n')[0] as CondItem).kind).toBe('if');
    expect((items('{k == 1:\n  A\n}\n')[0] as CondItem).kind).toBe('if');
    expect((items('{\n- k == 1: A\n- else: B\n}\n')[0] as CondItem).kind).toBe('visit');
  });

  it('branch head and opener content start the branch body; trivia-only lead-ins are dropped', () => {
    const c = items('{x: Hello\n  More\n}\n')[0] as CondItem;
    expect(c.branches[0]!.body.map((i) => (i as MessageItem).text.plain)).toEqual([
      'Hello',
      'More',
    ]);
    const s = items('{\n  // note\n- a: A\n- else:\n}\n')[0] as CondItem;
    expect(s.kind).toBe('switch');
    expect(s.branches.map((b) => b.condition?.text ?? 'else')).toEqual(['a', 'else']);
  });

  it('reads top-level items, includes, stitches and constants', () => {
    const { story } = analyseSrc(
      'INCLUDE x.ink\nCONST N = 1\nIntro.\n-> k\n=== k ===\nA\n= s\nB\n',
    );
    expect(story.includes).toEqual(['x.ink']);
    expect(story.vars).toEqual([expect.objectContaining({ name: 'N', isConst: true })]);
    expect(kinds(story.topItems)).toEqual(['message', 'divert']);
    expect(story.topDivert).toBe('k');
    expect(story.knots[0]!.stitches.map((s) => [s.name, kinds(s.body)])).toEqual([
      ['s', ['message']],
    ]);
  });

  it('forEachItem visits nested items in source order', () => {
    const seen: string[] = [];
    forEachItem(items('* [a]\n  {x:\n    A\n  }\n-> END\n'), (i) => seen.push(i.t));
    expect(seen).toEqual(['choice', 'cond', 'message', 'divert']);
  });
});
