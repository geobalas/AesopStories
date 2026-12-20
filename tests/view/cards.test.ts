import { describe, expect, it } from 'vitest';
import type { CardView, CondView, DivertView, ForkView, ItemView, ReplyView } from '../../src/view';
import { UNASSIGNED_LANE, humanizeCondition } from '../../src/view';
import { deriveFixture, deriveSrc } from './helpers';

const anna = deriveFixture('fixtures/anna').view;
const two = deriveFixture('fixtures/two-characters').view;
const card = (v: typeof anna, id: string) => v.cards.find((c) => c.id === id)!;
const kinds = (items: ItemView[]) => items.map((i) => i.kind);

function find<K extends ItemView['kind']>(
  items: ItemView[],
  kind: K,
): Array<Extract<ItemView, { kind: K }>> {
  const out: ItemView[] = [];
  const walk = (list: ItemView[]) => {
    for (const it of list) {
      if (it.kind === kind) out.push(it);
      if (it.kind === 'reply') walk(it.body);
      if (it.kind === 'fork') it.replies.forEach((r) => walk([r]));
      if (it.kind === 'cond') it.tabs.forEach((t) => walk(t.items));
    }
  };
  walk(items);
  return out as Array<Extract<ItemView, { kind: K }>>;
}

describe('view model: anna', () => {
  it('has one card per knot, all in the anna lane', () => {
    expect(anna.cards).toHaveLength(28);
    expect(anna.lanes.map((l) => [l.id, l.name, l.root, l.cards.length])).toEqual([
      ['anna', 'Anna', 'start', 28],
    ]);
    expect(card(anna, 'start').rootOf).toEqual(['anna']);
    expect(card(anna, 'start').color).toBe('#A65D57');
  });

  it('hub: a cycle badge and five reply bubbles with targets and condition chips', () => {
    const hub = card(anna, 'hub');
    expect(hub.cycleVariants).toBe(4);
    const replies = hub.items.filter((i): i is ReplyView => i.kind === 'reply');
    expect(replies.map((r) => [r.target?.name, r.condition, r.once])).toEqual([
      ['a_barricade', undefined, false],
      ['b_escape', undefined, false],
      ['c_body', 'body_location is main and not searched_body', false],
      ['c_body', 'body_location is main and searched_body', false],
      ['d_weapon', 'weapon is none', false],
    ]);
    expect(replies.every((r) => r.handle !== undefined)).toBe(true);
  });

  it('start: replies that rejoin at a gather become forks', () => {
    const forks = card(anna, 'start').items.filter((i): i is ForkView => i.kind === 'fork');
    expect(forks).toHaveLength(4);
    expect(forks[0]!.layout).toBe('columns');
    expect(forks[0]!.replies.map((r) => [r.label, r.once, kinds(r.body)])).toEqual([
      ["I'm here. Are you okay?", true, ['message', 'message', 'message']],
      ['Who is this?', true, ['message', 'message']],
    ]);
  });

  it('visit conditionals show "1st visit" / "later" tabs', () => {
    const cond = card(anna, 'a_barricade').items[0] as CondView;
    expect(cond.visit).toBe(true);
    expect(cond.tabs.map((t) => t.label)).toEqual(['1st visit', 'later']);
    expect(cond.tabKey).toBe('a_barricade#0');
    const ec = card(anna, 'e_moving').items.find((i) => i.kind === 'cond') as CondView;
    expect(ec.tabs.map((t) => t.label)).toEqual(['if body_location is loading_bay', 'otherwise']);
  });

  it('wait rows: delays above, busy below', () => {
    const a = card(anna, 'a_storage').items[0] as CondView;
    expect(kinds(a.tabs[0]!.items).slice(0, 3)).toEqual(['message', 'wait', 'message']);
    expect(a.tabs[0]!.items[1]).toMatchObject({
      kind: 'wait',
      icon: 'busy',
      text: '4m · checking-storage',
    });
  });

  it('back-edges, conditional diverts and endings', () => {
    const fs = card(anna, 'f_search').items.filter((i): i is DivertView => i.kind === 'divert');
    expect(
      fs.map((d) => [d.target.name, d.target.conditional, d.target.label, d.target.back]),
    ).toEqual([
      ['j_event', true, 'post_barricade', false],
      ['hub', false, undefined, true],
    ]);
    const end = card(anna, 'end_school').items.at(-1)!;
    expect(end).toMatchObject({
      kind: 'end',
      text: 'Ending: The School on the Hill',
      endingId: 'school',
    });
    expect(find(card(anna, 'end_school').items, 'divert')).toEqual([]);
    expect(card(anna, 'f_search').items[0]).toMatchObject({
      kind: 'fact',
      text: 'set searched_body → true',
    });
    expect(card(two, 'marek_stay').items[0]).toMatchObject({
      kind: 'fact',
      text: 'increase marek_trusts by 1',
    });
    const dec = deriveSrc('VAR n = 0\n=== a ===\n~ n -= 2\n~ n--\n-> END\n').view;
    expect(
      card(dec, 'a')
        .items.slice(0, 2)
        .map((i) => (i as { text: string }).text),
    ).toEqual(['decrease n by 2', 'decrease n by 1']);
  });

  it('records where handles sit inside condition tabs', () => {
    const ab = card(anna, 'after_barricade');
    const cond = ab.items.find((i) => i.kind === 'cond') as CondView;
    const divert = cond.tabs[0]!.items[0] as DivertView;
    expect(divert.handle).toBeDefined();
    expect(anna.handleAncestors.get(divert.handle!)).toEqual([
      { tabKey: 'after_barricade#0', tab: 0, handle: cond.handle },
    ]);
  });

  it('edges skip END and keep back-edges flagged', () => {
    expect(anna.edges).toHaveLength(49); // 52 graph edges minus three to END
    expect(anna.edges.filter((e) => e.back)).toHaveLength(7);
    expect(anna.edges.find((e) => e.source === 'f_search' && e.target === 'j_event')).toMatchObject(
      {
        conditional: true,
        label: 'post_barricade',
      },
    );
  });
});

