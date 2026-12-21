import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyPatches,
  computePatches,
  type CardMove,
  type EditOp,
  type Sources,
} from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { LAYOUT_HEADER, parse } from '../../../src/syntax';

const H = LAYOUT_HEADER;

function run(ink: string, op: EditOp): string {
  const sources: Sources = { ink, characters: '', endings: '', intro: null };
  const { cst } = parse(ink);
  const { story } = analyse(cst, ink);
  return applyPatches(sources, computePatches(sources, cst, story, op).patches).ink;
}
const move = (...moves: CardMove[]): EditOp => ({ type: 'moveCards', moves });
const changedLines = (a: string, b: string) => {
  const x = a.split('\n');
  const y = b.split('\n');
  return { removed: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) };
};

const KNOTS = '=== a ===\nA\n=== b ===\nB\n=== c ===\nC\n';

describe('moveCards: appending the block', () => {
  it('appends after one blank line, in knot source order', () => {
    expect(run(KNOTS, move({ knot: 'c', x: 5, y: 6 }, { knot: 'a', x: 1.4, y: -2.6 }))).toBe(
      `${KNOTS}\n${H}\n// @layout v1\n// @pos a 1 -3\n// @pos c 5 6\n`,
    );
  });

  it('keeps a missing final newline missing', () => {
    expect(run('=== a ===\nA', move({ knot: 'a', x: 0, y: 0 }))).toBe(
      `=== a ===\nA\n\n${H}\n// @layout v1\n// @pos a 0 0`,
    );
  });

  it('does not add a second blank line, and uses CRLF in CRLF files', () => {
    expect(run('=== a ===\r\nA\r\n\r\n', move({ knot: 'a', x: 0, y: 0 }))).toBe(
      `=== a ===\r\nA\r\n\r\n${H}\r\n// @layout v1\r\n// @pos a 0 0\r\n`,
    );
  });

  it('ignores unknown knots, and does nothing without moves', () => {
    expect(run(KNOTS, move({ knot: 'nope', x: 1, y: 1 }))).toBe(KNOTS);
    expect(run(KNOTS, move())).toBe(KNOTS);
  });
});

describe('moveCards: an existing block', () => {
  const block = `${H}\n// @layout v1\n// @root x a\n// @pos a 0 0\n// @future thing\n// @pos c 10 10\n`;
  const src = `${KNOTS}\n${block}`;

  it('rewrites only the moved line', () => {
    const out = run(src, move({ knot: 'c', x: 99, y: -1 }));
    expect(changedLines(src, out)).toEqual({
      removed: ['// @pos c 10 10'],
      added: ['// @pos c 99 -1'],
    });
  });

  it('returns the source unchanged when the position is the same', () => {
    expect(run(src, move({ knot: 'a', x: 0, y: 0 }))).toBe(src);
  });

  it('inserts new lines in knot order and keeps unknown lines', () => {
    expect(run(src, move({ knot: 'b', x: 3, y: 4 }))).toBe(
      `${KNOTS}\n${H}\n// @layout v1\n// @root x a\n// @pos a 0 0\n// @future thing\n// @pos b 3 4\n// @pos c 10 10\n`,
    );
  });

  it('inserts after @root, @layout or the header when there are no @pos lines', () => {
    expect(
      run(`${KNOTS}${H}\n// @layout v1\n// @root x a\n// note\n`, move({ knot: 'a', x: 1, y: 2 })),
    ).toBe(`${KNOTS}${H}\n// @layout v1\n// @root x a\n// @pos a 1 2\n// note\n`);
    expect(run(`${KNOTS}${H}\n`, move({ knot: 'b', x: 1, y: 2 }, { knot: 'a', x: 0, y: 0 }))).toBe(
      `${KNOTS}${H}\n// @pos a 0 0\n// @pos b 1 2\n`,
    );
  });

  it('handles a last line without a terminator', () => {
    const s = `${KNOTS}${H}\r\n// @pos a 0 0`;
    expect(run(s, move({ knot: 'a', x: 7, y: 7 }))).toBe(`${KNOTS}${H}\r\n// @pos a 7 7`);
    expect(run(s, move({ knot: 'c', x: 1, y: 1 }, { knot: 'b', x: 2, y: 2 }))).toBe(
      `${KNOTS}${H}\r\n// @pos a 0 0\n// @pos b 2 2\n// @pos c 1 1`,
    );
  });

  it('updates the first of duplicate @pos lines and keeps orphaned ones', () => {
    const s = `${KNOTS}${H}\n// @pos gone 1 1\n// @pos a 0 0\n// @pos a 5 5\n`;
    expect(run(s, move({ knot: 'a', x: 2, y: 2 }))).toBe(
      `${KNOTS}${H}\n// @pos gone 1 1\n// @pos a 2 2\n// @pos a 5 5\n`,
    );
  });
});

