/**
 * View model: what the canvas shows, derived from the Story model and graph.
 * Pure. React components only render these objects (docs/UI_SPEC.md §3–5).
 */
import { formatDuration, parseDuration } from '../format/duration';
import type { Character, Endings } from '../format/files';
import type {
  Analysis,
  ChoiceItem,
  DivertTarget,
  Edge,
  InlineText,
  Item,
  MessageItem,
  Tag,
} from '../semantics';
import { factChangeOf } from '../semantics';

export const UNASSIGNED_LANE = '__unassigned';
export const UNKNOWN_COLOR = '#8A8F98';

export interface ChipView {
  key: string;
  tone: 'flow' | 'status' | 'danger' | 'debug' | 'unknown';
  text: string;
  title?: string;
}

export interface TargetView {
  name: string;
  kind: 'scene' | 'end' | 'done' | 'missing';
  back: boolean;
  conditional: boolean;
  label?: string;
}

interface Base {
  key: string;
  /** Model items this row shows (for selecting it from a problem). */
  srcs?: number[];
}

export interface MessageView extends Base {
  kind: 'message';
  cstId: number;
  from?: string;
  senderName?: string;
  color: string;
  showSender: boolean;
  text: string;
  chips: ChipView[];
  target?: TargetView;
  handle?: string;
}
export interface WaitView extends Base {
  kind: 'wait';
  icon: 'delay' | 'busy' | 'free' | 'offline';
  text: string;
}
export interface ReplyView extends Base {
  kind: 'reply';
  cstId: number;
  label: string;
  once: boolean;
  condition?: string;
  target?: TargetView;
  body: ItemView[];
  chips: ChipView[];
  handle?: string;
}
export interface ForkView extends Base {
  kind: 'fork';
  replies: ReplyView[];
  layout: 'columns' | 'stacked';
  rejoinLabel?: string;
  /** The rejoin point (gather) drawn as the fork's rejoin line. */
  rejoinId: number;
}
export interface CondTabView {
  label: string;
  title: string;
  items: ItemView[];
}
export interface CondView extends Base {
  kind: 'cond';
  cstId: number;
  /** Stable key for remembering the selected tab. */
  tabKey: string;
  visit: boolean;
  tabs: CondTabView[];
  handle: string;
}
export interface FactView extends Base {
  kind: 'fact';
  text: string;
}
export interface LogicView extends Base {
  kind: 'logic';
  text: string;
}
export interface DivertView extends Base {
  kind: 'divert';
  target: TargetView;
  handle?: string;
}
export interface EndView extends Base {
  kind: 'end';
  text: string;
  endingId?: string;
}
export interface ChipsView extends Base {
  kind: 'chips';
  chips: ChipView[];
  handle?: string;
}
export interface RawView extends Base {
  kind: 'raw';
  text: string;
}
export interface SectionView extends Base {
  kind: 'section';
  name: string;
}
export interface RejoinView extends Base {
  kind: 'rejoin';
  label?: string;
}

export type ItemView =
  | MessageView
  | WaitView
  | ReplyView
  | ForkView
  | CondView
  | FactView
  | LogicView
  | DivertView
  | EndView
  | ChipsView
  | RawView
  | SectionView
  | RejoinView;

export interface CardView {
  id: string;
  name: string;
  lane: string;
  color: string;
  /** Contacts whose conversation starts here. */
  rootOf: string[];
  cycleVariants?: number;
  /** Delay of the first message, shown on incoming edges. */
  incomingWait?: string;
  items: ItemView[];
  hasParams: boolean;
}

export interface LaneView {
  id: string;
  name: string;
  color: string;
  root?: string;
  cards: string[];
}

export interface EdgeView {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
  kind: Edge['kind'];
  conditional: boolean;
  label?: string;
  back: boolean;
  crossLane: boolean;
  /** Color for cross-lane and unlock edges (the target lane's color). */
  color?: string;
  /** The line or reply the divert is written on (to clear it); none for unlock edges. */
  divertItem?: number;
}

/** Where a handle sits inside condition tabs: outermost first. */
export type HandleAncestors = Array<{ tabKey: string; tab: number; handle: string }>;