describe('view model: two-characters', () => {
  it('has two lanes in characters.json order with their roots', () => {
    expect(two.lanes.map((l) => [l.id, l.root, l.cards])).toEqual([
      ['anna', 'start', ['start', 'anna_wait', 'anna_wait_again', 'anna_relief']],
      ['marek', 'marek_start', ['marek_start', 'marek_stay', 'marek_hide', 'marek_run']],
    ]);
  });

  it('colors cross-lane and unlock edges with the target lane', () => {
    const unlock = two.edges.find((e) => e.kind === 'unlock')!;
    expect(unlock).toMatchObject({ source: 'start', target: 'marek_start', color: '#3E7C8C' });
    const cross = two.edges.find((e) => e.source === 'marek_hide')!;
    expect(cross).toMatchObject({ target: 'anna_relief', crossLane: true, color: '#A65D57' });
  });

  it('shows status rows and chips for every message tag', () => {
    const items = two.cards.flatMap((c: CardView) => [
      ...find(c.items, 'wait'),
      ...find(c.items, 'message').flatMap((m) => m.chips),
    ]);
    const texts = items.map((i) => ('icon' in i ? `${i.icon}:${i.text}` : i.text));
    expect(texts).toEqual(
      expect.arrayContaining([
        'busy:busy · hiding (until freed)',
        'delay:20m',
        'free:free',
        'offline:offline',
        'busy:10m · watching-the-road',
        'delay:2m',
        'unlock Marek',
        'typing 4s',
        'typing 6s',
        'checkpoint marek_run',
        'Marek dies',
      ]),
    );
  });
});

