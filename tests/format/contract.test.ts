import { describe, expect, it } from 'vitest';
import { CONTACT_TAGS, TAG_SPECS, parseTagText, resolveRoots, tagSpec } from '../../src/format';

describe('TAG_SPECS', () => {
  it('has one entry per tag in the contract', () => {
    expect(TAG_SPECS.map((s) => s.name)).toEqual([
      'from',
      'delay',
      'typing',
      'logout',
      'unlock',
      'busy',
      'free',
      'kill',
      'ending',
      'intro',
      'intro_end',
      'checkpoint',
      'anchor',
    ]);
    expect(CONTACT_TAGS).toEqual(['from', 'unlock', 'busy', 'free', 'kill']);
    expect(tagSpec('from')?.appliesTo).toBe('message');
    expect(tagSpec('nope')).toBeUndefined();
  });

  // One valid example per spec variant, and the variant index it should match.
  const valid: Array<[string, string, string[], number]> = [
    ['from:anna', 'from', ['anna'], 0],
    ['delay:5s', 'delay', ['5s'], 0],
    ['typing:3s', 'typing', ['3s'], 0],
    ['logout', 'logout', [], 0],
    ['unlock:marek', 'unlock', ['marek'], 0],
    ['busy:anna:hiding', 'busy', ['anna', 'hiding'], 0],
    ['busy:anna:checking-storage:4m', 'busy', ['anna', 'checking-storage', '4m'], 1],
    ['free:anna', 'free', ['anna'], 0],
    ['kill:marek', 'kill', ['marek'], 0],
    ['ending:school', 'ending', ['school'], 0],
    ['intro', 'intro', [], 0],
    ['intro_end', 'intro_end', [], 0],
    ['checkpoint:cp1', 'checkpoint', ['cp1'], 0],
    ['checkpoint:cp1:Label: with: colons', 'checkpoint', ['cp1', 'Label: with: colons'], 1],
    ['anchor:a1', 'anchor', ['a1'], 0],
    ['anchor:a1:Jump: here', 'anchor', ['a1', 'Jump: here'], 1],
  ];
  it.each(valid)('parses %s', (text, name, args, variant) => {
    const p = parseTagText(text);
    expect(p.name).toBe(name);
    expect(p.args).toEqual(args);
    expect(p.spec?.name).toBe(name);
    expect(p.variant).toBe(variant);
  });

  it('covers every spec variant with a valid example', () => {
    for (const spec of TAG_SPECS) {
      spec.variants.forEach((_, i) => {
        expect(
          valid.some(([, n, , v]) => n === spec.name && v === i),
          `${spec.name}#${i}`,
        ).toBe(true);
      });
    }
  });

  it('flags wrong arity and formats with no matching variant', () => {
    for (const bad of [
      'from',
      'from:a:b',
      'delay:5',
      'delay:1.5s',
      'logout:x',
      'busy:anna',
      'busy:anna:a:b:5m',
      'busy:Anna:x',
      'busy:anna::5m',
      'ending:',
      'checkpoint',
    ]) {
      const p = parseTagText(bad);
      expect(p.spec, bad).toBeDefined();
      expect(p.variant, bad).toBeUndefined();
    }
  });

  it('keeps unknown tags with every colon split', () => {
    expect(parseTagText('mood:happy:very')).toEqual({ name: 'mood', args: ['happy', 'very'] });
    expect(parseTagText('  from :  anna ')).toMatchObject({
      name: 'from',
      args: ['anna'],
      variant: 0,
    });
  });
});

describe('resolveRoots', () => {
  const characters = [
    { id: 'a', startsUnlocked: true },
    { id: 'b', startsUnlocked: false },
    { id: 'c', startsUnlocked: true },
  ];

  it('prefers @root, then <id>_start, then the top divert for the first unlocked contact', () => {
    const roots = resolveRoots({
      characters,
      knots: new Set(['intro', 'a_start', 'b_start', 'b_other']),
      explicitRoots: [
        { contact: 'b', knot: 'b_other' },
        { contact: 'b', knot: 'ignored' },
      ],
      topDivert: 'intro',
    });
    expect(roots).toEqual([
      { contact: 'a', knot: 'a_start', via: 'convention' },
      { contact: 'b', knot: 'b_other', via: 'explicit' },
    ]);
  });

  it('uses the top divert only for the first startsUnlocked contact and only if the knot exists', () => {
    const base = { characters, explicitRoots: [] };
    expect(resolveRoots({ ...base, knots: new Set(['start']), topDivert: 'start' })).toEqual([
      { contact: 'a', knot: 'start', via: 'topDivert' },
    ]);
    expect(resolveRoots({ ...base, knots: new Set(), topDivert: 'start' })).toEqual([]);
    expect(resolveRoots({ ...base, knots: new Set(['start']), topDivert: undefined })).toEqual([]);
  });

  it('keeps explicit roots that point at missing knots (validation reports them)', () => {
    expect(
      resolveRoots({
        characters,
        knots: new Set(),
        explicitRoots: [{ contact: 'c', knot: 'gone' }],
      }),
    ).toEqual([{ contact: 'c', knot: 'gone', via: 'explicit' }]);
  });
});