export interface StoryView {
  cards: CardView[];
  lanes: LaneView[];
  edges: EdgeView[];
  /** Handle id → enclosing condition tabs, for routing edges from hidden tabs. */
  handleAncestors: Map<string, HandleAncestors>;
  /** Model item cstId → its card and enclosing condition tabs (outermost first). */
  itemPlaces: Map<number, ItemPlace>;
}

export interface ItemPlace {
  card: string;
  tabs: Array<{ tabKey: string; tab: number }>;
}

export interface ViewInput {
  analysis: Analysis;
  characters?: Character[];
  endings?: Endings;
}

export const handleId = (cstId: number) => `h${cstId}`;

/** Makes a condition readable: `weapon == "none"` → `weapon is none`. */
export function humanizeCondition(text: string): string {
  return text
    .replace(/\s*!=\s*/g, ' is not ')
    .replace(/\s*==\s*/g, ' is ')
    .replace(/"([^"]*)"/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Text for a bubble: sequences show their first variant with a ↻ marker (all
 * variants are in the inspector); other constructs show as written.
 */
export function displayText(text: InlineText): string {
  let out = '';
  for (const s of text.segments) {
    if (s.k === 'text') out += s.text;
    else if (s.k === 'interp') out += `{${s.name}}`;
    else if (s.k === 'seq') {
      const first = s.variants[0] ? displayText(s.variants[0]) : '';
      out += s.variants.length > 1 ? `${first} ↻` : first;
    } else if (s.k === 'cond') {
      out += `[if ${humanizeCondition(s.condition.text)}: ${s.branches.map(displayText).join(' / ')}]`;
    } else if (s.k === 'raw') out += s.text;
  }
  return out.replace(/\s+/g, ' ').trim();
}

const durationText = (d: string | undefined) => {
  const parsed = d !== undefined ? parseDuration(d) : undefined;
  return parsed ? formatDuration(parsed) : (d ?? '?');
};

class CardBuilder {
  private readonly handles = new Set<string>();
  private readonly ancestors: HandleAncestors = [];
  private condIndex = 0;

  constructor(
    private readonly knot: string,
    private readonly ctx: {
      edgesFrom: Map<number, Edge[]>;
      colors: Map<string, string>;
      names: Map<string, string>;
      endings?: Endings;
      handleAncestors: Map<string, HandleAncestors>;
      itemPlaces: Map<number, ItemPlace>;
    },
  ) {}

  /**
   * Claims a handle for an item that has outgoing edges (once per card).
   * Replies always get one, so they can be wired by dragging.
   */
  private handle(cstId: number, always = false): string | undefined {
    if (!always && !this.ctx.edgesFrom.has(cstId)) return undefined;
    const id = handleId(cstId);
    if (this.handles.has(id)) return undefined;
    this.handles.add(id);
    this.ctx.handleAncestors.set(id, [...this.ancestors]);
    return id;
  }

  private target(
    t: DivertTarget,
    fromItem: number,
    conditional: boolean,
    label?: string,
  ): TargetView {
    if (t.kind === 'end') return { name: 'END', kind: 'end', back: false, conditional, label };
    if (t.kind === 'done') return { name: 'DONE', kind: 'done', back: false, conditional, label };
    if (t.kind === 'unknown')
      return { name: t.raw, kind: 'missing', back: false, conditional, label };
    const edge = this.ctx.edgesFrom.get(fromItem)?.find((e) => e.to === t.knot);
    return {
      name: t.knot ?? t.raw,
      kind: 'scene',
      back: edge?.backEdge ?? false,
      conditional,
      label,
    };
  }

  private chips(tags: Tag[], key: string): ChipView[] {
    const out: ChipView[] = [];
    tags.forEach((t, i) => {
      const k = `${key}-t${i}`;
      const a0 = t.args[0] ?? '';
      switch (t.name) {
        case 'from':
        case 'delay':
        case 'busy':
        case 'free':
        case 'logout':
        case 'ending':
          return; // shown as sender, wait rows or end rows
        case 'typing':
          out.push({ key: k, tone: 'status', text: `typing ${durationText(a0)}` });
          return;
        case 'unlock':
          out.push({ key: k, tone: 'flow', text: `unlock ${this.ctx.names.get(a0) ?? a0}` });
          return;
        case 'kill':
          out.push({ key: k, tone: 'danger', text: `${this.ctx.names.get(a0) ?? a0} dies` });
          return;
        case 'checkpoint':
        case 'anchor':
          out.push({ key: k, tone: 'debug', text: `${t.name} ${a0}`, title: t.args[1] });
          return;
        case 'intro':
        case 'intro_end':
          out.push({
            key: k,
            tone: 'debug',
            text: t.name === 'intro' ? 'intro starts' : 'intro ends',
          });
          return;
        default:
          out.push({ key: k, tone: 'unknown', text: `# ${t.raw}` });
      }
    });
    return out;
  }

