/**
 * Starter files for "New story" (CLAUDE.md §7.1). The first character's
 * conversation starts in `<id>_start` (root rule 2 in contract.ts), and the
 * top-level divert points there too (rule 3). intro.json gets one starter
 * screen, which INTRO005 flags until the writer changes it.
 */
import type { Sources } from '../edits/patch';
import { INTRO_STARTER_TEXT, ROOT_SUFFIX } from './contract';
import { newIntroFile } from './files';

export interface StarterInput {
  title: string;
  characterName: string;
  /** #RRGGBB */
  color: string;
}

/** A contact id from a name: lowercase letters, digits and _, starting with a letter. */
export function slugify(name: string, fallback = 'contact'): string {
  const s = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z]/.test(s) ? s : s ? `${fallback}_${s}` : fallback;
}

export function starterFiles({ title, characterName, color }: StarterInput): Sources {
  const name = characterName.trim() || 'Contact';
  const id = slugify(name);
  const root = `${id}${ROOT_SUFFIX}`;
  const heading = title.trim().replace(/\s+/g, ' ');
  const ink = [
    ...(heading ? [`// ${heading}`, ''] : []),
    `-> ${root}`,
    '',
    `=== ${root} ===`,
    `Hello? # from:${id}`,
    '-> END',
    '',
  ].join('\n');
  const j = JSON.stringify;
  const characters = `[\n  { "id": ${j(id)}, "name": ${j(name)}, "avatarColor": ${j(color)}, "startsUnlocked": true }\n]\n`;
  return { ink, characters, endings: '{}\n', intro: newIntroFile('s1', INTRO_STARTER_TEXT, '\n') };
}
