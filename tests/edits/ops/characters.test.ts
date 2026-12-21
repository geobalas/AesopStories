import { describe, expect, it } from 'vitest';
import { applyPatches, computePatches, type EditOp, type Sources } from '../../../src/edits';
import { analyse } from '../../../src/semantics';
import { parse } from '../../../src/syntax';

const INK = [
  '-> anna_start',
  '',
  '=== anna_start ===',
  'Hi. # from:anna',
  'Who is this? # from:anna # unlock:marek',
  '* [Marek?] -> m',
  '',
  '=== m ===',
  'Me. # from:marek # busy:marek:away:5m',
  '# kill:marek',
  'anna and marek are names in text. # from:marek',
  '~ temp x = "anna"',
  '-> END',
  '',
  '// ═══ story-graph · editor layout · safe to delete ═══',
  '// @layout v1',
  '// @root marek m',
  '',
].join('\n');

const CHARS = [
  { id: 'anna', name: 'Anna', avatarColor: '#A65D57', startsUnlocked: true },
  { id: 'marek', name: 'Marek', avatarColor: '#3E7C8C', startsUnlocked: false },
];

/** The same file in three styles. */
const STYLES: Record<string, string> = {
  compact: JSON.stringify(CHARS),
  anna:
    '[\n  ' +
    CHARS.map((c) =>
      JSON.stringify(c)
        .replace(/,"/g, ', "')
        .replace(/":/g, '": ')
        .replace(/^\{/, '{ ')
        .replace(/\}$/, ' }'),
    ).join(',\n  ') +
    '\n]\n',
  two: JSON.stringify(CHARS, null, 2) + '\n',
  four: JSON.stringify(CHARS, null, 4) + '\n',
};

function run(characters: string, op: EditOp, ink = INK): Sources & { changed: boolean } {
  const sources: Sources = { ink, characters, endings: '{}', intro: null };
  const { cst } = parse(ink);
  const { story } = analyse(cst, ink);
  const r = computePatches(sources, cst, story, op);
  return { ...applyPatches(sources, r.patches), changed: r.patches.length > 0 };
}

describe('characters.json ops keep the file style', () => {
  it('add: written like the other entries', () => {
    const op: EditOp = { type: 'addCharacter', id: 'old_man' };
    const entry = { id: 'old_man', name: 'Old man', avatarColor: '#6B7A3A', startsUnlocked: false };
    expect(run(STYLES.compact!, op).characters).toBe(JSON.stringify([...CHARS, entry]));
    expect(run(STYLES.anna!, op).characters).toBe(
      STYLES.anna!.replace(
        '\n]',
        ',\n  { "id": "old_man", "name": "Old man", "avatarColor": "#6B7A3A", "startsUnlocked": false }\n]',
      ),
    );
    expect(run(STYLES.two!, op).characters).toBe(JSON.stringify([...CHARS, entry], null, 2) + '\n');
    expect(run(STYLES.four!, op).characters).toBe(
      JSON.stringify([...CHARS, entry], null, 4) + '\n',
    );
  });

  it('add: name, colour and "starts unlocked" can be given; ids must be new and valid', () => {
    const r = run(STYLES.two!, {
      type: 'addCharacter',
      id: 'kim',
      name: 'Kim Li',
      avatarColor: '#123456',
      startsUnlocked: true,
    });
    expect(JSON.parse(r.characters).at(-1)).toEqual({
      id: 'kim',
      name: 'Kim Li',
      avatarColor: '#123456',
      startsUnlocked: true,
    });
    expect(run(STYLES.two!, { type: 'addCharacter', id: 'anna' }).changed).toBe(false);
    expect(run(STYLES.two!, { type: 'addCharacter', id: 'Bad Id' }).changed).toBe(false);
    expect(run('[]', { type: 'addCharacter', id: 'a' }).characters).toBe(
      '[\n  { "id": "a", "name": "A", "avatarColor": "#3E7C8C", "startsUnlocked": false }\n]',
    );
    expect(run('', { type: 'addCharacter', id: 'a' }).characters).toBe(
      '[\n  { "id": "a", "name": "A", "avatarColor": "#3E7C8C", "startsUnlocked": false }\n]\n',
    );
    expect(run('[oops', { type: 'addCharacter', id: 'a' }).changed).toBe(false);
  });

  it('edit a field: only its value changes', () => {
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, {
        type: 'setCharacterField',
        id: 'marek',
        field: 'name',
        value: 'Marek K.',
      });
      expect(r.characters, style).toBe(text.replace('"Marek"', '"Marek K."'));
      const u = run(text, {
        type: 'setCharacterField',
        id: 'marek',
        field: 'startsUnlocked',
        value: true,
      });
      expect(JSON.parse(u.characters)[1].startsUnlocked, style).toBe(true);
      expect(u.characters.length, style).toBe(text.length - 1);
    }
    expect(
      run(STYLES.two!, {
        type: 'setCharacterField',
        id: 'anna',
        field: 'avatarColor',
        value: 'red',
      }).changed,
    ).toBe(false);
  });

  it('edit a missing field: added after the last property, in style', () => {
    const two = '[\n  {\n    "id": "a",\n    "name": "A"\n  }\n]\n';
    expect(
      run(two, { type: 'setCharacterField', id: 'a', field: 'avatarColor', value: '#000000' })
        .characters,
    ).toBe('[\n  {\n    "id": "a",\n    "name": "A",\n    "avatarColor": "#000000"\n  }\n]\n');
    expect(
      run('[{"id":"a"}]', { type: 'setCharacterField', id: 'a', field: 'name', value: 'A' })
        .characters,
    ).toBe('[{"id":"a","name":"A"}]');
  });

  it('reorder: entries swap, separators and indentation stay', () => {
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, { type: 'moveCharacter', id: 'marek', to: 0 });
      expect(
        JSON.parse(r.characters).map((c: { id: string }) => c.id),
        style,
      ).toEqual(['marek', 'anna']);
      expect(r.characters.length, style).toBe(text.length);
      expect(
        run(r.characters, { type: 'moveCharacter', id: 'marek', to: 1 }).characters,
        style,
      ).toBe(text);
    }
  });

  it('delete: refused while tags name the character; removes its entry and @root lines', () => {
    expect(run(STYLES.two!, { type: 'deleteCharacter', id: 'marek' }).changed).toBe(false);
    const unused = INK.replace(/marek/g, 'lee');
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, { type: 'deleteCharacter', id: 'marek' }, unused);
      expect(JSON.parse(r.characters), style).toEqual([CHARS[0]]);
      expect(r.ink).toBe(unused);
    }
    const withRoot = INK.replace(/# (from|busy|kill|unlock):marek/g, '').replace(
      '@root marek m',
      '@root kim m',
    );
    const ink2 = withRoot.replace('// @layout v1\n', '// @layout v1\n// @root marek m\n');
    const r = run(STYLES.two!, { type: 'deleteCharacter', id: 'marek' }, ink2);
    expect(r.ink).toBe(withRoot);
  });

  it('change id: every tag and @root line, never text or strings', () => {
    for (const [style, text] of Object.entries(STYLES)) {
      const r = run(text, { type: 'changeCharacterId', from: 'marek', to: 'marek_k' });
      expect(r.characters, style).toBe(text.replace('"marek"', '"marek_k"'));
      expect(r.ink).toBe(
        INK.replace('unlock:marek', 'unlock:marek_k')
          .replace('from:marek # busy:marek:', 'from:marek_k # busy:marek_k:')
          .replace('kill:marek', 'kill:marek_k')
          .replace('names in text. # from:marek', 'names in text. # from:marek_k')
          .replace('@root marek m', '@root marek_k m'),
      );
    }
    const a = run(STYLES.two!, { type: 'changeCharacterId', from: 'anna', to: 'anna_k' });
    expect(a.ink).toContain('anna and marek are names in text.');
    expect(a.ink).toContain('~ temp x = "anna"');
    expect(a.ink).toContain('-> anna_start\n\n=== anna_start ===\nHi. # from:anna_k\n');
    expect(run(STYLES.two!, { type: 'changeCharacterId', from: 'anna', to: 'marek' }).changed).toBe(
      false,
    );
  });
});

