import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyPatches,
  computePatches,
  slugify,
  uniqueName,
  type EditOp,
  type Sources,
} from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse } from '../../../src/syntax';
import { derive } from '../../../src/view/derive';
import { compileInk } from '../../../src/compiler/compile';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);

const H = `VAR hub_visits = 0
-> start

=== start ===
Welcome to the hub. # from:sam
* [Go to hub] -> hub
* {hub > 1} [Back] -> hub.inner
// hub is mentioned in this comment
~ hub_visits = hub_visits + 1
{hub: Seen the hub before.|First time.} # from:sam
-> hub

=== hub ===
"hub" says the sign, about {hub} times. # from:sam
- (hub) A label named hub.
{
- hub_visits > 2 and hub:
    -> hub
- else:
    -> start
}
= inner
-> DONE

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @root sam start
// @pos start 0 0
// @pos hub 340 0
`;

describe('renameScene', () => {
  it('changes only real references: diverts, visit counts and layout lines', () => {
    const out = run(H, () => ({ type: 'renameScene', from: 'hub', to: 'crossroads' })).ink;
    expect(out).toBe(`VAR hub_visits = 0
-> start

=== start ===
Welcome to the hub. # from:sam
* [Go to hub] -> crossroads
* {crossroads > 1} [Back] -> crossroads.inner
// hub is mentioned in this comment
~ hub_visits = hub_visits + 1
{crossroads: Seen the hub before.|First time.} # from:sam
-> crossroads

=== crossroads ===
"hub" says the sign, about {hub} times. # from:sam
- (hub) A label named hub.
{
- hub_visits > 2 and hub:
    -> hub
- else:
    -> start
}
= inner
-> DONE

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @root sam start
// @pos start 0 0
// @pos crossroads 340 0
`);
  });

  it('renames a root and works in every file style', () => {
    expectAllStyles(
      H,
      () => ({ type: 'renameScene', from: 'start', to: 'begin' }),
      H.replace('-> start\n\n=== start ===', '-> begin\n\n=== begin ===')
        .replace('    -> start', '    -> begin')
        .replace('@root sam start', '@root sam begin')
        .replace('@pos start 0 0', '@pos begin 0 0'),
      eq,
    );
  });

  it('refuses names that are taken or not valid', () => {
    for (const to of ['start', 'hub_visits', '2nd', 'two words', 'hub']) {
      expect(run(H, () => ({ type: 'renameScene', from: 'hub', to })).changed).toBe(false);
    }
  });

  it('renames anna’s hub and the story still compiles', () => {
    const anna = readFileSync('fixtures/anna/story.ink', 'utf8');
    const out = run(anna, () => ({ type: 'renameScene', from: 'hub', to: 'crossroads' })).ink;
    expect(out).not.toMatch(/-> hub\b/);
    expect(compileInk(out).messages.filter((m) => m.severity === 'error')).toEqual([]);
  });
});

describe('deleteScene', () => {
  const D = `-> a
=== a ===
Hi. # from:sam
* [b] -> b
* [c] -> c
// about b
=== b ===
Bee. # from:sam
-> b

=== c ===
{
- x:
    -> b
- else:
    -> END
}
// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @pos a 0 0
// @pos b 300 0
`;

  it('is refused while other scenes go to it', () => {
    expect(run(D, () => ({ type: 'deleteScene', name: 'b' })).changed).toBe(false);
  });

  it('deletes a scene nobody goes to, with its layout line, keeping comments before others', () => {
    const s = D.replace('* [b] -> b\n', '').replace('    -> b', '    -> END');
    expect(run(s, () => ({ type: 'deleteScene', name: 'b' })).ink).toBe(
      s.replace('=== b ===\nBee. # from:sam\n-> b\n\n', '').replace('// @pos b 300 0\n', ''),
    );
  });

  it('force clears every divert into it (a branch’s only line goes to END)', () => {
    expect(run(D, () => ({ type: 'deleteScene', name: 'b', force: true })).ink).toBe(`-> a
=== a ===
Hi. # from:sam
* [b]
* [c] -> c
// about b
=== c ===
{
- x:
    -> END
- else:
    -> END
}
// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @pos a 0 0
`);
  });
});

describe('createScene', () => {
  const C = `-> a
=== a ===
Hi. # from:sam
* [Go on]
* [Stop] -> END

=== b ===
-> END
`;

  it('inserts `=== name ===` and `-> END` after the source scene', () => {
    expectAllStyles(
      C,
      () => ({ type: 'createScene', name: 'fresh', after: 'a' }),
      C.replace('* [Stop] -> END\n', '* [Stop] -> END\n\n=== fresh ===\n-> END\n'),
      eq,
    );
    expect(run(C, () => ({ type: 'createScene', name: 'fresh' })).ink).toBe(
      C + '\n=== fresh ===\n-> END\n',
    );
    expect(run(C.trimEnd(), () => ({ type: 'createScene', name: 'fresh' })).ink).toBe(
      C.trimEnd() + '\n\n=== fresh ===\n-> END',
    );
  });

  it('from a drag: wires the reply and saves the drop position', () => {
    const r = run(C, (f) => ({
      type: 'createScene',
      name: 'go_on',
      after: 'a',
      wire: f.item('* [Go on]'),
      pos: { x: 412.6, y: 80 },
    }));
    expect(r.ink).toBe(`-> a
=== a ===
Hi. # from:sam
* [Go on] -> go_on
* [Stop] -> END

=== go_on ===
-> END

=== b ===
-> END

// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @pos go_on 413 80
`);
    expect(r.selectedLine).toBe('=== go_on ===');
  });

  it('from a drag: pins the cards that had no position, in scene order', () => {
    const r = run(C, (f) => ({
      type: 'createScene',
      name: 'go_on',
      after: 'a',
      wire: f.item('* [Go on]'),
      pos: { x: 400, y: 80 },
      pin: [
        { knot: 'b', x: 0, y: 200 },
        { knot: 'a', x: 0, y: 0 },
      ],
    }));
    expect(r.ink.slice(r.ink.indexOf('// @layout'))).toBe(`// @layout v1
// @pos a 0 0
// @pos go_on 400 80
// @pos b 0 200
`);
  });

  it('goes before the layout block when there is no source scene, and refuses taken names', () => {
    const withLayout =
      C + '\n// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n';
    expect(run(withLayout, () => ({ type: 'createScene', name: 'z' })).ink).toBe(
      C +
        '\n=== z ===\n-> END\n\n// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n',
    );
    expect(run(C, () => ({ type: 'createScene', name: 'b' })).changed).toBe(false);
  });
});

