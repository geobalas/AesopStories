import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPatches, computePatches, type EditOp, type Sources } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse } from '../../../src/syntax';

const ANNA = readFileSync('fixtures/anna/intro.json', 'utf8');
const INK = '=== a ===\nHi # from:x\n';

/** Applies an op to intro.json; returns the new text and whether anything changed. */
function run(intro: string | null, op: EditOp, ink = INK) {
  const sources: Sources = { ink, characters: '[]', endings: '{}', intro };
  const { cst } = parse(ink);
  const { story } = analyse(cst, ink);
  const r = computePatches(sources, cst, story, op);
  const out = applyPatches(sources, r.patches);
  expect(out.ink).toBe(ink);
  expect(out.characters).toBe('[]');
  expect(out.endings).toBe('{}');
  return { intro: out.intro, changed: r.patches.length > 0 };
}

interface Screen {
  id: string;
  text: string;
}
const doc = (screens: Screen[]) => ({ screens });

/** The four styles every op is checked in. */
const STYLES: Record<string, (o: { screens: Screen[] }) => string> = {
  // anna's style: 2-space, one screen per line
  anna: (o) =>
    o.screens.length === 0
      ? '{\n  "screens": []\n}\n'
      : `{\n  "screens": [\n${o.screens
          .map((s) => `    { "id": ${JSON.stringify(s.id)}, "text": ${JSON.stringify(s.text)} }`)
          .join(',\n')}\n  ]\n}\n`,
  compact: (o) => JSON.stringify(o),
  four: (o) => JSON.stringify(o, null, 4) + '\n',
  crlf: (o) => STYLES.anna!(o).replace(/\n/g, '\r\n'),
};

const ANNA_SCREENS: Screen[] = (JSON.parse(ANNA) as { screens: Screen[] }).screens;

/** Runs `op` on anna's screens in every style and expects `after` in the same style. */
function inAllStyles(op: EditOp, after: Screen[]) {
  for (const [name, fmt] of Object.entries(STYLES)) {
    const r = run(fmt(doc(ANNA_SCREENS)), op);
    expect(r.intro, name).toBe(fmt(doc(after)));
  }
}

const [s1, s2, s3, s4] = ANNA_SCREENS as [Screen, Screen, Screen, Screen];

