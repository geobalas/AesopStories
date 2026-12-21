/**
 * Play preview: turns the lines inkjs outputs (text + tags) into chat events,
 * following the game contract (docs/INK_FORMAT.md §2, docs/UI_SPEC.md §9).
 * Pure; the tag names and arguments come from src/format/contract.ts.
 */
import { parseTagText } from '../format/contract';
import { formatDuration, parseDuration } from '../format/duration';
import type { Endings } from '../format/files';

/** One line of story output. `knot` is the scene it came from. */
export interface PlayLine {
  text: string;
  tags: string[];
  knot?: string;
}

export type WaitKind = 'delay' | 'typing' | 'busy';
export type SystemTone = 'status' | 'danger' | 'flow' | 'debug';

export type ChatEvent =
  /** A message bubble from a contact. */
  | { t: 'message'; contact: string; text: string; knot?: string }
  /** The reply the player tapped. */
  | { t: 'reply'; text: string; knot?: string }
  /** Time passing: a wait before a message, typing, or a timed busy. */
  | { t: 'wait'; kind: WaitKind; ms: number; text: string; contact?: string; knot?: string }
  /** Status changes, unlocks, debug markers, and lines without a sender. */
  | { t: 'system'; tone: SystemTone; text: string; contact?: string; knot?: string }
  | { t: 'ending'; id: string; title: string; body: string; known: boolean; knot?: string }
  | { t: 'error'; text: string };

export interface EventContext {
  /** Contact id → display name. */
  names: ReadonlyMap<string, string>;
  endings?: Endings;
}

const nameOf = (ctx: EventContext, id: string) => ctx.names.get(id) ?? id;
/** `watching-the-road` → `watching the road`. */
const reasonText = (r: string) => r.replace(/[-_]+/g, ' ').trim();

/** The chat events for one line of output, in the order the game shows them. */
export function lineEvents(line: PlayLine, ctx: EventContext): ChatEvent[] {
  const knot = line.knot;
  const at = knot !== undefined ? { knot } : {};
  const parsed = line.tags.map((raw) => ({ raw: raw.trim(), ...parseTagText(raw.trim()) }));
  const from = parsed.find((p) => p.name === 'from')?.args[0];
  const sender = from !== undefined ? { contact: from } : {};
  const before: ChatEvent[] = [];
  const after: ChatEvent[] = [];
  const endings: ChatEvent[] = [];

  for (const p of parsed) {
    const a0 = p.args[0] ?? '';
    switch (p.name) {
      case 'from':
        break;
      case 'delay':
      case 'typing': {
        const d = parseDuration(a0);
        if (!d) break;
        const text = p.name === 'delay' ? `⏱ ${formatDuration(d)}` : `typing… ${formatDuration(d)}`;
        before.push({ t: 'wait', kind: p.name, ms: d.ms, text, ...sender, ...at });
        break;
      }
      case 'logout':
        if (from !== undefined)
          after.push({
            t: 'system',
            tone: 'status',
            text: `${nameOf(ctx, from)} went offline`,
            contact: from,
            ...at,
          });
        break;
      case 'busy': {
        const reason = p.args[1] ? reasonText(p.args[1]) : '';
        const d = p.args[2] !== undefined ? parseDuration(p.args[2]) : undefined;
        after.push({
          t: 'system',
          tone: 'status',
          text: `${nameOf(ctx, a0)} is busy${reason ? `: ${reason}` : ''}`,
          contact: a0,
          ...at,
        });
        if (d)
          after.push({
            t: 'wait',
            kind: 'busy',
            ms: d.ms,
            text: `⏱ ${formatDuration(d)} (busy)`,
            contact: a0,
            ...at,
          });
        break;
      }
      case 'free':
        after.push({
          t: 'system',
          tone: 'status',
          text: `${nameOf(ctx, a0)} is back`,
          contact: a0,
          ...at,
        });
        break;
      case 'kill':
        after.push({
          t: 'system',
          tone: 'danger',
          text: `${nameOf(ctx, a0)} died`,
          contact: a0,
          ...at,
        });
        break;
      case 'unlock':
        after.push({
          t: 'system',
          tone: 'flow',
          text: `New contact: ${nameOf(ctx, a0)}`,
          contact: a0,
          ...at,
        });
        break;
      case 'ending': {
        const e = ctx.endings?.[a0];
        endings.push({
          t: 'ending',
          id: a0,
          title: e?.title ?? a0,
          body: e?.body ?? '',
          known: e !== undefined,
          ...at,
        });
        break;
      }
      case 'intro':
        after.push({ t: 'system', tone: 'debug', text: 'Intro starts', ...sender, ...at });
        break;
      case 'intro_end':
        after.push({ t: 'system', tone: 'debug', text: 'Intro ends', ...sender, ...at });
        break;
      case 'checkpoint':
      case 'anchor':
        after.push({
          t: 'system',
          tone: 'debug',
          text: `${p.name} ${p.args.filter(Boolean).join(' · ')}`.trim(),
          ...sender,
          ...at,
        });
        break;
      default:
        if (p.raw) after.push({ t: 'system', tone: 'debug', text: `# ${p.raw}`, ...sender, ...at });
    }
  }

  const text = line.text.trim();
  const main: ChatEvent[] = [];
  if (text) {
    main.push(
      from !== undefined
        ? { t: 'message', contact: from, text, ...at }
        : { t: 'system', tone: 'debug', text, ...at },
    );
  }
  return [...before, ...main, ...after, ...endings];
}

/** An event placed in a contact's thread. */
export type ThreadEvent = ChatEvent & { thread: string };

/**
 * Puts each event in a thread (one per contact). Events about a contact go to
 * that contact's thread; replies, errors and lines without a sender go to the
 * thread of the last message (or `start`). Threads are listed in order of
 * first appearance.
 */
export function assignThreads(
  events: readonly ChatEvent[],
  start: string,
): { threads: string[]; items: ThreadEvent[]; current: string } {
  const threads: string[] = [];
  const items: ThreadEvent[] = [];
  let current = start;
  const use = (t: string) => {
    if (!threads.includes(t)) threads.push(t);
    return t;
  };
  for (const e of events) {
    let thread = current;
    if (e.t === 'message') {
      thread = e.contact;
      current = e.contact;
    } else if ((e.t === 'wait' || e.t === 'system') && e.contact !== undefined) {
      // Waits before a message, and a contact's own status, are in their thread;
      // unlocking someone is shown where it happened.
      thread = e.t === 'system' && e.tone === 'flow' ? current : e.contact;
    }
    items.push({ ...e, thread: use(thread) });
  }
  if (threads.length === 0) threads.push(start);
  return { threads, items, current };
}
