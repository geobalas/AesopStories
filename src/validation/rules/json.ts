/** JSON001: characters.json / endings.json / intro.json can't be read or don't match the schema. */
import type { FileKey } from '../../edits/patch';
import type { Ctx } from '../context';

/** Best-effort line of a JSON.parse error ("line 3 column 5" or "at position 42"). */
export function jsonErrorLine(message: string, text: string): number {
  const line = /line (\d+)/.exec(message);
  if (line) return Number(line[1]);
  const pos = /position (\d+)/.exec(message);
  if (pos) return text.slice(0, Number(pos[1])).split('\n').length;
  return 1;
}

export function jsonRules(ctx: Ctx): void {
  const files: Array<[FileKey, string, { ok: boolean; error?: string }, string]> = [
    ['characters', 'characters.json', ctx.input.characters, ctx.input.charactersText],
    ['endings', 'endings.json', ctx.input.endings, ctx.input.endingsText],
    ['intro', 'intro.json', ctx.input.intro, ctx.input.introText ?? ''],
  ];
  for (const [file, name, parsed, text] of files) {
    if (parsed.ok) continue;
    const error = parsed.error ?? 'invalid';
    const effect =
      file === 'intro'
        ? "The game won't start with it. Fix it in a text editor; everything else still works."
        : 'Fix it in a text editor; the story itself still works.';
    ctx.add('JSON001', 'error', `${name} can't be used: ${error}. ${effect}`, {
      file,
      line: jsonErrorLine(error, text),
    });
  }
}
