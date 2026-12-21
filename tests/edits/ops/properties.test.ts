/**
 * Generic property checks for the edit ops on real fixtures (CLAUDE.md §8):
 * (a) text outside the patched ranges is unchanged, (b) the result re-parses
 * losslessly, (c) a story that compiled still compiles.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compileInk } from '../../../src/compiler/compile';
import {
  applyPatches,
  computePatches,
  EditContext,
  knotRefs,
  plainLineText,
  sceneText,
  type EditOp,
  type Sources,
  type TextPatch,
} from '../../../src/edits';
import { analyse, type Item } from '../../../src/semantics';
import { parseCharacters, parseEndings, parseIntro } from '../../../src/format';
import { validate } from '../../../src/validation';
import { parse, print, walk, type CstNode } from '../../../src/syntax';

function outsideUnchanged(
  src: string,
  out: string,
  patches: TextPatch[],
  file: TextPatch['file'] = 'ink',
): boolean {
  const sorted = patches.filter((p) => p.file === file).sort((a, b) => a.start - b.start);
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
  const sources: Sources = { ink: src, characters: '', endings: '', intro: null };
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

function choices(items: Item[], out: Extract<Item, { t: 'choice' }>[] = []) {
  for (const it of items) {
    if (it.t === 'choice') {
      out.push(it);
      choices(it.body, out);
    }
    if (it.t === 'cond') it.branches.forEach((b) => choices(b.body, out));
  }
  return out;
}

describe.each(['anna', 'two-characters'])('reply and scene op properties on %s', (name) => {
  const src = readFileSync(`fixtures/${name}/story.ink`, 'utf8');
  const sources: Sources = { ink: src, characters: '', endings: '', intro: null };
  const { cst } = parse(src);
  const { story } = analyse(cst, src);
  const knots = story.knots.map((k) => k.name);
  const all = story.knots.flatMap((k) => [
    ...choices(k.body),
    ...k.stitches.flatMap((s) => choices(s.body)),
  ]);
  const step = Math.max(1, Math.floor(all.length / 20));
  const sample = all.filter((_, i) => i % step === 0);
  const ctx = new EditContext(src, cst, story);

  const check = (op: EditOp, where: string, compiles = true) => {
    const { patches } = computePatches(sources, cst, story, op);
    if (patches.length === 0) return false;
    const out = applyPatches(sources, patches).ink;
    expect(outsideUnchanged(src, out, patches), where).toBe(true);
    expect(print(parse(out).cst), where).toBe(out);
    if (compiles) {
      const errors = compileInk(out).messages.filter((x) => x.severity === 'error');
      expect(
        errors.map((e) => e.raw),
        where,
      ).toEqual([]);
    }
    return true;
  };

  it(`reply ops keep other text, re-parse and still compile (${sample.length} replies)`, () => {
    let applied = 0;
    for (const c of sample) {
      const ops: EditOp[] = [
        { type: 'setReplyLabel', cstId: c.cstId, text: 'New [label] # x' },
        { type: 'toggleSticky', cstId: c.cstId },
        { type: 'setReplyCondition', cstId: c.cstId, condition: 'true' },
        { type: 'setReplyCondition', cstId: c.cstId, condition: '' },
        { type: 'setTarget', cstId: c.cstId, target: knots[0]! },
        { type: 'setTarget', cstId: c.cstId, target: 'END' },
        { type: 'clearTarget', cstId: c.cstId },
        {
          type: 'addReply',
          at: { cstId: c.cstId, where: 'after' },
          reply: { label: 'Extra', target: 'END' },
        },
        { type: 'addReply', at: { cstId: c.cstId, where: 'before' }, reply: { label: 'First' } },
        {
          type: 'addItem',
          at: { container: c.cstId, where: 'start' },
          item: { kind: 'message', text: 'Inline reply', from: 'x' },
        },
        { type: 'moveItem', cstId: c.cstId, dir: -1 },
        { type: 'moveItem', cstId: c.cstId, dir: 1 },
        { type: 'addRejoin', after: c.cstId },
        ...(c.labelName ? [] : [{ type: 'deleteItem', cstId: c.cstId } as EditOp]),
      ];
      for (const op of ops) if (check(op, `${op.type} on reply "${c.label}"`)) applied++;
    }
    expect(applied).toBeGreaterThan(sample.length * 8);
  }, 60_000);

  it(`scene ops keep other text, re-parse and still compile (${knots.length} scenes)`, () => {
    let applied = 0;
    for (const k of knots) {
      const visitRefs = knotRefs(ctx, k).some((r) => r.kind === 'expr' && r.inKnot !== k);
      const ops: Array<[EditOp, boolean]> = [
        [{ type: 'renameScene', from: k, to: `${k}_renamed` }, true],
        [{ type: 'duplicateScene', name: k, newName: `${k}_copy` }, true],
        [{ type: 'createScene', name: `${k}_next`, after: k }, true],
        // Visit counts in conditions aren't removed by force delete (they're reported).
        [{ type: 'deleteScene', name: k, force: true }, !visitRefs],
      ];
      for (const [op, compiles] of ops) if (check(op, `${op.type} on ${k}`, compiles)) applied++;
    }
    expect(applied).toBe(knots.length * 4);
  }, 120_000);
});

describe.each(['anna', 'two-characters'])(
  'condition, story fact and cycle op properties on %s',
  (name) => {
    const src = readFileSync(`fixtures/${name}/story.ink`, 'utf8');
    const sources: Sources = { ink: src, characters: '', endings: '', intro: null };
    const { cst } = parse(src);
    const { story, symbols } = analyse(cst, src);
    const blocks: CstNode[] = [];
    const seqs: CstNode[] = [];
    walk(cst, (n) => {
      if (n.kind === 'CondBlock') blocks.push(n);
      if (n.kind === 'Sequence') seqs.push(n);
    });
    const items = story.knots.flatMap((k) => messages(k.body));

    const check = (op: EditOp, where: string) => {
      const { patches } = computePatches(sources, cst, story, op);
      if (patches.length === 0) return false;
      const out = applyPatches(sources, patches).ink;
      expect(outsideUnchanged(src, out, patches), where).toBe(true);
      expect(print(parse(out).cst), where).toBe(out);
      const errors = compileInk(out).messages.filter((x) => x.severity === 'error');
      expect(
        errors.map((e) => e.raw),
        where,
      ).toEqual([]);
      return true;
    };

    it(`condition-block ops (${blocks.length} blocks)`, () => {
      let applied = 0;
      for (const b of blocks) {
        if (b.kind !== 'CondBlock') continue;
        const ops: EditOp[] = [
          { type: 'addBranch', block: b.id, branch: { condition: 'true' } },
          { type: 'addBranch', block: b.id, branch: { else: true } },
          { type: 'convertToVisit', block: b.id },
          { type: 'unwrapCondition', block: b.id, keep: 0 },
          ...b.branches.flatMap((br): EditOp[] => [
            { type: 'setBranchCondition', cstId: br.id, condition: 'not false' },
            { type: 'removeBranch', cstId: br.id },
            { type: 'moveBranch', cstId: br.id, dir: -1 },
            { type: 'moveBranch', cstId: br.id, dir: 1 },
          ]),
        ];
        for (const op of ops) if (check(op, `${op.type} on block at ${b.span.start}`)) applied++;
      }
      expect(applied).toBeGreaterThan(blocks.length * 3);
    }, 60_000);

    it('wrapping items in a condition and adding condition / fact items', () => {
      let applied = 0;
      const firstVar = [...symbols.vars.keys()][0] ?? 'x';
      for (const m of items.filter((_, i) => i % 3 === 0)) {
        const ops: EditOp[] = [
          { type: 'wrapInCondition', from: m.cstId, to: m.cstId, condition: 'true' },
          {
            type: 'addItem',
            at: { cstId: m.cstId, where: 'after' },
            item: { kind: 'condition', condition: 'true', text: 'Maybe.', from: 'x' },
          },
          {
            type: 'addItem',
            at: { cstId: m.cstId, where: 'after' },
            item: { kind: 'set', name: firstVar, value: 'true' },
          },
        ];
        for (const op of ops) if (check(op, `${op.type} at ${m.cstId}`)) applied++;
      }
      expect(applied).toBeGreaterThan(5);
    }, 60_000);

    it('story fact ops on every fact', () => {
      for (const v of symbols.vars.keys()) {
        expect(check({ type: 'renameVar', from: v, to: `${v}_renamed` }, `rename ${v}`)).toBe(true);
        check({ type: 'setVarDefault', name: v, value: '0' }, `default ${v}`);
      }
      check({ type: 'addVar', name: 'brand_new_fact', value: 'false' }, 'addVar');
    }, 60_000);

    it('variant edits on every plain sequence', () => {
      for (const s of seqs) {
        check({ type: 'setVariants', cstId: s.id, variants: ['One: a|b', 'Two'] }, `seq ${s.id}`);
        check(
          { type: 'setVariants', cstId: s.id, variants: ['x'], seqType: 'once' },
          `seq ${s.id}`,
        );
      }
    }, 60_000);

    it('replacing each scene with its own text changes nothing; with other text, only it', () => {
      for (const k of story.knots) {
        const ctx = new EditContext(src, cst, story);
        expect(
          computePatches(sources, cst, story, {
            type: 'replaceSceneText',
            name: k.name,
            text: sceneText(ctx, k.name)!,
          }).patches,
        ).toEqual([]);
        check(
          {
            type: 'replaceSceneText',
            name: k.name,
            text: `=== ${k.name} ===\nReplaced. # from:x\n-> END\n`,
          },
          `replace ${k.name}`,
        );
      }
    }, 60_000);
  },
);

describe.each(['anna', 'two-characters'])(
  'character, ending and start-scene op properties on %s',
  (name) => {
    const read = (f: string) => readFileSync(`fixtures/${name}/${f}`, 'utf8');
    const sources: Sources = {
      ink: read('story.ink'),
      characters: read('characters.json'),
      endings: read('endings.json'),
      intro: read('intro.json'),
    };
    const { cst } = parse(sources.ink);
    const { story } = analyse(cst, sources.ink);
    const chars = parseCharacters(sources.characters);
    const ends = parseEndings(sources.endings);
    if (!chars.ok || !ends.ok) throw new Error('fixture JSON');
    const ids = chars.value.map((c) => c.id);
    const endingIds = Object.keys(ends.value);

    it('every result parses, compiles, keeps valid JSON and validates as before', () => {
      const ops: EditOp[] = [
        { type: 'addCharacter', id: 'zed' },
        { type: 'newCharacter', id: 'zed', startScene: true },
        { type: 'addEnding', id: 'zed_end' },
        ...ids.flatMap((id, i): EditOp[] => [
          { type: 'setCharacterField', id, field: 'name', value: 'Renamed' },
          { type: 'setCharacterField', id, field: 'avatarColor', value: '#000000' },
          { type: 'moveCharacter', id, to: ids.length - 1 - i },
          { type: 'changeCharacterId', from: id, to: `${id}_x` },
          { type: 'setRoot', contact: id, knot: story.knots[0]!.name },
          { type: 'setRoot', contact: id },
        ]),
        ...endingIds.flatMap((id): EditOp[] => [
          { type: 'setEndingField', id, field: 'title', value: 'T' },
          { type: 'setEndingField', id, field: 'body', value: 'a\n\nb' },
          { type: 'renameEnding', from: id, to: `${id}_x` },
        ]),
      ];
      let applied = 0;
      const problems = (x: Sources) => {
        const p = parse(x.ink);
        const c = parseCharacters(x.characters);
        return validate({
          src: x.ink,
          doc: p.cst,
          diagnostics: p.diagnostics,
          analysis: analyse(p.cst, x.ink, { characters: c.ok ? c.value : [] }),
          characters: c,
          charactersText: x.characters,
          endings: parseEndings(x.endings),
          endingsText: x.endings,
          intro: parseIntro(x.intro),
          introText: x.intro,
        }).filter((q) => q.severity !== 'info').length;
      };
      const before = problems(sources);
      for (const op of ops) {
        const { patches } = computePatches(sources, cst, story, op);
        if (patches.length === 0) {
          // Only a no-op move, or clearing a start scene without a @root line, changes nothing.
          expect(['moveCharacter', 'setRoot'], JSON.stringify(op)).toContain(op.type);
          continue;
        }
        applied++;
        const out = applyPatches(sources, patches);
        for (const f of ['ink', 'characters', 'endings'] as const)
          expect(outsideUnchanged(sources[f], out[f], patches, f), `${op.type} ${f}`).toBe(true);
        expect(print(parse(out.ink).cst)).toBe(out.ink);
        expect(parseCharacters(out.characters).ok, op.type).toBe(true);
        expect(parseEndings(out.endings).ok, op.type).toBe(true);
        expect(
          compileInk(out.ink).messages.filter((x) => x.severity === 'error'),
          op.type,
        ).toEqual([]);
        if (
          op.type === 'changeCharacterId' ||
          op.type === 'renameEnding' ||
          op.type === 'moveCharacter'
        )
          expect(problems(out), op.type).toBe(before);
      }
      expect(applied).toBeGreaterThanOrEqual(ops.length - 2 * ids.length);
    }, 60_000);
  },
);

describe.each(['anna', 'two-characters'])(
  'ending placement on every reply and go-to line of %s',
  (name) => {
    const read = (f: string) => readFileSync(`fixtures/${name}/${f}`, 'utf8');
    const sources: Sources = {
      ink: read('story.ink'),
      characters: read('characters.json'),
      endings: read('endings.json'),
      intro: read('intro.json'),
    };
    const { cst } = parse(sources.ink);
    const { story } = analyse(cst, sources.ink);
    const ends = parseEndings(sources.endings);
    if (!ends.ok) throw new Error('fixture JSON');
    const ending = Object.keys(ends.value)[0]!;

    it('ends the story with an ending: compiles, no FLOW004, and the ending is there', () => {
      const targets: number[] = [];
      walk(cst, (n) => {
        if (n.kind === 'Choice' || (n.kind === 'DivertLine' && n.target !== 'END'))
          targets.push(n.id);
      });
      let applied = 0;
      for (const id of targets) {
        const { patches } = computePatches(sources, cst, story, {
          type: 'setEnding',
          cstId: id,
          id: ending,
        });
        if (patches.length === 0) continue; // e.g. a reply with nested replies
        applied++;
        const out = applyPatches(sources, patches);
        expect(outsideUnchanged(sources.ink, out.ink, patches)).toBe(true);
        expect(print(parse(out.ink).cst)).toBe(out.ink);
        expect(out.ink.split(`ending:${ending}`).length).toBe(
          sources.ink.split(`ending:${ending}`).length + 1,
        );
        expect(compileInk(out.ink).messages.filter((x) => x.severity === 'error')).toEqual([]);
        const p = parse(out.ink);
        const flow4 = validate({
          src: out.ink,
          doc: p.cst,
          diagnostics: p.diagnostics,
          analysis: analyse(p.cst, out.ink),
          characters: parseCharacters(out.characters),
          charactersText: out.characters,
          endings: parseEndings(out.endings),
          endingsText: out.endings,
          intro: parseIntro(out.intro),
          introText: out.intro,
        }).filter((q) => q.rule === 'FLOW004');
        expect(flow4, String(id)).toEqual([]);
      }
      expect(applied).toBeGreaterThan(targets.length / 2);
    }, 120_000);
  },
);