  /** Wait rows for tags (INK_FORMAT §2.3). */
  private waits(tags: Tag[], key: string, where: 'above' | 'below'): WaitView[] {
    const out: WaitView[] = [];
    tags.forEach((t, i) => {
      const k = `${key}-w${i}`;
      if (where === 'above' && t.name === 'delay') {
        out.push({ key: k, kind: 'wait', icon: 'delay', text: durationText(t.args[0]) });
      }
      if (where !== 'below') return;
      if (t.name === 'busy') {
        const reason = t.args[1] ?? '';
        const text =
          t.args.length >= 3
            ? `${durationText(t.args[2])} · ${reason}`
            : `busy · ${reason} (until freed)`;
        out.push({ key: k, kind: 'wait', icon: 'busy', text });
      } else if (t.name === 'free') {
        out.push({ key: k, kind: 'wait', icon: 'free', text: 'free' });
      } else if (t.name === 'logout') {
        out.push({ key: k, kind: 'wait', icon: 'offline', text: 'offline' });
      }
    });
    return out;
  }

  private endRow(key: string, endingId?: string): EndView {
    if (endingId === undefined) return { key, kind: 'end', text: 'End' };
    const title = this.ctx.endings?.[endingId]?.title ?? endingId;
    return { key, kind: 'end', text: `Ending: ${title}`, endingId };
  }

  private message(
    m: MessageItem,
    owner: number | undefined,
    prevSender: { v?: string },
  ): ItemView[] {
    const key = `m${m.cstId}`;
    const from = m.from;
    const view: MessageView = {
      key,
      kind: 'message',
      cstId: m.cstId,
      from,
      senderName: from !== undefined ? (this.ctx.names.get(from) ?? from) : undefined,
      color: (from !== undefined && this.ctx.colors.get(from)) || UNKNOWN_COLOR,
      showSender: from !== prevSender.v,
      text: displayText(m.text),
      chips: this.chips(m.tags, key),
      target: m.divert ? this.target(m.divert, owner ?? m.cstId, false) : undefined,
      handle: this.handle(m.cstId),
    };
    prevSender.v = from;
    return [...this.waits(m.tags, key, 'above'), view, ...this.waits(m.tags, key, 'below')];
  }

  private reply(c: ChoiceItem): ReplyView {
    const key = `r${c.cstId}`;
    let body = c.body;
    let target = c.divert ? this.target(c.divert, c.cstId, false) : undefined;
    const last = body[body.length - 1];
    if (!target && last?.t === 'divert') {
      target = this.target(last.target, c.cstId, false);
      body = body.slice(0, -1);
    }
    return {
      key,
      kind: 'reply',
      cstId: c.cstId,
      label: c.label || '(no label)',
      once: !c.sticky,
      condition: c.condition ? humanizeCondition(c.condition.text) : undefined,
      target,
      body: this.items(body, c.cstId),
      chips: this.chips(c.tags, key),
      handle: this.handle(c.cstId, true),
    };
  }

