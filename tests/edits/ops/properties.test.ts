/**
 * Generic property checks for the stage 6 ops on real fixtures (CLAUDE.md §8):
 * (a) text outside the patched ranges is unchanged, (b) the result re-parses
 * losslessly, (c) a story that compiled still compiles.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileInk } from '../../../src/compiler/compile';
import {
  applyPatches,
  computePatches,
  plainLineText,
  type EditOp,
  type Sources,
  type TextPatch,
} from '../../../src/edits';
import { analyse, type Item } from '../../../src/semantics';
import { parse, print, walk, type CstNode } from '../../../src/syntax';

function outsideUnchanged(src: string, out: string, patches: TextPatch[]): boolean {
  const sorted = patches.filter((p) => p.file === 'ink').sort((a, b) => a.start - b.start);
  let delta = 0;
  let prevEnd = 0;
  for (const p of sorted) {
    if (src.slice(prevEnd, p.start) !== out.slice(prevEnd + delta, p.start + delta)) return false;
    if (out.slice(p.start + delta, p.start + delta + p.text.length) !== p.text) return false;
    delta += p.text.length - (p.end - p.start);
    prevEnd = p.end;
  }
  return src.slice(prevEnd) === out.slice(prevEnd + delta);
}

function messages(items: Item[], out: Item[] = []): Item[] {
  for (const it of items) {
    if (it.t === 'message') out.push(it);
    if (it.t === 'choice') messages(it.body, out);
    if (it.t === 'cond') it.branches.forEach((b) => messages(b.body, out));
  }
  return out;
}

const opsFor = (id: number, node: CstNode, tagIds: number[]): EditOp[] => {
  const plain = plainLineText(node) ?? '';
  return [
    { type: 'setMessageText', cstId: id, text: 'Edited # text {x}' },
    { type: 'setSender', cstId: id, contact: 'someone_else' },
    { type: 'addTag', cstId: id, body: 'delay:5m' },
    { type: 'addTag', cstId: id, body: 'busy:someone_else:out:10m' },
    ...tagIds.map((t): EditOp => ({ type: 'removeTag', cstId: t })),
    {
      type: 'addItem',
      at: { cstId: id, where: 'after' },
      item: { kind: 'message', text: 'New * line', from: 'x' },
    },
    {
      type: 'addItem',
      at: { cstId: id, where: 'before' },
      item: { kind: 'tags', tags: ['delay:1m'] },
    },
    { type: 'deleteItem', cstId: id },
    { type: 'moveItem', cstId: id, dir: -1 },
    { type: 'moveItem', cstId: id, dir: 1 },
    { type: 'splitMessage', cstId: id, at: Math.floor(plain.length / 2) },
    { type: 'mergeMessage', cstId: id },
  ];
};

describe.each(['anna', 'two-characters'])('op properties on %s', (name) => {
  const src = readFileSync(`fixtures/${name}/story.ink`, 'utf8');
  const sources: Sources = { ink: src, characters: '', endings: '' };
  const { cst } = parse(src);
  const { story } = analyse(cst, src);
  const nodes = new Map<number, CstNode>();
  walk(cst, (n) => void nodes.set(n.id, n));
  const all = story.knots.flatMap((k) => [
    ...messages(k.body),
    ...k.stitches.flatMap((s) => messages(s.body)),
  ]);
  const step = Math.max(1, Math.floor(all.length / 25));
  const sample = all.filter((_, i) => i % step === 0);

  it('compiles to start with', () => {
    expect(compileInk(src).messages.filter((m) => m.severity === 'error')).toEqual([]);
  });

  it(`every op keeps other text, re-parses and still compiles (${sample.length} messages)`, () => {
    let applied = 0;
    for (const m of sample) {
      if (m.t !== 'message') continue;
      const node = nodes.get(m.cstId)!;
      for (const op of opsFor(
        m.cstId,
        node,
        m.tags.filter((t) => t.name !== 'from').map((t) => t.cstId),
      )) {
        const { patches } = computePatches(sources, cst, story, op);
        if (patches.length === 0) continue;
        applied++;
        const out = applyPatches(sources, patches).ink;
        const where = `${op.type} on line "${src.slice(node.span.start, node.span.end).trim()}"`;
        expect(outsideUnchanged(src, out, patches), where).toBe(true);
        expect(print(parse(out).cst), where).toBe(out);
        const errors = compileInk(out).messages.filter((x) => x.severity === 'error');
        expect(
          errors.map((e) => e.raw),
          where,
        ).toEqual([]);
      }
    }
    expect(applied).toBeGreaterThan(sample.length * 5);
  }, 60_000);
});
