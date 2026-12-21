import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/semantics';
import { parse } from '../../src/syntax';
import { readContacts, readEndingIds } from '../../src/validation/context';
import { jsonErrorLine } from '../../src/validation/rules/json';
import { classifyTag, tagShape } from '../../src/validation/rules/tags';
import { terminates } from '../../src/validation/rules/flow';
import { parseCharacters, parseEndings } from '../../src/format/files';
import { problemsOf, rules } from './helpers';

const H = '-> a\n=== a ===\n';
const only = (ink: string, rule: string) => rules(ink).filter((r) => r.startsWith(rule));

describe('tags', () => {
  const tag = (text: string) => {
    const src = `=== a ===\nHi # from:sam # ${text}\n-> END\n`;
    return analyse(parse(src).cst, src).story.knots[0]!.body[0]!;
  };
  const verdict = (text: string) => {
    const it = tag(text);
    return it.t === 'message' ? classifyTag(it.tags[1]!) : undefined;
  };

  it('classifies bad tags', () => {
    expect(verdict('delay:5m')).toBeUndefined();
    expect(verdict('delay:soon')).toEqual({ rule: 'TAG004', value: 'soon' });
    expect(verdict('busy:sam:nap:5x')).toEqual({ rule: 'TAG004', value: '5x' });
    expect(verdict('busy:sam:at:work')).toEqual({ rule: 'TAG005', colon: true });
    expect(verdict('busy:sam:a:b:c')).toEqual({ rule: 'TAG005', colon: true });
    expect(verdict('busy:Sam:nap')).toEqual({ rule: 'TAG002', value: 'Sam' });
    expect(verdict('logout:now')).toEqual({ rule: 'TAG005', colon: false });
    expect(verdict('free')).toEqual({ rule: 'TAG005', colon: false });
    expect(tagShape('busy')).toBe(
      '#busy:<contact>:<reason> or #busy:<contact>:<reason>:<duration>',
    );
    expect(tagShape('mystery')).toBe('#mystery');
  });

  it('TAG001 skips glued continuation lines and tag-only lines', () => {
    expect(
      only(`${H}One <>\nmore # from:sam\n<> and more\n# delay:1s\n-> END\n`, 'TAG001'),
    ).toEqual([]);
    expect(only(`${H}Nobody\n-> END\n`, 'TAG001')).toEqual(['TAG001 ink:3']);
  });

  it('checks contacts in every contact tag and ending ids', () => {
    expect(
      rules(`${H}Hi # from:sam # unlock:lee # free:zed # kill:sam\n# ending:home\n-> END\n`),
    ).toEqual(['TAG002 ink:3']);
  });

  it('skips contact and ending checks when the JSON files are unreadable', () => {
    const ps = problemsOf(`${H}Hi # from:zed\n# ending:nope\n-> END\n`, '{not json', '[oops');
    expect(ps.map((p) => p.rule).sort()).toEqual(['JSON001', 'JSON001']);
  });
});

describe('TAG008 status lines', () => {
  it('warns about a status on its own line before a message, with a fix when it can move up', () => {
    const ink = `${H}One. # from:sam\n# busy:sam:out:5m\nTwo. # from:sam\n-> END\n`;
    const [p] = problemsOf(ink).filter((q) => q.rule === 'TAG008');
    expect(p?.message).toBe(
      'The game shows this status after the next message (“Two.”), not here. Put it on the message it should follow.',
    );
    expect(p?.location.line).toBe(4);
    expect(p?.quickFixes?.[0]).toMatchObject({
      label: 'Put on the message above',
      op: { type: 'moveStatusUp' },
    });
  });

  it('has no fix at the top of a scene, and no warning before a reply or the end', () => {
    const top = problemsOf(`${H}# kill:sam\nBye. # from:sam\n-> END\n`).filter(
      (q) => q.rule === 'TAG008',
    );
    expect(top).toHaveLength(1);
    expect(top[0]?.quickFixes).toBeUndefined();
    expect(only(`${H}Hi. # from:sam\n# busy:sam:x\n* [Ok] -> END\n`, 'TAG008')).toEqual([]);
    expect(only(`${H}Hi. # from:sam\n# kill:sam\n-> END\n`, 'TAG008')).toEqual([]);
    expect(only(`${H}Hi. # from:sam\n# delay:1m\nYo. # from:sam\n-> END\n`, 'TAG008')).toEqual([]);
  });
});