  items(items: Item[], owner: number | undefined): ItemView[] {
    const out: ItemView[] = [];
    const prevSender: { v?: string } = {};
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!;
      const first = i;
      const start = out.length;
      switch (it.t) {
        case 'message':
          out.push(...this.message(it, owner, prevSender));
          break;
        case 'tagline': {
          const key = `t${it.cstId}`;
          const ending = it.tags.find((t) => t.name === 'ending');
          const chips = this.chips(it.tags, key);
          out.push(...this.waits(it.tags, key, 'below'));
          if (chips.length > 0)
            out.push({ key, kind: 'chips', chips, handle: this.handle(it.cstId) });
          if (ending) {
            const next = items[i + 1];
            if (next?.t === 'divert' && next.target.kind === 'end') i++;
            out.push(this.endRow(`${key}-end`, ending.args[0]));
          }
          break;
        }
        case 'choice': {
          let j = i;
          while (items[j]?.t === 'choice') j++;
          const run = items.slice(i, j) as ChoiceItem[];
          const gather = items[j];
          if (gather?.t === 'gather' && run.some((c) => c.body.length > 0)) {
            out.push({
              key: `f${run[0]!.cstId}`,
              kind: 'fork',
              replies: run.map((c) => this.reply(c)),
              // Side-by-side only at the top of a card; nested forks would be too narrow.
              layout: run.length <= 3 && owner === undefined ? 'columns' : 'stacked',
              rejoinLabel: gather.labelName,
              rejoinId: gather.cstId,
            });
            i = j; // the gather is drawn as the fork's rejoin line
          } else {
            out.push(...run.map((c) => this.reply(c)));
            i = j - 1;
          }
          prevSender.v = undefined;
          break;
        }
        case 'gather':
          out.push({ key: `g${it.cstId}`, kind: 'rejoin', label: it.labelName });
          prevSender.v = undefined;
          break;
        case 'set': {
          const { mode, value } = factChangeOf(it.op, it.expr);
          const text =
            mode === 'set'
              ? `set ${it.varName} → ${value}`
              : `${mode === 'add' ? 'increase' : 'decrease'} ${it.varName} by ${value}`;
          out.push({ key: `s${it.cstId}`, kind: 'fact', text });
          break;
        }
        case 'logic':
          out.push({ key: `l${it.cstId}`, kind: 'logic', text: `~ ${it.code}` });
          break;
        case 'divert':
          if (it.target.kind === 'end') out.push(this.endRow(`d${it.cstId}`));
          else {
            out.push({
              key: `d${it.cstId}`,
              kind: 'divert',
              target: this.target(it.target, owner ?? it.cstId, false),
              handle: owner === undefined ? this.handle(it.cstId) : undefined,
            });
          }
          break;
        case 'cond':
          if (it.inline) {
            it.branches.forEach((b, bi) => {
              const d = b.body[0];
              if (d?.t !== 'divert') return;
              const label = b.isElse ? 'otherwise' : humanizeCondition(b.condition?.text ?? '');
              out.push({
                key: `c${it.cstId}-${bi}`,
                kind: 'divert',
                target: this.target(d.target, owner ?? d.cstId, true, label),
                handle: owner === undefined ? this.handle(d.cstId) : undefined,
              });
            });
          } else {
            const index = this.condIndex++;
            const tabKey = `${this.knot}#${index}`;
            const handle = handleId(it.cstId);
            const tabs = it.branches.map((b, ti) => {
              this.ancestors.push({ tabKey, tab: ti, handle });
              const label =
                it.kind === 'visit'
                  ? (ti === 0) === (it.visitFirst === 'first')
                    ? '1st visit'
                    : 'later'
                  : b.isElse
                    ? 'otherwise'
                    : `if ${humanizeCondition(b.condition?.text ?? '')}`;
              const tab: CondTabView = {
                label,
                title: b.isElse ? 'else' : (b.condition?.text ?? ''),
                items: this.items(b.body, owner),
              };
              this.ancestors.pop();
              return tab;
            });
            out.push({
              key: `c${it.cstId}`,
              kind: 'cond',
              cstId: it.cstId,
              tabKey,
              visit: it.kind === 'visit',
              tabs,
              handle,
            });
          }
          prevSender.v = undefined;
          break;
        case 'raw':
          out.push({ key: `x${it.cstId}`, kind: 'raw', text: it.text.replace(/\r?\n$/, '') });
          break;
      }
      // Remember which model items each new row shows, and where they sit.
      const ids = items.slice(first, i + 1).map((x) => x.cstId);
      const tabs = this.ancestors.map(({ tabKey, tab }) => ({ tabKey, tab }));
      for (const id of ids) this.ctx.itemPlaces.set(id, { card: this.knot, tabs });
      for (let v = start; v < out.length; v++) {
        const view = out[v]!;
        // Rows with their own cstId (messages, replies, conditions) are selected by it.
        view.srcs = 'cstId' in view ? [view.cstId] : view.kind === 'fork' ? [] : ids;
        if (view.kind === 'fork') for (const r of view.replies) r.srcs ??= [r.cstId];
      }
    }
    return out;
  }
}

