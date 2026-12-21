import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPatches, computePatches, type Sources } from '../../src/edits';
import { derive } from '../../src/view/derive';

const read = (f: string) => readFileSync(`fixtures/broken/${f}`, 'utf8');
const BROKEN: Sources = {
  ink: read('story.ink'),
  characters: read('characters.json'),
  endings: read('endings.json'),
  intro: null,
};

function applyFix(sources: Sources, rule: string): Sources {
  const d = derive(sources);
  const p = d.problems.find((x) => x.rule === rule && x.quickFixes?.length);
  if (!p) throw new Error(`no ${rule} with a quick fix`);
  const r = computePatches(sources, d.parse.cst, d.analysis.story, p.quickFixes![0]!.op);
  expect(r.patches.length).toBeGreaterThan(0);
  return applyPatches(sources, r.patches);
}

describe('quick fixes on a copy of fixtures/broken', () => {
  it('Put on the message above clears one TAG008 and keeps the tag', () => {
    const count = (s: Sources) => derive(s).problems.filter((p) => p.rule === 'TAG008').length;
    const after = applyFix(BROKEN, 'TAG008');
    expect(after.ink).toContain('From a stranger. # from:zed # unlock:kim\nWait a moment.');
    expect(count(after)).toBe(count(BROKEN) - 1);
  });

  it('Create ending clears TAG006 and keeps the endings.json style', () => {
    const before = derive(BROKEN).problems.filter((p) => p.rule === 'TAG006');
    expect(before.length).toBeGreaterThan(0);
    const out = applyFix(BROKEN, 'TAG006');
    expect(out.ink).toBe(BROKEN.ink);
    expect(out.characters).toBe(BROKEN.characters);
    expect(out.endings).toBe(
      BROKEN.endings.replace(
        '"Sam made it home." }\n}',
        '"Sam made it home." },\n  "lost": { "title": "Lost", "body": "" }\n}',
      ),
    );
    expect(derive(out).problems.filter((p) => p.rule === 'TAG006')).toHaveLength(before.length - 1);
  });

  it('Create character clears that TAG002', () => {
    const before = derive(BROKEN).problems.filter((p) => p.rule === 'TAG002');
    const out = applyFix(BROKEN, 'TAG002');
    expect(out.ink).toBe(BROKEN.ink);
    expect(derive(out).problems.filter((p) => p.rule === 'TAG002').length).toBeLessThan(
      before.length,
    );
  });
});