describe('intro ops on anna (exact output)', () => {
  it('the anna style formatter reproduces the fixture', () => {
    expect(STYLES.anna!(doc(ANNA_SCREENS))).toBe(ANNA);
  });

  it('set text', () => {
    const op: EditOp = { type: 'setIntroText', index: 1, text: 'Noon. "Empty" streets.' };
    inAllStyles(op, [s1, { id: 's2', text: 'Noon. "Empty" streets.' }, s3, s4]);
    expect(run(ANNA, op).intro).toBe(
      ANNA.replace(
        '"By noon the streets were empty. The phone network was the last thing still working."',
        '"Noon. \\"Empty\\" streets."',
      ),
    );
  });

  it('set text to the same text changes nothing', () => {
    expect(run(ANNA, { type: 'setIntroText', index: 0, text: s1.text }).changed).toBe(false);
  });

  it('move to the top keeps every id', () => {
    inAllStyles({ type: 'moveIntroScreen', from: 3, to: 0 }, [s4, s1, s2, s3]);
  });

  it('move down', () => {
    inAllStyles({ type: 'moveIntroScreen', from: 0, to: 2 }, [s2, s3, s1, s4]);
  });

  it('add at the end, with the smallest free id', () => {
    inAllStyles({ type: 'addIntroScreen' }, [s1, s2, s3, s4, { id: 's5', text: '' }]);
  });

  it('add before a screen, and after one (before the next)', () => {
    inAllStyles({ type: 'addIntroScreen', at: 0, text: 'First.' }, [
      { id: 's5', text: 'First.' },
      s1,
      s2,
      s3,
      s4,
    ]);
    inAllStyles({ type: 'addIntroScreen', at: 2 }, [s1, s2, { id: 's5', text: '' }, s3, s4]);
  });

  it('add fills a gap in the ids', () => {
    const fmt = STYLES.anna!;
    const r = run(fmt(doc([s1, s3])), { type: 'addIntroScreen' });
    expect(r.intro).toBe(fmt(doc([s1, s3, { id: 's2', text: '' }])));
  });

  it('delete', () => {
    inAllStyles({ type: 'deleteIntroScreen', index: 1 }, [s1, s3, s4]);
    inAllStyles({ type: 'deleteIntroScreen', index: 3 }, [s1, s2, s3]);
    inAllStyles({ type: 'deleteIntroScreen', index: 0 }, [s2, s3, s4]);
  });

  it('deleting every screen leaves "screens": [] in the file style', () => {
    for (const [name, fmt] of Object.entries(STYLES)) {
      let text: string | null = fmt(doc(ANNA_SCREENS));
      for (let i = 0; i < 4; i++) text = run(text, { type: 'deleteIntroScreen', index: 0 }).intro;
      expect(text, name).toBe(fmt(doc([])));
      expect(run(text, { type: 'deleteIntroScreen', index: 0 }).changed).toBe(false);
    }
  });

  it('adding to an empty list follows the file style', () => {
    const one = [{ id: 's1', text: '' }];
    expect(run(STYLES.anna!(doc([])), { type: 'addIntroScreen' }).intro).toBe(
      STYLES.anna!(doc(one)),
    );
    expect(run(STYLES.crlf!(doc([])), { type: 'addIntroScreen' }).intro).toBe(
      STYLES.crlf!(doc(one)),
    );
    expect(run(STYLES.compact!(doc([])), { type: 'addIntroScreen' }).intro).toBe(
      STYLES.compact!(doc(one)),
    );
    // With no screen to copy, a 4-space file gets one screen per line, 4-space indented.
    expect(run(STYLES.four!(doc([])), { type: 'addIntroScreen' }).intro).toBe(
      '{\n    "screens": [\n        { "id": "s1", "text": "" }\n    ]\n}\n',
    );
  });

  it('out-of-range positions change nothing', () => {
    expect(run(ANNA, { type: 'setIntroText', index: 4, text: 'x' }).changed).toBe(false);
    expect(run(ANNA, { type: 'moveIntroScreen', from: 0, to: 4 }).changed).toBe(false);
    expect(run(ANNA, { type: 'moveIntroScreen', from: 1, to: 1 }).changed).toBe(false);
    expect(run(ANNA, { type: 'addIntroScreen', at: 5 }).changed).toBe(false);
    expect(run(ANNA, { type: 'deleteIntroScreen', index: -1 }).changed).toBe(false);
  });
});

describe('creating intro.json', () => {
  const created = '{\n  "screens": [\n    { "id": "s1", "text": "" }\n  ]\n}\n';

  it('adding a screen to a story without intro.json creates it (2-space, story line endings)', () => {
    expect(run(null, { type: 'addIntroScreen' }).intro).toBe(created);
    const crlfInk = INK.replace(/\n/g, '\r\n');
    expect(run(null, { type: 'addIntroScreen' }, crlfInk).intro).toBe(
      created.replace(/\n/g, '\r\n'),
    );
  });

  it('a blank file is replaced the same way', () => {
    expect(run('  \n', { type: 'addIntroScreen', text: 'Hi' }).intro).toBe(
      created.replace('""', '"Hi"'),
    );
  });

  it('other ops on a missing file change nothing (and never create it)', () => {
    for (const op of [
      { type: 'setIntroText', index: 0, text: 'x' },
      { type: 'moveIntroScreen', from: 0, to: 1 },
      { type: 'deleteIntroScreen', index: 0 },
      { type: 'renewIntroId', index: 0 },
      { type: 'removeIntroUnknownFields' },
      { type: 'addIntroScreen', at: 1 },
    ] satisfies EditOp[]) {
      const r = run(null, op);
      expect(r.changed, op.type).toBe(false);
      expect(r.intro, op.type).toBeNull();
    }
  });
});