describe('flow', () => {
  const ends = (body: string) => {
    const src = `=== a ===\n${body}`;
    return terminates(analyse(parse(src).cst, src).story.knots[0]!.body);
  };

  it('knows which bodies can run out', () => {
    expect(ends('Hi\n')).toBe(false);
    expect(ends('Hi -> b\n')).toBe(true);
    expect(ends('-> DONE\n')).toBe(true);
    expect(ends('* [x] -> b\n* [y]\n  -> c\n')).toBe(true);
    expect(ends('* [x] -> b\n* [y]\n  Hm\n')).toBe(false);
    expect(ends('* [x]\n* [y]\n-\n-> b\n')).toBe(true);
    expect(ends('* [x]\n* [y]\n-\nHm\n')).toBe(false);
    expect(ends('{f: -> b}\n')).toBe(false);
    expect(ends('{f:\n  -> b\n- else:\n  -> c\n}\n')).toBe(true);
    expect(ends('{f:\n  -> b\n- else:\n  Hm\n}\n')).toBe(false);
    expect(ends('<- t\n')).toBe(true);
  });

  it('FLOW003 checks the first section of an empty scene and the other sections', () => {
    expect(only('-> a\n=== a ===\n= one\nHi\n-> END\n= two\nHo\n', 'FLOW003')).toEqual([
      'FLOW003 ink:6',
    ]);
    expect(only('-> a\n=== a ===\n= one\nHi\n', 'FLOW003')).toEqual(['FLOW003 ink:2']);
  });

  it('FLOW004 accepts -> END on the same line or after other tag lines', () => {
    expect(only(`${H}Bye -> END # from:sam # ending:home\n`, 'FLOW004')).toEqual([]);
    expect(only(`${H}# ending:home\n# checkpoint:x\n-> END\n`, 'FLOW004')).toEqual([]);
    expect(only(`${H}* [x]\n  # ending:home\n* [y] -> END\n`, 'FLOW004')).toEqual([
      'FLOW004 ink:4',
    ]);
  });

  it('FLOW005 per group of replies', () => {
    expect(only(`${H}* {f} [x] -> END\n* [y] -> END\n`, 'FLOW005')).toEqual([]);
    expect(only(`${H}* {f} [x] -> END\n# tag\n* {g} [y] -> END\n`, 'FLOW005')).toEqual([
      'FLOW005 ink:3',
    ]);
  });

  it('FLOW001 for missing scenes and labels', () => {
    expect(only(`${H}-> b.nope\n=== b ===\n-> END\n`, 'FLOW001')).toEqual(['FLOW001 ink:3']);
  });
});

describe('continuity', () => {
  it('CON001 follows paths: a kill in one reply only affects what comes after it', () => {
    const ink = `${H}* [x]\n  # kill:sam\n  After # from:sam\n* [y]\n  Fine # from:sam\n-\nLater # from:sam\n-> END\n`;
    expect(only(ink, 'CON001')).toEqual(['CON001 ink:5', 'CON001 ink:9']);
    const branches = `${H}{f:\n  # kill:sam\n- else:\n  # kill:sam\n}\nGhost # from:sam\n-> END\n`;
    expect(only(branches, 'CON001')).toEqual(['CON001 ink:8']);
    expect(only(`${H}Last words # from:sam # kill:sam\n-> END\n`, 'CON001')).toEqual([]);
  });

  it('CON002 is satisfied by a free anywhere, CON003 by an unlock anywhere', () => {
    expect(only(`${H}# busy:sam:nap\n-> b\n=== b ===\n# free:sam\n-> END\n`, 'CON002')).toEqual([]);
    expect(only(`${H}# busy:sam:nap:5m\n-> END\n`, 'CON002')).toEqual([]);
    expect(only(`${H}Hi # from:lee\nAgain # from:lee\n-> END\n`, 'CON003')).toEqual([
      'CON003 ink:3',
    ]);
    expect(only(`${H}# unlock:lee\nHi # from:lee\n-> END\n`, 'CON003')).toEqual([]);
  });
});

describe('state, choices, layout', () => {
  it('STATE rules ignore constants and variables used both ways', () => {
    const ink = `CONST max = 3\nVAR a = 0\nVAR b = 0\n${H}~ a = a + 1\n{b > max: Hi # from:sam}\n-> END\n`;
    expect(rules(ink).filter((r) => r.startsWith('STATE'))).toEqual(['STATE001 ink:3']);
  });

  it('CHO001 only for plain labels', () => {
    expect(
      only(`${H}* [Bracketed] -> END\n* [Mixed] tail -> END\n* Plain -> END\n* -> END\n`, 'CHO001'),
    ).toEqual(['CHO001 ink:5']);
  });

  it('LAY001 for missing scenes in @pos and @root, with a Remove quick fix', () => {
    const ink = `${H}-> END\n// ═══ story-graph · editor layout · safe to delete ═══\n// @root sam gone\n// @pos gone 1 2\n`;
    const ps = problemsOf(ink, '', '').filter((p) => p.rule === 'LAY001');
    expect(ps.map((p) => p.location.line)).toEqual([5, 6]);
    expect(ps[0]!.quickFixes?.[0]?.op).toMatchObject({ type: 'removeLayoutLines' });
  });
});

describe('lenient JSON reading', () => {
  it('reads usable contacts and endings from files that fail the schema', () => {
    const bad =
      '[{"id":"sam","name":"Sam","avatarColor":"x"},{"name":"no id"},{"id":"lee","startsUnlocked":true}]';
    expect(readContacts(parseCharacters(bad), bad)).toEqual([
      { id: 'sam', name: 'Sam', startsUnlocked: false },
      { id: 'lee', name: 'lee', startsUnlocked: true },
    ]);
    expect(readContacts(parseCharacters('{}'), '{}')).toBeUndefined();
    expect(readContacts(parseCharacters('{'), '{')).toBeUndefined();
    const ends = '{"a":{"title":1}}';
    expect([...readEndingIds(parseEndings(ends), ends)!]).toEqual(['a']);
    expect(readEndingIds(parseEndings('[]'), '[]')).toBeUndefined();
    expect(readEndingIds(parseEndings('x'), 'x')).toBeUndefined();
  });

  it('finds the line of a JSON error', () => {
    expect(jsonErrorLine('Unexpected token (line 3 column 2)', '')).toBe(3);
    expect(jsonErrorLine('Unexpected token at position 5', 'a\nb\nc')).toBe(3);
    expect(jsonErrorLine('nope', '')).toBe(1);
  });
});
