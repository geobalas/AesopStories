import { describe, expect, it } from 'vitest';
import {
  applyPatches,
  computePatches,
  EditContext,
  endingContainer,
  endingNamedAt,
  type EditOp,
  type ItemAnchor,
  type Sources,
} from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse } from '../../../src/syntax';
import { expectAllStyles, finder, run as runInk, type Finder } from './helpers';

const INK = [
  '=== a ===',
  'Bye. # from:anna # ending:home',
  '-> END',
  '',
  '=== b ===',
  'home is where the heart is. # from:anna',
  '# ending: home',
  '-> END',
  '',
].join('\n');

const ENDINGS = {
  home: { title: 'Home', body: 'Safe.\n\nThe end.' },
  lost: { title: 'Lost', body: '' },
};
const STYLES: Record<string, string> = {
  compact: JSON.stringify(ENDINGS),
  two: JSON.stringify(ENDINGS, null, 2) + '\n',
  four: JSON.stringify(ENDINGS, null, 4) + '\n',
  oneLineEntries:
    '{\n  "home": { "title": "Home", "body": "Safe.\\n\\nThe end." },\n  "lost": { "title": "Lost", "body": "" }\n}\n',
};

function run(endings: string, op: EditOp, ink = INK): Sources & { changed: boolean } {
  const sources: Sources = { ink, characters: '[]', endings, intro: null };
  const { cst } = parse(ink);
  const { story } = analyse(cst, ink);
  const r = computePatches(sources, cst, story, op);
  return { ...applyPatches(sources, r.patches), changed: r.patches.length > 0 };
}

describe('endings.json ops keep the file style', () => {
  it('add', () => {
    const op: EditOp = { type: 'addEnding', id: 'roof_trapped' };
    const all = { ...ENDINGS, roof_trapped: { title: 'Roof trapped', body: '' } };
    expect(run(STYLES.compact!, op).endings).toBe(JSON.stringify(all));
    expect(run(STYLES.two!, op).endings).toBe(JSON.stringify(all, null, 2) + '\n');
    expect(run(STYLES.four!, op).endings).toBe(JSON.stringify(all, null, 4) + '\n');
    expect(run(STYLES.oneLineEntries!, op).endings).toBe(
      STYLES.oneLineEntries!.replace(
        '"" }\n}',
        '"" },\n  "roof_trapped": { "title": "Roof trapped", "body": "" }\n}',
      ),
    );
    expect(run('{}', op).endings).toBe(
      '{\n  "roof_trapped": {\n    "title": "Roof trapped",\n    "body": ""\n  }\n}',
    );
    expect(run('', op).endings).toBe(
      '{\n  "roof_trapped": {\n    "title": "Roof trapped",\n    "body": ""\n  }\n}\n',
    );
    expect(run(STYLES.two!, { type: 'addEnding', id: 'home' }).changed).toBe(false);
    expect(run('{', op).changed).toBe(false);
  });

  it('edit title and body (newlines are escaped in the file)', () => {
    for (const [style, text] of Object.entries(STYLES)) {
      const t = run(text, {
        type: 'setEndingField',
        id: 'lost',
        field: 'title',
        value: 'The Bridge',
      });
      expect(t.endings, style).toBe(text.replace('"Lost"', '"The Bridge"'));
      const b = run(text, {
        type: 'setEndingField',
        id: 'lost',
        field: 'body',
        value: 'One.\n\nTwo "quoted".',
      });
      expect(JSON.parse(b.endings).lost.body, style).toBe('One.\n\nTwo "quoted".');
      expect(b.endings.replace('"One.\\n\\nTwo \\"quoted\\"."', '""'), style).toBe(text);
    }
    expect(
      run(STYLES.two!, { type: 'setEndingField', id: 'lost', field: 'title', value: ' ' }).changed,
    ).toBe(false);
  });

  it('rename: the key and every ending tag; text is untouched', () => {
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, { type: 'renameEnding', from: 'home', to: 'safe_home' });
      expect(r.endings, style).toBe(text.replace('"home"', '"safe_home"'));
      expect(r.ink).toBe(
        INK.replace('ending:home', 'ending:safe_home').replace('ending: home', 'ending: safe_home'),
      );
    }
    expect(run(STYLES.two!, { type: 'renameEnding', from: 'home', to: 'lost' }).changed).toBe(
      false,
    );
  });

  it('delete: refused while used', () => {
    expect(run(STYLES.two!, { type: 'deleteEnding', id: 'home' }).changed).toBe(false);
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, { type: 'deleteEnding', id: 'lost' });
      expect(JSON.parse(r.endings), style).toEqual({ home: ENDINGS.home });
      const h = run(text, { type: 'deleteEnding', id: 'home' }, '=== a ===\n-> END\n');
      expect(JSON.parse(h.endings), style).toEqual({ lost: ENDINGS.lost });
    }
    expect(run('{"a":{"title":"A","body":""}}', { type: 'deleteEnding', id: 'a' }).endings).toBe(
      '{}',
    );
  });
});

