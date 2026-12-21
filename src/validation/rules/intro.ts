/**
 * INTRO001–005: intro.json against the game's rules (CLAUDE.md §7.6). The game
 * refuses to start when the intro breaks them, so all but INTRO004/005 are
 * errors. A file that can't be read at all is JSON001 (rules/json.ts).
 */
import { INTRO_STARTER_TEXT } from '../../format/contract';
import { INTRO_KEYS, INTRO_SCREEN_KEYS, introDoc } from '../../edits/ops/intro';
import type { JsonValue } from '../../edits/json';
import { lineOf, lineStarts } from '../../syntax';
import type { Ctx } from '../context';
import type { ProblemLocation } from '../types';

const NEEDS_ONE = 'The game needs at least one intro screen.';

const quote = (s: string) => (s.length > 40 ? `“${s.slice(0, 40)}…”` : `“${s}”`);

export function introRules(ctx: Ctx): void {
  const { intro, introText } = ctx.input;
  if (!intro.ok) return;
  const d = introDoc(introText);
  if (d === undefined) return;
  const addScreen = [{ label: 'Add intro screen', op: { type: 'addIntroScreen' as const } }];

  if (d === 'empty') {
    ctx.add('INTRO003', 'error', NEEDS_ONE, ctx.fileStart('intro'), addScreen);
    return;
  }

  const text = introText!;
  const starts = lineStarts(text);
  const line = (offset: number) => lineOf(starts, offset);
  const at = (offset: number, screen?: number): ProblemLocation => ({
    file: 'intro',
    line: line(offset),
    ...(screen !== undefined ? { screen } : {}),
  });

  const screens = intro.value.screens;
  if (screens.length === 0) {
    ctx.add('INTRO003', 'error', NEEDS_ONE, at(d.screens.start), addScreen);
  }

  // Unknown fields, reported once with all their names.
  const unknown: string[] = [];
  let firstUnknown: { offset: number; screen?: number } | undefined;
  const collect = (obj: JsonValue, known: readonly string[], screen?: number) => {
    if (obj.t !== 'object') return;
    for (const m of obj.members) {
      if (known.includes(m.key)) continue;
      if (!unknown.includes(m.key)) unknown.push(m.key);
      firstUnknown ??= { offset: m.keyStart, ...(screen !== undefined ? { screen } : {}) };
    }
  };
  collect(d.root, INTRO_KEYS);
  d.screens.items.forEach((it, i) => collect(it, INTRO_SCREEN_KEYS, i));

  const seen = new Set<string>();
  screens.forEach((s, i) => {
    const item = d.screens.items[i]!;
    const n = i + 1;
    if (s.id === '' || seen.has(s.id)) {
      ctx.add(
        'INTRO001',
        'error',
        s.id === ''
          ? `Intro screen ${n} has no id. The game needs one.`
          : `Intro screen ${n} has the same id as an earlier screen (“${s.id}”). The game needs every id to be different.`,
        at(item.start, i),
        [{ label: 'Give it a new id', op: { type: 'renewIntroId', index: i } }],
      );
    }
    seen.add(s.id);
    if (s.text.trim() === '') {
      ctx.add(
        'INTRO002',
        'error',
        `Intro screen ${n} has no text. The game won't start with an empty screen.`,
        at(item.start, i),
        [{ label: 'Delete the screen', op: { type: 'deleteIntroScreen', index: i } }],
      );
    } else if (s.text.trim() === INTRO_STARTER_TEXT) {
      ctx.add(
        'INTRO005',
        'warning',
        `Intro screen ${n} still has the starter text ${quote(INTRO_STARTER_TEXT)}.`,
        at(item.start, i),
      );
    }
  });

  if (firstUnknown) {
    ctx.add(
      'INTRO004',
      'warning',
      `The game ignores these fields: ${unknown.join(', ')}.`,
      at(firstUnknown.offset, firstUnknown.screen),
      [{ label: 'Remove them', op: { type: 'removeIntroUnknownFields' } }],
    );
  }
}
