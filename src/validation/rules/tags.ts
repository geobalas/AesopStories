/** TAG001–TAG008: the game's tag contract (src/format/contract.ts). */
import { isEndingId } from '../../edits/ops/endings';
import { EditContext } from '../../edits/ops/context';
import { strayStatus } from '../../edits/ops/status';
import { CONTACT_ID_RE, tagSpec, type ArgKind } from '../../format/contract';
import type { Item, Tag } from '../../semantics';
import type { Ctx } from '../context';
import type { QuickFix } from '../types';

const tagsOf = (item: Item): Tag[] =>
  item.t === 'message' || item.t === 'tagline' || item.t === 'choice' ? item.tags : [];

/** `#busy:<contact>:<reason>` — how a tag should look, for messages. */
export function tagShape(name: string): string {
  const spec = tagSpec(name);
  if (!spec) return `#${name}`;
  return spec.variants
    .map((v) => ['#' + name, ...v.args.map((a) => `<${a}>`)].join(':'))
    .join(' or ');
}

type TagVerdict =
  | { rule: 'TAG002'; value: string }
  | { rule: 'TAG004'; value: string }
  | { rule: 'TAG005'; colon: boolean };

/** Why a known tag matches none of its variants. */
export function classifyTag(tag: Tag): TagVerdict | undefined {
  const spec = tag.spec;
  if (!spec || tag.variant !== undefined) return undefined;
  const n = tag.args.length;
  const hasReason = spec.variants.some((v) => v.args.includes('reason'));
  const maxArity = Math.max(...spec.variants.map((v) => v.args.length));
  for (const v of spec.variants.filter((x) => x.args.length === n)) {
    const bad: Array<{ kind: ArgKind; value: string }> = [];
    v.args.forEach((kind, i) => {
      const value = tag.args[i] ?? '';
      if (!argOk(kind, value)) bad.push({ kind, value });
    });
    if (bad.length > 0 && bad.every((b) => b.kind === 'contact'))
      return { rule: 'TAG002', value: bad[0]!.value };
    if (bad.length > 0 && bad.every((b) => b.kind === 'duration')) {
      const value = bad[0]!.value;
      // `busy:sam:a:b` is a reason with a colon, `busy:sam:a:5x` a bad duration.
      if (hasReason && !/^\d/.test(value)) return { rule: 'TAG005', colon: true };
      return { rule: 'TAG004', value };
    }
  }
  if (hasReason && n > maxArity) return { rule: 'TAG005', colon: true };
  return { rule: 'TAG005', colon: false };
}

function argOk(kind: ArgKind, value: string): boolean {
  switch (kind) {
    case 'duration':
      return /^(\d+)(ms|s|m|h)$/.test(value);
    case 'contact':
      return /^[a-z0-9_]+$/.test(value);
    case 'reason':
      return value.length > 0 && !value.includes(':');
    case 'ending':
    case 'id':
      return value.length > 0;
    case 'label':
      return true;
  }
}

const unknownContact = (id: string) =>
  `“${id}” isn't a character in characters.json. Add the character, or choose another.`;

