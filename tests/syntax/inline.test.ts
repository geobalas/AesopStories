import { describe, expect, it } from 'vitest';
import type {
  ChoiceNode,
  ContentLineNode,
  InlineCondNode,
  InterpNode,
  SequenceNode,
} from '../../src/syntax';
import { body } from './helpers';

const line = (text: string) => body(`=== k ===\n${text}\n`)[0] as ContentLineNode;
const choice = (text: string) => body(`=== k ===\n${text}\n`)[0] as ChoiceNode;

describe('inline parser', () => {
  it('parses text, glue and interpolation', () => {
    const l = line('Hi {name} and {knot.stitch} <> # from:a');
    expect(l.inline.map((n) => n.kind)).toEqual([
      'Text',
      'Interp',
      'Text',
      'Interp',
      'Text',
      'Glue',
    ]);
    expect((l.inline[1] as InterpNode).name).toBe('name');
    expect((l.inline[3] as InterpNode).name).toBe('knot.stitch');
  });

  it('parses the four sequence types', () => {
    const types = ['{a|b}', '{&a|b}', '{~a|b}', '{!a|b}'].map(
      (s) => (line(s).inline[0] as SequenceNode).seqType,
    );
    expect(types).toEqual(['stopping', 'cycle', 'shuffle', 'once']);
    const seq = line('{&|x|}').inline[0] as SequenceNode;
    expect(seq.branches).toHaveLength(3);
    expect(seq.branches[0]!.span.start).toBe(seq.branches[0]!.span.end);
  });

  it('parses inline conditionals with one or two branches, and nested constructs', () => {
    const one = line('{x: yes}').inline[0] as InlineCondNode;
    expect(one.kind).toBe('InlineCond');
    expect(one.branches).toHaveLength(1);
    expect(one.branches[0]!.inline[0]!.kind).toBe('Text');
    const nested = line('{&One|{count: nested}|Four}').inline[0] as SequenceNode;
    expect(nested.branches[1]!.inline[0]!.kind).toBe('InlineCond');
    const str = line('{x == "a:b": yes|no}').inline[0] as InlineCondNode;
    expect(str.condition).toBe('x == "a:b"');
  });

  it('keeps unmodelled braces as InlineRaw', () => {
    expect(line('{x + 1}').inline[0]!.kind).toBe('InlineRaw');
    expect(line('{a: b|c|d}').inline[0]!.kind).toBe('InlineRaw');
    expect(line('{: b}').inline[0]!.kind).toBe('InlineRaw');
  });

  it('a branch made only of a divert is a conditional divert', () => {
    const cond = line('{post: -> j_event}').inline[0] as InlineCondNode;
    expect(cond.branches[0]!.divert?.target).toBe('j_event');
    const raw = line('{post: -> tunnel ->}').inline[0] as InlineCondNode;
    expect(raw.branches[0]!.inline[0]!.kind).toBe('InlineRaw');
  });

  it('respects escapes for #, braces and arrows', () => {
    const l = line('A \\# hash \\{x\\} \\-> no # from:a');
    expect(l.inline.map((n) => n.kind)).toEqual(['Text']);
    expect(l.tags.map((t) => t.text)).toEqual(['from:a']);
    expect(l.divert).toBeUndefined();
  });

  it('parses a trailing divert, and keeps unmodelled diverts raw', () => {
    expect(line('Go -> there # t').divert?.target).toBe('there');
    const tunnel = line('Go -> there ->');
    expect(tunnel.divert).toBeUndefined();
    expect(tunnel.rawDivert?.text).toBe('-> there ->');
  });

  it('splits tags and trims their text, including empty tags', () => {
    const l = line('Hi   #from:a#delay:1m   #  typing:3s #');
    expect(l.tags.map((t) => t.text)).toEqual(['from:a', 'delay:1m', 'typing:3s', '']);
  });

  it('parses choice label styles', () => {
    expect(choice('* [Only]').head.labelStyle).toBe('bracketed');
    expect(choice('* Hello [there] friend').head.labelStyle).toBe('mixed');
    expect(choice('* [Mixed] tail').head.labelStyle).toBe('mixed');
    expect(choice('* Plain text').head.labelStyle).toBe('plain');
    expect(choice('* [Unclosed').head.labelStyle).toBe('plain');
    expect(choice('* -> END').head.labelStyle).toBe('none');
    expect(choice('*').head.labelStyle).toBe('none');
  });

  it('parses choice markers, label, conditions, divert and tags', () => {
    const src = '=== k ===\n+ + (lbl) {a} { b == 1 } [Go {x}] -> t # tag // c\n';
    const c = body(src)[0] as ChoiceNode;
    const h = c.head;
    expect(h.sticky).toBe(true);
    expect(h.depth).toBe(2);
    expect(h.labelName).toBe('lbl');
    expect(h.conditions.map((x) => x.expr)).toEqual(['a', 'b == 1']);
    expect(h.text?.bracketed?.map((n) => n.kind)).toEqual(['Text', 'Interp']);
    expect(src.slice(h.text!.bracketSpan!.start, h.text!.bracketSpan!.end)).toBe('Go {x}');
    expect(h.divert?.target).toBe('t');
    expect(h.tags.map((t) => t.text)).toEqual(['tag']);
    expect(h.comment?.text).toBe('// c');
    expect(choice('* {unclosed').kind).toBe('Raw');
  });
});
