/**
 * The game contract, as data (CLAUDE.md golden rule 8; docs/INK_FORMAT.md §1–2).
 * Tag names, arities, argument kinds, file names and root conventions live here
 * and everything else reads from this module.
 */
import { isDuration } from './duration';

// ─── Files ─────────────────────────────────────────────────────────────────────

export const STORY_FILE = 'story.ink';
export const CHARACTERS_FILE = 'characters.json';
export const ENDINGS_FILE = 'endings.json';
/** The fullscreen intro the game shows before the chat opens. Required by the game. */
export const INTRO_FILE = 'intro.json';
/** Text of the starter intro screen ("New story"); INTRO005 flags it until it's edited. */
export const INTRO_STARTER_TEXT = 'Write the first intro line here.';
/** How long the game's intro takes to fade into the chat (its `timings.intro.fadeOutMs`). */
export const INTRO_FADE_MS = 600;

/** `id` format for characters.json entries. */
export const CONTACT_ID_RE = /^[a-z0-9_]+$/;

// ─── Tags ──────────────────────────────────────────────────────────────────────

/** What an argument refers to; drives validation and inspector forms. */
export type ArgKind = 'contact' | 'reason' | 'duration' | 'ending' | 'id' | 'label';

export interface TagVariant {
  args: ArgKind[];
  /** The last argument takes the rest of the tag text, colons included. */
  restLast?: boolean;
}

export type TagGroup = 'message' | 'status' | 'flow' | 'debug';

export interface TagSpec {
  name: string;
  variants: TagVariant[];
  appliesTo: 'message' | 'any';
  /**
   * The game applies it after showing the message on its line. A tag on a line
   * of its own is attached by Ink to the next message, so it happens after
   * that one.
   */
  afterMessage?: true;
  ui: { label: string; icon: string; group: TagGroup };
}

export const TAG_SPECS: readonly TagSpec[] = [
  {
    name: 'from',
    variants: [{ args: ['contact'] }],
    appliesTo: 'message',
    ui: { label: 'From', icon: 'user', group: 'message' },
  },
  {
    name: 'delay',
    variants: [{ args: ['duration'] }],
    appliesTo: 'message',
    ui: { label: 'Wait before', icon: 'timer', group: 'message' },
  },
  {
    name: 'typing',
    variants: [{ args: ['duration'] }],
    appliesTo: 'message',
    ui: { label: 'Typing time', icon: 'keyboard', group: 'message' },
  },
  {
    name: 'logout',
    variants: [{ args: [] }],
    appliesTo: 'message',
    afterMessage: true,
    ui: { label: 'Goes offline', icon: 'power', group: 'status' },
  },
  {
    name: 'unlock',
    variants: [{ args: ['contact'] }],
    appliesTo: 'any',
    afterMessage: true,
    ui: { label: 'Unlock contact', icon: 'user-plus', group: 'flow' },
  },
  {
    name: 'busy',
    variants: [{ args: ['contact', 'reason'] }, { args: ['contact', 'reason', 'duration'] }],
    appliesTo: 'any',
    afterMessage: true,
    ui: { label: 'Busy', icon: 'clock-pause', group: 'status' },
  },
  {
    name: 'free',
    variants: [{ args: ['contact'] }],
    appliesTo: 'any',
    afterMessage: true,
    ui: { label: 'Free', icon: 'play', group: 'status' },
  },
  {
    name: 'kill',
    variants: [{ args: ['contact'] }],
    appliesTo: 'any',
    afterMessage: true,
    ui: { label: 'Dies', icon: 'skull', group: 'status' },
  },
  {
    name: 'ending',
    variants: [{ args: ['ending'] }],
    appliesTo: 'any',
    ui: { label: 'Ending', icon: 'flag', group: 'flow' },
  },
  {
    name: 'intro',
    variants: [{ args: [] }],
    appliesTo: 'any',
    ui: { label: 'Intro starts', icon: 'film', group: 'flow' },
  },
  {
    name: 'intro_end',
    variants: [{ args: [] }],
    appliesTo: 'any',
    ui: { label: 'Intro ends', icon: 'film-off', group: 'flow' },
  },
  {
    name: 'checkpoint',
    variants: [{ args: ['id'] }, { args: ['id', 'label'], restLast: true }],
    appliesTo: 'any',
    ui: { label: 'Checkpoint', icon: 'bookmark', group: 'debug' },
  },
  {
    name: 'anchor',
    variants: [{ args: ['id'] }, { args: ['id', 'label'], restLast: true }],
    appliesTo: 'any',
    ui: { label: 'Anchor', icon: 'anchor', group: 'debug' },
  },
];

const SPEC_BY_NAME = new Map(TAG_SPECS.map((s) => [s.name, s]));