describe('view model: edge cases', () => {
  it('puts lane-less scenes in an Unassigned lane, and shows raw blocks and sections', () => {
    const v = deriveSrc('=== k ===\n<- thread\n= s\n~ temp x = 1\n-> nowhere\n-> DONE\n').view;
    expect(v.lanes.map((l) => l.id)).toEqual([UNASSIGNED_LANE]);
    expect(kinds(v.cards[0]!.items)).toEqual(['raw', 'section', 'logic', 'divert', 'divert']);
    const [missing, done] = v.cards[0]!.items.slice(3) as DivertView[];
    expect(missing!.target.kind).toBe('missing');
    expect(done!.target.kind).toBe('done');
  });

  it('first-message delay becomes the incoming wait on edges', () => {
    const v = deriveSrc('=== a ===\n-> b\n=== b ===\nHi # from:x # delay:5m\n').view;
    expect(v.cards[1]!.incomingWait).toBe('5m');
    expect(v.edges[0]!.label).toBe('⏱ 5m');
  });

  it('nested forks stack; reply body diverts become the reply target', () => {
    const v = deriveSrc(
      '=== k ===\n* [a]\n  ** [x]\n     X\n  ** [y]\n  --\n  -> k\n* [b]\n-\nDone\n',
    ).view;
    const fork = v.cards[0]!.items[0] as ForkView;
    expect(fork.layout).toBe('columns');
    const inner = fork.replies[0]!.body[0] as ForkView;
    expect(inner.layout).toBe('stacked');
    expect(fork.replies[0]!.target?.name).toBe('k');
  });

  it('bubble text shows the first variant of a sequence and readable inline conditions', () => {
    const v = deriveSrc('=== k ===\n{&One|Two} and {name}. {flag: yes|no} # from:x\n').view;
    expect((v.cards[0]!.items[0] as { text: string }).text).toBe(
      'One ↻ and {name}. [if flag: yes / no]',
    );
    const hub = card(anna, 'hub').items[0] as { text: string };
    expect(hub.text).toBe('So what do I do? ↻');
  });

  it('humanizes conditions', () => {
    expect(humanizeCondition('weapon == "none"')).toBe('weapon is none');
    expect(humanizeCondition('a != 1  and  b')).toBe('a is not 1 and b');
  });
});

describe('view model: item places', () => {
  it('knows the card and condition tabs of every item', () => {
    const d = deriveFixture('fixtures/anna');
    const knot = d.analysis.story.knots.find((k) => k.name === 'a_barricade')!;
    const cond = knot.body[0]!;
    expect(cond.t).toBe('cond');
    if (cond.t !== 'cond') return;
    const later = cond.branches[1]!.body[0]!;
    expect(d.view.itemPlaces.get(later.cstId)).toEqual({
      card: 'a_barricade',
      tabs: [{ tabKey: 'a_barricade#0', tab: 1 }],
    });
    expect(d.view.itemPlaces.get(cond.cstId)).toEqual({ card: 'a_barricade', tabs: [] });
  });

  it('rows carry the model items they show', () => {
    const v = deriveSrc(
      '=== k ===\nHi # from:x # busy:x:nap:5m\n# ending:home\n-> END\n* [a] -> k\n* [b] -> k\n',
    ).view;
    const [msg, wait, end, a, b] = v.cards[0]!.items;
    expect(end!.srcs).toHaveLength(2);
    expect(a!.srcs).toEqual([(a as ReplyView).cstId]);
    expect(b!.srcs).toEqual([(b as ReplyView).cstId]);
    expect(wait!.srcs).toEqual(msg!.srcs);
  });

  it('replies in a side-by-side group carry their own item', () => {
    const v = deriveSrc('=== k ===\n* [a]\n  A # from:x\n* [b]\n  B # from:x\n-\n-> END\n').view;
    const fork = v.cards[0]!.items[0]!;
    expect(fork.kind).toBe('fork');
    if (fork.kind !== 'fork') return;
    expect(fork.replies.map((r) => r.srcs)).toEqual(fork.replies.map((r) => [r.cstId]));
  });
});