describe('duplicateScene', () => {
  it('copies the scene’s own lines after it, under the new name', () => {
    const s = '=== a ===\nHi. # from:sam\n-> a\n// next\n=== b ===\n-> END\n';
    expectAllStyles(
      s,
      () => ({ type: 'duplicateScene', name: 'a', newName: 'a_2' }),
      '=== a ===\nHi. # from:sam\n-> a\n\n=== a_2 ===\nHi. # from:sam\n-> a\n\n// next\n=== b ===\n-> END\n',
      eq,
    );
  });
});

describe('names', () => {
  it('slugs and unique names', () => {
    expect(slugify('Go to the Roof!')).toBe('go_to_the_roof');
    expect(slugify('Café déjà vu')).toBe('cafe_deja_vu');
    expect(slugify('2 doors')).toBe('scene_2_doors');
    expect(slugify('!!!')).toBe('scene');
    expect(uniqueName('hub', new Set(['hub', 'hub_2']))).toBe('hub_3');
  });
});

describe('quick fixes in fixtures/broken', () => {
  const dir = 'fixtures/broken/';
  const sources: Sources = {
    ink: readFileSync(dir + 'story.ink', 'utf8'),
    characters: readFileSync(dir + 'characters.json', 'utf8'),
    endings: readFileSync(dir + 'endings.json', 'utf8'),
    intro: null,
  };
  const fixFor = (s: Sources, rule: string) =>
    derive(s).problems.find((p) => p.rule === rule && p.quickFixes?.length)?.quickFixes?.[0];
  const apply = (s: Sources, op: EditOp) => {
    const { cst } = parse(s.ink);
    const { story } = analyse(cst, s.ink);
    return applyPatches(s, computePatches(s, cst, story, op).patches);
  };

  it('Create scene clears FLOW001 for nowhere', () => {
    const fix = fixFor(sources, 'FLOW001')!;
    expect(fix.label).toBe('Create scene');
    const out = apply(sources, fix.op);
    expect(out.ink).toBe(
      sources.ink.replace(
        '+ [Kim] -> kim_chat\n',
        '+ [Kim] -> kim_chat\n\n=== nowhere ===\n-> END\n',
      ),
    );
    expect(derive(out).problems.filter((p) => p.rule === 'FLOW001')).toEqual([]);
  });

  it('Create character clears TAG002 for zed', () => {
    const fix = fixFor(sources, 'TAG002')!;
    expect(fix.label).toBe('Create character');
    const out = apply(sources, fix.op);
    expect(out.characters).toBe(
      sources.characters.replace(
        '"startsUnlocked": false }\n]',
        '"startsUnlocked": false },\n  { "id": "zed", "name": "Zed", "avatarColor": "#6B7A3A", "startsUnlocked": false }\n]',
      ),
    );
    expect(derive(out).problems.filter((p) => p.rule === 'TAG002')).toEqual([]);
  });
});

describe('replaceSceneText (raw Ink editor)', () => {
  const T = '-> a\n=== a ===\nHi. # from:sam\n-> b\n\n// about b\n=== b ===\n-> END\n';

  it('replaces only the scene own lines, in the file line endings', () => {
    const r = run(T, () => ({
      type: 'replaceSceneText',
      name: 'a',
      text: '=== a ===\nHello. # from:sam\n-> END',
    }));
    expect(r.ink).toBe(
      '-> a\n=== a ===\nHello. # from:sam\n-> END\n\n// about b\n=== b ===\n-> END\n',
    );
    const crlf = T.replace(/\n/g, '\r\n');
    expect(
      run(crlf, () => ({
        type: 'replaceSceneText',
        name: 'a',
        text: '=== a ===\nHello.\n-> END\n',
      })).ink,
    ).toBe('-> a\r\n=== a ===\r\nHello.\r\n-> END\r\n\r\n// about b\r\n=== b ===\r\n-> END\r\n');
  });

  it('applies invalid Ink as it is (problems are reported, saving is not blocked)', () => {
    const r = run(T, () => ({
      type: 'replaceSceneText',
      name: 'a',
      text: '=== a ===\n{oops\n-> nowhere\n',
    }));
    expect(r.ink).toBe('-> a\n=== a ===\n{oops\n-> nowhere\n\n// about b\n=== b ===\n-> END\n');
  });

  it('does nothing when the text is unchanged', () => {
    expect(
      run(T, () => ({
        type: 'replaceSceneText',
        name: 'a',
        text: '=== a ===\nHi. # from:sam\n-> b\n',
      })).changed,
    ).toBe(false);
  });
});