describe('unreadable intro.json refuses every op', () => {
  for (const bad of ['{', '[]', '{}', '{"screens":{}}', '{"screens":[{"id":1,"text":"a"}]}']) {
    it(bad, () => {
      for (const op of [
        { type: 'addIntroScreen' },
        { type: 'setIntroText', index: 0, text: 'x' },
        { type: 'deleteIntroScreen', index: 0 },
        { type: 'removeIntroUnknownFields' },
      ] satisfies EditOp[]) {
        expect(run(bad, op).changed, op.type).toBe(false);
      }
    });
  }
});

describe('rule violations stay editable', () => {
  const DUP =
    '{\n  "screens": [\n    { "id": "s1", "text": "" },\n    { "id": "s1", "text": "B" }\n  ]\n}\n';

  it('renew id gives a duplicate the smallest free id', () => {
    expect(run(DUP, { type: 'renewIntroId', index: 1 }).intro).toBe(
      DUP.replace('{ "id": "s1", "text": "B" }', '{ "id": "s2", "text": "B" }'),
    );
    const empty = '{"screens":[{"id":"","text":"a"},{"id":"s1","text":"b"}]}';
    expect(run(empty, { type: 'renewIntroId', index: 0 }).intro).toBe(
      '{"screens":[{"id":"s2","text":"a"},{"id":"s1","text":"b"}]}',
    );
  });

  it('empty text can be set and deleted', () => {
    expect(run(DUP, { type: 'setIntroText', index: 0, text: 'A' }).intro).toBe(
      DUP.replace('"text": ""', '"text": "A"'),
    );
    expect(run(DUP, { type: 'deleteIntroScreen', index: 0 }).intro).toBe(
      DUP.replace('    { "id": "s1", "text": "" },\n', ''),
    );
  });
});

describe('unknown fields', () => {
  const EXTRA =
    '{\n  "title": "Intro",\n  "screens": [\n    { "id": "s1", "text": "A", "note": "keep?" },\n    { "id": "s2", "mood": 3, "text": "B" }\n  ],\n  "music": "rain.mp3"\n}\n';

  it('are kept by every other op', () => {
    const r = run(EXTRA, { type: 'setIntroText', index: 1, text: 'C' });
    expect(r.intro).toBe(EXTRA.replace('"text": "B"', '"text": "C"'));
    const moved = run(EXTRA, { type: 'moveIntroScreen', from: 1, to: 0 }).intro!;
    expect(JSON.parse(moved)).toEqual({
      title: 'Intro',
      screens: [
        { id: 's2', mood: 3, text: 'B' },
        { id: 's1', text: 'A', note: 'keep?' },
      ],
      music: 'rain.mp3',
    });
    const added = run(EXTRA, { type: 'addIntroScreen' }).intro!;
    expect(added).toContain('"music": "rain.mp3"');
    expect(added).toContain('"title": "Intro"');
  });

  it('are removed (all of them, in one step) by the quick fix', () => {
    expect(run(EXTRA, { type: 'removeIntroUnknownFields' }).intro).toBe(
      '{\n  "screens": [\n    { "id": "s1", "text": "A" },\n    { "id": "s2", "text": "B" }\n  ]\n}\n',
    );
    expect(run(ANNA, { type: 'removeIntroUnknownFields' }).changed).toBe(false);
    expect(
      run('{"screens":[{"id":"s1","text":"a","x":1,"y":2}],"z":0}', {
        type: 'removeIntroUnknownFields',
      }).intro,
    ).toBe('{"screens":[{"id":"s1","text":"a"}]}');
  });
});