describe('add ending to a scene', () => {
  const op = (knot: string): EditOp => ({ type: 'addSceneEnding', knot, id: 'lost' });
  it('before a final -> END, at an open end; refused when the scene goes on', () => {
    const ink =
      '=== a ===\nHi. # from:sam\n-> END\n\n=== b ===\nHi. # from:sam\n\n=== c ===\nHi. # from:sam\n-> a\n';
    expect(run('{}', op('a'), ink).ink).toBe(
      ink.replace('Hi. # from:sam\n-> END', 'Hi. # from:sam\n# ending:lost\n-> END'),
    );
    expect(run('{}', op('b'), ink).ink).toBe(
      ink.replace(
        '=== b ===\nHi. # from:sam\n',
        '=== b ===\nHi. # from:sam\n# ending:lost\n-> END\n',
      ),
    );
    expect(run('{}', op('c'), ink).changed).toBe(false);
    expect(run('{}', op('a'), INK).changed).toBe(false);
  });
});

describe('endings where a reply, line or scene ends', () => {
  const eq = (a: string, b: string) => expect(a).toBe(b);
  const S = `=== a ===
Hi # from:s
* [Who are you?]
    I'm Sam. # from:s
    -> END
* [Bye] -> END
* [Later] -> hub
* [Soon]
    Ok. # from:s
    -> hub
* [Fine]
    Fine. -> END # from:s
- -> hub
=== hub ===
Back. # from:s
-> END
`;

  it('the "+" at the end of a reply that ends the story adds the ending before its -> END', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setEndingAt', container: f.container('* [Who are you?]'), id: 'lost' }),
      S.replace(
        "    I'm Sam. # from:s\n    -> END",
        "    I'm Sam. # from:s\n    # ending:lost\n    -> END",
      ),
      eq,
    );
  });

  it('a reply written `* [Bye] -> END` gets the ending in its body', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setEndingAt', container: f.container('* [Bye]'), id: 'lost' }),
      S.replace('* [Bye] -> END\n', '* [Bye]\n    # ending:lost\n    -> END\n'),
      eq,
    );
  });

  it('a message ending in -> END gets the ending tag on its line', () => {
    const out = runInk(S, (f) => ({
      type: 'setEndingAt',
      container: f.container('* [Fine]'),
      id: 'lost',
    })).ink;
    expect(out).toBe(S.replace('Fine. -> END # from:s', 'Fine. -> END # from:s # ending:lost'));
  });

  it('is refused where the reply goes on to a scene, or already names an ending', () => {
    expect(
      runInk(S, (f) => ({ type: 'setEndingAt', container: f.container('* [Later]'), id: 'x' }))
        .changed,
    ).toBe(false);
    expect(
      runInk(S, (f) => ({ type: 'setEndingAt', container: f.container('* [Soon]'), id: 'x' }))
        .changed,
    ).toBe(false);
    const once = runInk(S, (f) => ({
      type: 'setEndingAt',
      container: f.container('* [Bye]'),
      id: 'a',
    })).ink;
    expect(
      runInk(once, (f) => ({ type: 'setEndingAt', container: f.container('* [Bye]'), id: 'b' }))
        .changed,
    ).toBe(false);
  });

  it('a condition branch ending in -> END', () => {
    const src = `=== a ===\n{x:\n    Bye. # from:s\n    -> END\n}\nHi # from:s\n-> END\n`;
    const out = runInk(src, (f) => ({
      type: 'setEndingAt',
      container: f.container('    Bye.', 'CondBranch'),
      id: 'lost',
    })).ink;
    expect(out).toBe(
      `=== a ===\n{x:\n    Bye. # from:s\n    # ending:lost\n    -> END\n}\nHi # from:s\n-> END\n`,
    );
  });

  it('"Goes to → Ends: …" on a reply replaces where it went', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setEnding', cstId: f.container('* [Later]'), id: 'lost' }),
      S.replace('* [Later] -> hub\n', '* [Later]\n    # ending:lost\n    -> END\n'),
      eq,
    );
    expectAllStyles(
      S,
      (f) => ({ type: 'setEnding', cstId: f.container('* [Soon]'), id: 'lost' }),
      S.replace('    Ok. # from:s\n    -> hub', '    Ok. # from:s\n    # ending:lost\n    -> END'),
      eq,
    );
  });

  it('"Goes to → Ends: …" on a reply that already ends changes the ending', () => {
    const once = runInk(S, (f) => ({
      type: 'setEnding',
      cstId: f.container('* [Who are you?]'),
      id: 'a',
    })).ink;
    expect(once).toBe(S.replace('    -> END\n* [Bye]', '    # ending:a\n    -> END\n* [Bye]'));
    const twice = runInk(once, (f) => ({
      type: 'setEnding',
      cstId: f.container('* [Who are you?]'),
      id: 'b',
    })).ink;
    expect(twice).toBe(S.replace('    -> END\n* [Bye]', '    # ending:b\n    -> END\n* [Bye]'));
    expect(
      runInk(twice, (f) => ({ type: 'setEnding', cstId: f.container('* [Who are you?]'), id: 'b' }))
        .changed,
    ).toBe(false);
  });

  it('"Goes to → Ends: …" on a reply that continues below', () => {
    const src = `=== a ===\n* [Go]\n    Ok. # from:s\n- Next # from:s\n-> END\n`;
    const out = runInk(src, (f) => ({
      type: 'setEnding',
      cstId: f.container('* [Go]'),
      id: 'lost',
    })).ink;
    expect(out).toBe(
      `=== a ===\n* [Go]\n    Ok. # from:s\n    # ending:lost\n    -> END\n- Next # from:s\n-> END\n`,
    );
  });

  it('"Goes to → Ends: …" on a go-to line', () => {
    const src = `=== a ===\nHi # from:s\n-> hub\n=== hub\nBack. # from:s\n-> END\n`;
    expectAllStyles(
      src,
      (f) => ({ type: 'setEnding', cstId: f.item('-> hub'), id: 'lost' }),
      `=== a ===\nHi # from:s\n# ending:lost\n-> END\n=== hub\nBack. # from:s\n-> END\n`,
      eq,
    );
  });

  it('going somewhere else drops the ending', () => {
    const ended = runInk(S, (f) => ({
      type: 'setEnding',
      cstId: f.container('* [Later]'),
      id: 'lost',
    })).ink;
    const back = runInk(ended, (f) => ({
      type: 'setTarget',
      cstId: f.container('* [Later]'),
      target: 'hub',
    })).ink;
    expect(back).toBe(S.replace('* [Later] -> hub\n', '* [Later]\n    -> hub\n'));
    const cleared = runInk(ended, (f) => ({
      type: 'clearTarget',
      cstId: f.container('* [Later]'),
    })).ink;
    expect(parse(cleared).cst.children.length).toBeGreaterThan(0);
    expect(cleared).not.toContain('ending:lost');
    const inline = runInk(S, (f) => ({
      type: 'setEndingAt',
      container: f.container('* [Fine]'),
      id: 'x',
    })).ink;
    const moved = runInk(inline, (f) => ({
      type: 'setTarget',
      cstId: f.container('* [Fine]'),
      target: 'hub',
    })).ink;
    expect(moved).toBe(S.replace('Fine. -> END # from:s', 'Fine. -> hub # from:s'));
  });
});

