import { describe, expect, it } from 'vitest';
import { applyPatches, computePatches, type Sources } from '../../src/edits';
import { starterFiles } from '../../src/format/starter';
import { derive } from '../../src/view/derive';
import { CHARS, ENDS } from './helpers';

const INK = '-> a\n=== a ===\nHi # from:sam\n-> END\n';
const src = (intro: string | null): Sources => ({
  ink: INK,
  characters: CHARS,
  endings: ENDS,
  intro,
});
const introProblems = (intro: string | null) =>
  derive(src(intro)).problems.filter(
    (p) => p.rule.startsWith('INTRO') || (p.rule === 'JSON001' && p.location.file === 'intro'),
  );
const brief = (intro: string | null) =>
  introProblems(intro).map(
    (p) => `${p.rule} ${p.severity} L${p.location.line} #${p.location.screen ?? '-'}`,
  );

/** Applies the first quick fix of the first problem with `rule`. */
function fix(sources: Sources, rule: string): Sources {
  const d = derive(sources);
  const p = d.problems.find((x) => x.rule === rule && x.quickFixes?.length);
  if (!p) throw new Error(`no ${rule} with a quick fix`);
  const r = computePatches(sources, d.parse.cst, d.analysis.story, p.quickFixes![0]!.op);
  expect(r.patches.length).toBeGreaterThan(0);
  return applyPatches(sources, r.patches);
}

const GOOD =
  '{\n  "screens": [\n    { "id": "s1", "text": "One." },\n    { "id": "s2", "text": "Two." }\n  ]\n}\n';

describe('intro validation', () => {
  it('a valid intro has no problems', () => {
    expect(brief(GOOD)).toEqual([]);
  });

  it('INTRO003: missing file, or no screens, with the game message', () => {
    expect(brief(null)).toEqual(['INTRO003 error L1 #-']);
    expect(brief('  \n')).toEqual(['INTRO003 error L1 #-']);
    expect(brief('{\n  "screens": []\n}\n')).toEqual(['INTRO003 error L2 #-']);
    expect(introProblems(null)[0]!.message).toBe('The game needs at least one intro screen.');
    expect(introProblems('{"screens":[]}')[0]!.message).toBe(
      'The game needs at least one intro screen.',
    );
  });

  it('INTRO003 quick fix creates the missing file with one screen, then only INTRO002 is left', () => {
    const out = fix(src(null), 'INTRO003');
    expect(out.intro).toBe('{\n  "screens": [\n    { "id": "s1", "text": "" }\n  ]\n}\n');
    expect(out.ink).toBe(INK);
    expect(brief(out.intro)).toEqual(['INTRO002 error L3 #0']);
    const filled = fix(src('{"screens":[]}'), 'INTRO003');
    expect(filled.intro).toBe('{"screens":[{"id":"s1","text":""}]}');
  });

  it('INTRO001: duplicate or empty ids; the quick fix gives a new id', () => {
    const dup = GOOD.replace('"s2"', '"s1"');
    expect(brief(dup)).toEqual(['INTRO001 error L4 #1']);
    expect(introProblems(dup)[0]!.message).toMatch(/screen 2 has the same id/);
    expect(fix(src(dup), 'INTRO001').intro).toBe(GOOD);
    expect(brief(GOOD.replace('"s1"', '""'))).toEqual(['INTRO001 error L3 #0']);
  });

  it('INTRO002: empty or whitespace-only text; the quick fix deletes the screen', () => {
    const empty = GOOD.replace('"Two."', '"  "');
    expect(brief(empty)).toEqual(['INTRO002 error L4 #1']);
    expect(fix(src(empty), 'INTRO002').intro).toBe(
      '{\n  "screens": [\n    { "id": "s1", "text": "One." }\n  ]\n}\n',
    );
  });

  it('INTRO004: unknown fields, all named; the quick fix removes them', () => {
    const extra =
      '{\n  "title": "x",\n  "screens": [\n    { "id": "s1", "text": "One.", "mood": 1 },\n    { "id": "s2", "text": "Two.", "title": 2 }\n  ]\n}\n';
    expect(brief(extra)).toEqual(['INTRO004 warning L2 #-']);
    expect(introProblems(extra)[0]!.message).toBe('The game ignores these fields: title, mood.');
    expect(fix(src(extra), 'INTRO004').intro).toBe(GOOD);
  });

  it('INTRO005: the starter text, as a warning without a quick fix', () => {
    const starter = starterFiles({ title: 'T', characterName: 'Sam', color: '#112233' });
    const ps = derive(starter).problems.filter((p) => p.severity !== 'info');
    expect(ps.map((p) => p.rule)).toEqual(['INTRO005']);
    expect(ps[0]!.location).toMatchObject({ file: 'intro', screen: 0, line: 3 });
    expect(ps[0]!.quickFixes).toBeUndefined();
  });

  it('JSON001 for unreadable or wrongly shaped intro.json, and no INTRO rules then', () => {
    expect(brief('{ "screens": [')).toEqual(['JSON001 error L1 #-']);
    expect(brief('{"screens":{}}')).toEqual(['JSON001 error L1 #-']);
    expect(brief('{"screens":[{"id":1,"text":""}]}')).toEqual(['JSON001 error L1 #-']);
    expect(introProblems('[]')[0]!.message).toMatch(/^intro\.json can't be used/);
  });

  it('every intro problem points at intro.json', () => {
    for (const t of [null, GOOD.replace('"s2"', '"s1"'), '{"screens":[],"x":1}']) {
      for (const p of introProblems(t)) expect(p.location.file).toBe('intro');
    }
  });
});
