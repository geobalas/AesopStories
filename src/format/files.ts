/** zod schemas for characters.json and endings.json (docs/INK_FORMAT.md §1). */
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
