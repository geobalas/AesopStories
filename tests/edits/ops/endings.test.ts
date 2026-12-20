import { describe, expect, it } from 'vitest';
import { applyPatches, computePatches, type EditOp, type Sources } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse } from '../../../src/syntax';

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
  const sources: Sources = { ink, characters: '[]', endings };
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