describe('where the insert menu offers an ending', () => {
  const src = `=== a ===
* [Who]
    I'm Sam. # from:s
    -> END
* [Hub]
    Ok. # from:s
    -> hub
- Next # from:s
* [Named]
    # ending:home
    -> END
=== hub ===
Hi # from:s
`;
  const at = (anchor: (f: Finder) => ItemAnchor) => {
    const f = finder(src);
    const ctx = new EditContext(src, f.cst, analyse(f.cst, src).story);
    return endingContainer(ctx, anchor(f));
  };

  it('after the last item, or just before a closing -> END', () => {
    const f = finder(src);
    expect(at((g) => ({ cstId: g.item('    -> END'), where: 'after' }))).toBe(
      f.container('* [Who]'),
    );
    expect(at((g) => ({ cstId: g.item("I'm Sam."), where: 'after' }))).toBe(f.container('* [Who]'));
    expect(at((g) => ({ cstId: g.item('Hi #'), where: 'after' }))).toBe(
      f.container('=== hub', 'Knot'),
    );
  });

  it('just below a block of replies: the last reply, if it ends the story', () => {
    const blk = `=== a ===\nHi # from:s\n* [A] -> hub\n* [B]\n    Ok. # from:s\n    -> END\n=== hub\nX # from:s\n-> END\n`;
    const f = finder(blk);
    const ctx = new EditContext(blk, f.cst, analyse(f.cst, blk).story);
    expect(endingContainer(ctx, { cstId: f.container('* [B]'), where: 'after' })).toBe(
      f.container('* [B]'),
    );
    const other = blk.replace('    -> END\n=== hub', '    -> hub\n=== hub');
    const g = finder(other);
    const ctx2 = new EditContext(other, g.cst, analyse(g.cst, other).story);
    expect(endingContainer(ctx2, { cstId: g.container('* [B]'), where: 'after' })).toBeUndefined();
  });

  it('not in the middle, where the reply goes on to a scene, or where an ending is named', () => {
    expect(at((g) => ({ cstId: g.item("I'm Sam."), where: 'before' }))).toBeUndefined();
    expect(at((g) => ({ cstId: g.item('    -> hub'), where: 'after' }))).toBeUndefined();
    expect(at((g) => ({ cstId: g.item('Ok.'), where: 'after' }))).toBeUndefined();
    expect(at((g) => ({ cstId: g.item('# ending:home'), where: 'after' }))).toBeUndefined();
  });

  it('names the ending already there', () => {
    const f = finder(src);
    const ctx = new EditContext(src, f.cst, analyse(f.cst, src).story);
    expect(endingNamedAt(ctx, f.container('* [Named]'))).toBe('home');
    expect(endingNamedAt(ctx, f.container('* [Who]'))).toBeUndefined();
  });
});