export function tagRules(ctx: Ctx): void {
  strayStatusRule(ctx);
  let prev: Item | undefined;
  for (const { item } of ctx.items) {
    const loc = ctx.at(item.cstId);
    const tags = tagsOf(item);

    if (item.t === 'message' && item.from === undefined && item.text.plain.trim() !== '') {
      // Lines joined with <> make one message; the sender may be on any of them.
      const glued =
        item.text.segments[0]?.k === 'glue' ||
        item.text.segments.at(-1)?.k === 'glue' ||
        (prev?.t === 'message' && prev.text.segments.at(-1)?.k === 'glue');
      if (!glued) {
        ctx.add(
          'TAG001',
          'error',
          'This message has no sender. Choose who sends it (# from:…).',
          loc,
        );
      }
    }

    const seen = new Map<string, number>();
    for (const t of tags) seen.set(t.name, (seen.get(t.name) ?? 0) + 1);
    for (const [name, count] of seen) {
      if (count > 1 && tagSpec(name)) {
        ctx.add('TAG007', 'warning', `This line has ${count} “#${name}” tags. Keep only one.`, loc);
      }
    }

    for (const t of tags) {
      if (!t.spec) {
        ctx.add(
          'TAG003',
          'warning',
          `Unknown tag “#${t.raw}”. The game ignores tags it doesn't know.`,
          loc,
        );
        continue;
      }
      const verdict = classifyTag(t);
      if (verdict?.rule === 'TAG002') {
        ctx.add(
          'TAG002',
          'error',
          unknownContact(verdict.value),
          loc,
          createCharacter(ctx, verdict.value),
        );
      } else if (verdict?.rule === 'TAG004') {
        ctx.add(
          'TAG004',
          'error',
          `“${verdict.value}” isn't a valid duration in “#${t.raw}”. Use a number with ms, s, m or h, like 30s or 5m.`,
          loc,
        );
      } else if (verdict?.rule === 'TAG005') {
        ctx.add(
          'TAG005',
          'error',
          verdict.colon
            ? `The reason in “#${t.raw}” can't contain “:”. Use a dash or a space instead.`
            : `“#${t.raw}” doesn't have the right parts. It should look like ${tagShape(t.name)}.`,
          loc,
        );
      } else {
        const variant = t.spec.variants[t.variant!]!;
        variant.args.forEach((kind, i) => {
          const value = t.args[i] ?? '';
          if (kind === 'contact' && ctx.contactIds && !ctx.contactIds.has(value)) {
            ctx.add('TAG002', 'error', unknownContact(value), loc, createCharacter(ctx, value));
          }
          if (kind === 'ending' && ctx.endingIds && !ctx.endingIds.has(value)) {
            ctx.add(
              'TAG006',
              'error',
              `The ending “${value}” isn't in endings.json. Add it, or choose another ending.`,
              loc,
              createEnding(ctx, value),
            );
          }
        });
      }
    }
    prev = item;
  }
}

/** TAG002 quick fix: a stub character with the missing id (when characters.json is readable). */
function createCharacter(ctx: Ctx, id: string): QuickFix[] | undefined {
  if (!ctx.contacts || !CONTACT_ID_RE.test(id)) return undefined;
  return [{ label: 'Create character', op: { type: 'addCharacter', id } }];
}

/** TAG006 quick fix: the missing ending, titled from its id (when endings.json is readable). */
function createEnding(ctx: Ctx, id: string): QuickFix[] | undefined {
  if (!ctx.input.endings.ok || !isEndingId(id)) return undefined;
  return [{ label: 'Create ending', op: { type: 'addEnding', id } }];
}

const snippet = (text: string) => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text);

/** TAG008: a status line that the game applies after the next message, not where it is. */
function strayStatusRule(ctx: Ctx): void {
  let ectx: EditContext | undefined;
  const messages = new Map<number, string>();
  for (const { item } of ctx.items) {
    if (item.t === 'message') messages.set(item.cstId, item.text.plain.trim());
  }
  for (const { item } of ctx.items) {
    if (item.t !== 'tagline' || !item.tags.some((t) => t.spec?.afterMessage)) continue;
    ectx ??= new EditContext(ctx.input.src, ctx.input.doc, ctx.story);
    const stray = strayStatus(ectx, item.cstId);
    if (!stray) continue;
    const next = messages.get(stray.next.id);
    const after = next ? `the next message (“${snippet(next)}”)` : 'the next message';
    ctx.add(
      'TAG008',
      'warning',
      `The game shows this status after ${after}, not here. Put it on the message it should follow.`,
      ctx.at(item.cstId),
      stray.above
        ? [{ label: 'Put on the message above', op: { type: 'moveStatusUp', cstId: item.cstId } }]
        : undefined,
    );
  }
}