describe('start scenes (@root)', () => {
  it('set: rewrites, adds in contact order, or appends a block', () => {
    expect(run(STYLES.two!, { type: 'setRoot', contact: 'marek', knot: 'anna_start' }).ink).toBe(
      INK.replace('@root marek m', '@root marek anna_start'),
    );
    expect(run(STYLES.two!, { type: 'setRoot', contact: 'anna', knot: 'anna_start' }).ink).toBe(
      INK.replace('// @root marek m', '// @root anna anna_start\n// @root marek m'),
    );
    const bare = '=== a ===\nHi. # from:anna\n-> END\n';
    expect(run(STYLES.two!, { type: 'setRoot', contact: 'anna', knot: 'a' }, bare).ink).toBe(
      bare +
        '\n// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n// @root anna a\n',
    );
    expect(run(STYLES.two!, { type: 'setRoot', contact: 'anna', knot: 'nope' }).changed).toBe(
      false,
    );
  });

  it('clear: removes the line', () => {
    expect(run(STYLES.two!, { type: 'setRoot', contact: 'marek' }).ink).toBe(
      INK.replace('// @root marek m\n', ''),
    );
  });

  it('a new character with a start scene: entry, scene in its lane, @root line', () => {
    const r = run(STYLES.anna!, { type: 'newCharacter', id: 'kim', name: 'Kim', startScene: true });
    expect(JSON.parse(r.characters).at(-1)).toMatchObject({ id: 'kim', name: 'Kim' });
    expect(r.ink).toBe(
      INK.replace(
        '-> END\n\n// ═══',
        '-> END\n\n=== kim_start ===\nHello? # from:kim\n-> END\n\n// ═══',
      ).replace('// @root marek m', '// @root marek m\n// @root kim kim_start'),
    );
    const plain = run(STYLES.anna!, { type: 'newCharacter', id: 'kim' });
    expect(plain.ink).toBe(INK);
  });
});

describe('change id keeps a start scene found by its name', () => {
  it('adds an explicit @root line for <old>_start', () => {
    const r = run(STYLES.two!, { type: 'changeCharacterId', from: 'anna', to: 'ann' });
    expect(r.ink).toContain('// @root ann anna_start\n// @root marek m\n');
    expect(r.ink).toContain('=== anna_start ===\nHi. # from:ann\n');
  });
});