export function tagSpec(name: string): TagSpec | undefined {
  return SPEC_BY_NAME.get(name);
}

/** Tag kinds whose first argument is a contact id. */
export const CONTACT_TAGS: readonly string[] = TAG_SPECS.filter((s) =>
  s.variants.some((v) => v.args[0] === 'contact'),
).map((s) => s.name);

/** Separator between a tag name and its arguments, and between arguments. */
export const TAG_ARG_SEPARATOR = ':';

export interface ParsedTagText {
  name: string;
  args: string[];
  spec?: TagSpec;
  /** Index into `spec.variants` whose arity and argument formats match, if any. */
  variant?: number;
}

/**
 * Splits a tag body (`busy:sam:hiding:5m`) into name and arguments according
 * to TAG_SPECS. Unknown tags are split on every colon.
 */
export function parseTagText(text: string): ParsedTagText {
  const parts = text.split(TAG_ARG_SEPARATOR).map((p) => p.trim());
  const name = parts[0] ?? '';
  let args = parts.slice(1);
  const spec = tagSpec(name);
  if (!spec) return { name, args };
  const rest = spec.variants.find((v) => v.restLast && args.length >= v.args.length);
  if (rest) {
    const n = rest.args.length;
    // Re-split the original text so the label keeps its exact spacing.
    const raw = text.split(TAG_ARG_SEPARATOR);
    args = [...args.slice(0, n - 1), raw.slice(n).join(TAG_ARG_SEPARATOR).trim()];
  }
  const variant = spec.variants.findIndex((v) => variantMatches(v, args));
  return { name, args, spec, variant: variant >= 0 ? variant : undefined };
}

/** Arity and argument-format check (contact/ending existence is checked elsewhere). */
export function variantMatches(v: TagVariant, args: string[]): boolean {
  if (args.length !== v.args.length) return false;
  return v.args.every((kind, i) => argFormatOk(kind, args[i] ?? ''));
}

export function argFormatOk(kind: ArgKind, value: string): boolean {
  switch (kind) {
    case 'duration':
      return isDuration(value);
    case 'contact':
      return CONTACT_ID_RE.test(value);
    case 'reason':
      return value.length > 0 && !value.includes(TAG_ARG_SEPARATOR);
    case 'ending':
    case 'id':
      return value.length > 0;
    case 'label':
      return true;
  }
}

// ─── Roots ─────────────────────────────────────────────────────────────────────

/** A knot named `<contactId><ROOT_SUFFIX>` is that contact's root. */
export const ROOT_SUFFIX = '_start';

export type RootVia = 'explicit' | 'convention' | 'topDivert';

export interface ResolvedRoot {
  contact: string;
  knot: string;
  via: RootVia;
}

export interface RootInput {
  /** Contacts in characters.json order. */
  characters: ReadonlyArray<{ id: string; startsUnlocked: boolean }>;
  /** Knot names that exist in the story. */
  knots: ReadonlySet<string>;
  /** `// @root <contact> <knot>` entries from the layout block, in file order. */
  explicitRoots: ReadonlyArray<{ contact: string; knot: string }>;
  /** Target of the top-level divert (`-> start`), if any. */
  topDivert?: string;
}

/**
 * Root rule (CLAUDE.md §7.2), checked in order:
 * 1. an explicit `// @root <contactId> <knot>` line (the first one per contact wins);
 * 2. a knot named `<contactId>_start`;
 * 3. for the first `startsUnlocked` character, the target of the top-level divert.
 *
 * Explicit roots are returned even if the knot doesn't exist (validation reports it).
 * Returns roots in characters.json order; contacts without a root are omitted.
 */
export function resolveRoots(input: RootInput): ResolvedRoot[] {
  const firstUnlocked = input.characters.find((c) => c.startsUnlocked)?.id;
  const roots: ResolvedRoot[] = [];
  for (const c of input.characters) {
    const explicit = input.explicitRoots.find((r) => r.contact === c.id);
    if (explicit) {
      roots.push({ contact: c.id, knot: explicit.knot, via: 'explicit' });
      continue;
    }
    const conventional = c.id + ROOT_SUFFIX;
    if (input.knots.has(conventional)) {
      roots.push({ contact: c.id, knot: conventional, via: 'convention' });
      continue;
    }
    if (c.id === firstUnlocked && input.topDivert && input.knots.has(input.topDivert)) {
      roots.push({ contact: c.id, knot: input.topDivert, via: 'topDivert' });
    }
  }
  return roots;
}

/** Whether a tag takes effect after the message on its line (busy, unlock, …). */
export const afterMessage = (name: string): boolean => tagSpec(name)?.afterMessage === true;
