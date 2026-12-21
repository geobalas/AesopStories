import { existsSync, readFileSync } from 'node:fs';
import { compileInk } from '../../src/compiler/compile';
import { compilerProblems, type Problem } from '../../src/validation';
import { derive } from '../../src/view/derive';

/** A valid intro.json, so rule tests about the story don't also get INTRO003. */
export const INTRO = '{ "screens": [{ "id": "s1", "text": "Hello." }] }\n';

export function problemsOf(
  ink: string,
  characters = '',
  endings = '',
  intro: string | null = INTRO,
): Problem[] {
  return derive({ ink, characters, endings, intro }).problems;
}

export function fixtureProblems(dir: string, withCompiler = true): Problem[] {
  const r = (f: string) => (existsSync(`${dir}/${f}`) ? readFileSync(`${dir}/${f}`, 'utf8') : '');
  const d = derive({
    ink: r('story.ink'),
    characters: r('characters.json'),
    endings: r('endings.json'),
    intro: existsSync(`${dir}/intro.json`) ? readFileSync(`${dir}/intro.json`, 'utf8') : null,
  });
  return withCompiler
    ? [...d.problems, ...compilerProblems(d.validation, compileInk(r('story.ink')).messages)]
    : d.problems;
}

export const brief = (ps: Problem[]) =>
  ps.map((p) => `${p.rule} ${p.location.file}:${p.location.line}`);

/** Story text with characters sam (unlocked) and lee (locked), plus an ending "home". */
export const CHARS =
  '[{"id":"sam","name":"Sam","avatarColor":"#112233","startsUnlocked":true},' +
  '{"id":"lee","name":"Lee","avatarColor":"#445566","startsUnlocked":false}]';
export const ENDS = '{"home":{"title":"Home","body":""}}';
export const rules = (ink: string) => brief(problemsOf(ink, CHARS, ENDS));
