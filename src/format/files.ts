/** zod schemas for characters.json, endings.json and intro.json (docs/INK_FORMAT.md §1). */
import { z } from 'zod';
import { CONTACT_ID_RE } from './contract';

export const CharacterSchema = z.looseObject({
  id: z.string().regex(CONTACT_ID_RE, 'id must be lowercase letters, digits and _'),
  name: z.string(),
  avatarColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'avatarColor must look like #RRGGBB'),
  startsUnlocked: z.boolean(),
});

export const CharactersSchema = z.array(CharacterSchema).superRefine((list, ctx) => {
  const seen = new Set<string>();
  list.forEach((c, i) => {
    if (seen.has(c.id)) {
      ctx.addIssue({ code: 'custom', message: `duplicate id "${c.id}"`, path: [i, 'id'] });
    }
    seen.add(c.id);
  });
});

export const EndingSchema = z.looseObject({ title: z.string(), body: z.string() });
export const EndingsSchema = z.record(z.string(), EndingSchema);

export type Character = z.infer<typeof CharacterSchema>;
export type Ending = z.infer<typeof EndingSchema>;
export type Endings = z.infer<typeof EndingsSchema>;

export type FileParse<T> = { ok: true; value: T; missing: boolean } | { ok: false; error: string };

function parseJsonFile<T>(text: string, schema: z.ZodType<T>, empty: T): FileParse<T> {
  if (text.trim() === '') return { ok: true, value: empty, missing: true };
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    return { ok: false, error: `Not valid JSON: ${(e as Error).message}` };
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` at ${issue.path.join('.')}` : '';
    return { ok: false, error: `${issue?.message ?? 'Invalid'}${where}` };
  }
  return { ok: true, value: result.data, missing: false };
}

/** Parses characters.json. An empty string means the file is missing (an empty list). */
export function parseCharacters(text: string): FileParse<Character[]> {
  return parseJsonFile(text, CharactersSchema, []);
}

/** Parses endings.json. An empty string means the file is missing (no endings). */
export function parseEndings(text: string): FileParse<Endings> {
  return parseJsonFile(text, EndingsSchema, {});
}

// ─── intro.json ────────────────────────────────────────────────────────────────

/**
 * The game's own rules for intro.json. Mirrors `introSchema` in the game repo
 * (`src/engine/schemas/intro.ts`): keep the two in sync. The game fails at
 * startup when the file breaks these rules, and strips unknown fields.
 * One difference: the editor also rejects whitespace-only text, which the game
 * would accept but show as a blank screen.
 */
export const GameIntroScreenSchema = z.object({
  id: z.string().min(1),
  text: z.string().refine((t) => t.trim() !== '', 'text must not be empty'),
});

export const GameIntroSchema = z
  .object({
    screens: z.array(GameIntroScreenSchema).min(1, 'intro.json must define at least one screen'),
  })
  .refine((intro) => new Set(intro.screens.map((s) => s.id)).size === intro.screens.length, {
    message: 'intro screen ids must be unique',
  });

/**
 * The shape the editor needs to edit intro.json (structure only). Rule
 * violations (no screens, empty text, duplicate ids, unknown fields) are
 * validation problems (INTRO001–005), not structural errors, so the writer
 * can still fix them here. Unknown fields are kept.
 */
export const IntroScreenSchema = z.looseObject({ id: z.string(), text: z.string() });
export const IntroSchema = z.looseObject({ screens: z.array(IntroScreenSchema) });

export type IntroScreen = z.infer<typeof IntroScreenSchema>;
export type Intro = z.infer<typeof IntroSchema>;

/**
 * Parses intro.json. `null` (no file) and a blank file both count as
 * missing (no screens); the game needs the file, so validation reports it.
 */
export function parseIntro(text: string | null): FileParse<Intro> {
  return parseJsonFile(text ?? '', IntroSchema, { screens: [] });
}

/** The whole intro.json for a first screen: 2-space indentation, the given line ending. */
export function newIntroFile(id: string, screenText: string, eol: string): string {
  const entry = `{ "id": ${JSON.stringify(id)}, "text": ${JSON.stringify(screenText)} }`;
  return `{${eol}  "screens": [${eol}    ${entry}${eol}  ]${eol}}${eol}`;
}

/** The first `s<n>` id (smallest positive n) not in `ids`. */
export function nextScreenId(ids: Iterable<string>): string {
  const taken = new Set(ids);
  let n = 1;
  while (taken.has(`s${n}`)) n++;
  return `s${n}`;
}