describe('tidyUp', () => {
  it('rewrites every position', () => {
    const src = `${KNOTS}\n${H}\n// @layout v1\n// @pos a 0 0\n`;
    const out = run(src, {
      type: 'tidyUp',
      positions: [
        { knot: 'a', x: 1, y: 1 },
        { knot: 'b', x: 2, y: 2 },
        { knot: 'c', x: 3, y: 3 },
      ],
    });
    expect(out).toBe(
      `${KNOTS}\n${H}\n// @layout v1\n// @pos a 1 1\n// @pos b 2 2\n// @pos c 3 3\n`,
    );
  });
});

describe('fixtures', () => {
  it('anna: the first move appends a block; the next changes exactly one line', () => {
    const src = readFileSync('fixtures/anna/story.ink', 'utf8');
    const first = run(src, move({ knot: 'hub', x: 400, y: 100 }, { knot: 'start', x: 0, y: 0 }));
    expect(first.startsWith(src)).toBe(true);
    expect(first.slice(src.length)).toBe(
      `\n${H}\n// @layout v1\n// @pos start 0 0\n// @pos hub 400 100\n`,
    );
    expect(parse(first).cst.layout).toBeDefined();
    const second = run(first, move({ knot: 'hub', x: 410, y: 90 }));
    expect(changedLines(first, second)).toEqual({
      removed: ['// @pos hub 400 100'],
      added: ['// @pos hub 410 90'],
    });
  });

  it('two-characters: moving a saved card changes one line', () => {
    const src = readFileSync('fixtures/two-characters/story.ink', 'utf8');
    const out = run(src, move({ knot: 'anna_wait', x: 350, y: 60 }));
    expect(changedLines(src, out)).toEqual({
      removed: ['// @pos anna_wait 340 40'],
      added: ['// @pos anna_wait 350 60'],
    });
  });
});

describe('moveCards with pins', () => {
  it('saves pinned cards too, with the moved card winning', () => {
    const op: EditOp = {
      type: 'moveCards',
      moves: [{ knot: 'b', x: 9, y: 9 }],
      pin: [
        { knot: 'a', x: 1, y: 1 },
        { knot: 'b', x: 2, y: 2 },
      ],
    };
    expect(run(KNOTS, op)).toBe(`${KNOTS}\n${H}\n// @layout v1\n// @pos a 1 1\n// @pos b 9 9\n`);
  });
});

describe('removeLayoutLines', () => {
  const ids = (ink: string, pred: (text: string) => boolean) =>
    parse(ink)
      .cst.layout!.entries.filter((e) => pred(e.text))
      .map((e) => e.id);
  const remove = (ink: string, pred: (text: string) => boolean) =>
    run(ink, { type: 'removeLayoutLines', cstIds: ids(ink, pred) });

  it('deletes whole lines and keeps the rest', () => {
    const s = `${KNOTS}${H}\n// @pos gone 1 1\n// @pos a 0 0\n// @pos old 2 2\n`;
    expect(remove(s, (t) => t.includes('gone') || t.includes('old'))).toBe(
      `${KNOTS}${H}\n// @pos a 0 0\n`,
    );
  });

  it('handles adjacent lines and a last line without a terminator, and never deletes the header', () => {
    const s = `${KNOTS}${H}\r\n// @pos a 0 0\r\n// @pos x 1 1\r\n// @pos y 2 2`;
    expect(remove(s, (t) => / [xy] /.test(t) || t.startsWith(H))).toBe(
      `${KNOTS}${H}\r\n// @pos a 0 0`,
    );
  });
});