/** Builds everything the canvas shows. */
export function buildView(input: ViewInput): StoryView {
  const { story, graph } = input.analysis;
  const chars = input.characters;
  const colors = new Map<string, string>((chars ?? []).map((c) => [c.id, c.avatarColor]));
  const names = new Map<string, string>((chars ?? []).map((c) => [c.id, c.name]));

  const edgesFrom = new Map<number, Edge[]>();
  for (const e of graph.edges) {
    const list = edgesFrom.get(e.fromItem);
    if (list) list.push(e);
    else edgesFrom.set(e.fromItem, [e]);
  }
  const handleAncestors = new Map<string, HandleAncestors>();
  const itemPlaces = new Map<number, ItemPlace>();
  const laneId = (knot: string) => graph.lanes.get(knot) ?? UNASSIGNED_LANE;
  const laneColor = (lane: string) => colors.get(lane) ?? UNKNOWN_COLOR;

  const seen = new Set<string>();
  const cards: CardView[] = [];
  for (const k of story.knots) {
    if (seen.has(k.name)) continue;
    seen.add(k.name);
    const b = new CardBuilder(k.name, {
      edgesFrom,
      colors,
      names,
      endings: input.endings,
      handleAncestors,
      itemPlaces,
    });
    const items = b.items(k.body, undefined);
    for (const s of k.stitches) {
      items.push({ key: `sec${s.cstId}`, kind: 'section', name: s.name });
      items.push(...b.items(s.body, undefined));
    }
    const firstMsg = k.body.find((i): i is MessageItem => i.t === 'message');
    const first = k.body[0];
    const seg =
      first?.t === 'message' && first.text.segments.length === 1
        ? first.text.segments[0]
        : undefined;
    const delay = firstMsg?.tags.find((t) => t.name === 'delay')?.args[0];
    cards.push({
      id: k.name,
      name: k.name,
      lane: laneId(k.name),
      color: laneColor(laneId(k.name)),
      rootOf: graph.roots.filter((r) => r.knot === k.name).map((r) => r.contact),
      cycleVariants: seg?.k === 'seq' ? seg.variants.length : undefined,
      incomingWait: delay !== undefined && firstMsg === first ? durationText(delay) : undefined,
      items,
      hasParams: k.hasParams,
    });
  }

  // Lanes: characters.json order, then other senders, then Unassigned.
  const lanes: LaneView[] = [];
  const laneIds: string[] = (chars ?? []).map((c) => c.id);
  for (const c of cards)
    if (c.lane !== UNASSIGNED_LANE && !laneIds.includes(c.lane)) laneIds.push(c.lane);
  for (const id of laneIds) {
    lanes.push({
      id,
      name: names.get(id) ?? id,
      color: laneColor(id),
      root: graph.roots.find((r) => r.contact === id)?.knot,
      cards: cards.filter((c) => c.lane === id).map((c) => c.id),
    });
  }
  const unassigned = cards.filter((c) => c.lane === UNASSIGNED_LANE).map((c) => c.id);
  if (unassigned.length > 0) {
    lanes.push({
      id: UNASSIGNED_LANE,
      name: 'Unassigned',
      color: UNKNOWN_COLOR,
      cards: unassigned,
    });
  }

  const cardIds = new Set(cards.map((c) => c.id));
  const waitOf = new Map(cards.map((c) => [c.id, c.incomingWait]));
  const edges: EdgeView[] = graph.edges
    .filter((e) => !e.missing && !e.internal && cardIds.has(e.to))
    .map((e) => {
      const wait = waitOf.get(e.to);
      const parts = [
        e.label ? humanizeCondition(e.label) : undefined,
        wait ? `⏱ ${wait}` : undefined,
      ];
      const label = parts.filter(Boolean).join(' · ') || undefined;
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        sourceHandle: handleId(e.fromItem),
        kind: e.kind,
        conditional: e.conditional,
        label,
        back: e.backEdge,
        crossLane: e.crossLane,
        color: e.crossLane || e.kind === 'unlock' ? laneColor(laneId(e.to)) : undefined,
        ...(e.divertItem !== undefined ? { divertItem: e.divertItem } : {}),
      };
    });

  return { cards, lanes, edges, handleAncestors, itemPlaces };
}
