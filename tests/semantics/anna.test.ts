import { describe, expect, it } from 'vitest';
import type { ChoiceItem, CondItem, Item } from '../../src/semantics';
import { analyseFixture, describeEdge } from './helpers';

const a = analyseFixture('fixtures/anna');
const knot = (name: string) => a.story.knots.find((k) => k.name === name)!;

describe('anna: story model', () => {
  it('lists every knot in source order', () => {
    expect(a.story.knots.map((k) => k.name)).toEqual([
      'start',
      'hub',
      'a_barricade',
      'a_shelving',
      'a_storage',
      'barricade_front',
      'barricade_storage',
      'after_barricade',
      'c_body',
      'f_search',
      'e_move',
      'e_moving',
      'd_weapon',
      'd_products',
      'd_storage',
      'b_escape',
      'b_roof',
      'roof_down',
      'b_backpack',
      'b_loading',
      'loading_zombie',
      'roof_forced',
      'ladder_choice',
      'j_event',
      'j_roof',
      'end_school',
      'end_hospital',
      'end_roof',
    ]);
  });

  it('reads the variables and the top-level divert', () => {
    expect(a.story.vars.map((v) => `${v.name}=${v.value}`)).toEqual([
      'has_keys=false',
      'searched_body=false',
      'body_location="main"',
      'weapon="none"',
      'has_backpack=false',
      'scouted_roof=false',
      'barricade_spot="none"',
      'post_barricade=false',
    ]);
    expect(a.story.topDivert).toBe('start');
  });

  it("hub's five replies map to the right targets with the right conditions", () => {
    const replies = knot('hub').body.filter((i): i is ChoiceItem => i.t === 'choice');
    expect(replies.map((c) => [c.label, c.divert?.raw, c.condition?.text, c.sticky])).toEqual([
      ['Stay there. Barricade yourself in, you have food.', 'a_barricade', undefined, true],
      ["You can't sleep there. You need to get out.", 'b_escape', undefined, true],
      ['Go check on Gary.', 'c_body', 'body_location == "main" and not searched_body', true],
      [
        'Go back to Gary. Move him out of sight.',
        'c_body',
        'body_location == "main" and searched_body',
        true,
      ],
      ['Find something to defend yourself with.', 'd_weapon', 'weapon == "none"', true],
    ]);
    expect(replies[2]!.condition?.refs).toEqual(['body_location', 'searched_body']);
    const hubEdges = a.graph.outgoing.get('hub')!;
    expect(hubEdges.map((e) => [e.to, e.kind, e.choiceCondition])).toEqual(
      replies.map((c) => [c.divert?.raw, 'choice', c.condition?.text]),
    );
    expect(hubEdges.map((e) => e.fromItem)).toEqual(replies.map((c) => c.cstId));
  });

  it('a_barricade, a_storage, c_body and b_escape open with visit conditionals', () => {
    for (const name of ['a_barricade', 'a_storage', 'c_body', 'b_escape']) {
      const first = knot(name).body[0] as CondItem;
      expect(first.t, name).toBe('cond');
      expect(first.kind, name).toBe('visit');
      expect(first.visitFirst, name).toBe('first');
      expect(first.branches.map((b) => b.isElse)).toEqual([false, true]);
    }
    const other = knot('b_roof').body[0] as CondItem;
    expect(other.kind).toBe('if');
    const multi = knot('j_event').body.find(
      (i) => i.t === 'cond' && i.kind === 'switch',
    ) as CondItem;
    expect(multi.branches.map((b) => b.condition?.text ?? 'else')).toEqual([
      'weapon == "cleaver"',
      'weapon == "pry_bar"',
      'else',
    ]);
  });

  it('builds messages with senders and parsed tags', () => {
    const msg = knot('a_storage').body[0] as CondItem;
    const first = msg.branches[0]!.body[0] as Extract<Item, { t: 'message' }>;
    expect(first.from).toBe('anna');
    expect(first.text.plain).toBe("Okay. Let me go look. Don't go anywhere.");
    expect(first.tags.map((t) => [t.name, t.args, t.variant])).toEqual([
      ['from', ['anna'], 0],
      ['busy', ['anna', 'checking-storage', '4m'], 1],
    ]);
    const cycle = knot('hub').body[0] as Extract<Item, { t: 'message' }>;
    expect(cycle.text.segments[0]).toMatchObject({ k: 'seq', seqType: 'cycle' });
    const set = knot('f_search').body[0]!;
    expect(set).toMatchObject({ t: 'set', varName: 'searched_body', op: '=', expr: 'true' });
  });
});

describe('anna: graph', () => {
  it('has exactly these edges, in source order', () => {
    expect(a.graph.edges.map(describeEdge)).toEqual([
      'start -> hub',
      'hub -> a_barricade',
      'hub -> b_escape',
      'hub -> c_body',
      'hub -> c_body',
      'hub -> d_weapon',
      'a_barricade -> a_shelving',
      'a_barricade -> a_storage',
      'a_barricade -> b_escape',
      'a_shelving -> barricade_front',
      'a_shelving -> a_storage',
      'a_storage -> barricade_storage',
      'a_storage -> a_shelving !back',
      'barricade_front -> after_barricade',
      'barricade_storage -> after_barricade',
      'after_barricade -> j_event ?body_location != "main" and weapon != "none"',
      'after_barricade -> c_body',
      'after_barricade -> d_weapon',
      'c_body -> f_search',
      'c_body -> e_move',
      'f_search -> j_event ?post_barricade',
      'f_search -> hub !back',
      'e_move -> e_moving',
      'e_move -> e_moving',
      'e_moving -> j_event ?post_barricade',
      'e_moving -> hub !back',
      'd_weapon -> d_products',
      'd_weapon -> d_storage',
      'd_products -> j_event ?post_barricade',
      'd_products -> hub !back',
      'd_storage -> j_event ?post_barricade',
      'd_storage -> hub !back',
      'b_escape -> b_roof',
      'b_escape -> b_backpack',
      'b_escape -> b_loading',
      'b_roof -> roof_down',
      'b_roof -> ladder_choice',
      'roof_down -> hub !back',
      'b_backpack -> hub !back',
      'b_loading -> loading_zombie ?body_location == "loading_bay"',
      'b_loading -> end_school',
      'loading_zombie -> roof_forced',
      'roof_forced -> ladder_choice ?has_keys',
      'roof_forced -> end_roof ?else',
      'ladder_choice -> end_school',
      'ladder_choice -> end_hospital',
      'j_event -> j_roof',
      'j_event -> b_loading',
      'j_roof -> roof_forced',
      'end_school -> END',
      'end_hospital -> END',
      'end_roof -> END',
    ]);
    expect(a.graph.edges).toHaveLength(52);
  });

  it('every -> hub return is a back-edge', () => {
    const toHub = a.graph.edges.filter((e) => e.to === 'hub');
    expect(toHub.filter((e) => e.from !== 'start').every((e) => e.backEdge)).toBe(true);
    expect(toHub.find((e) => e.from === 'start')?.backEdge).toBe(false);
  });

  it('the conditional diverts to j_event are dashed edges labelled post_barricade', () => {
    for (const from of ['f_search', 'e_moving', 'd_products', 'd_storage']) {
      const e = a.graph.outgoing.get(from)!.find((x) => x.to === 'j_event')!;
      expect(e.conditional, from).toBe(true);
      expect(e.label, from).toBe('post_barricade');
      expect(e.kind, from).toBe('divert');
    }
  });

  it('choice-body diverts come from the choice', () => {
    const replies = knot('e_move').body.filter((i): i is ChoiceItem => i.t === 'choice');
    expect(a.graph.outgoing.get('e_move')!.map((e) => [e.fromItem, e.kind])).toEqual(
      replies.map((c) => [c.cstId, 'choice']),
    );
  });

  it('has one root, one lane, and nothing unreachable', () => {
    expect(a.graph.roots).toEqual([{ contact: 'anna', knot: 'start', via: 'topDivert' }]);
    expect(a.graph.entries).toEqual(['start']);
    expect(new Set(a.graph.lanes.values())).toEqual(new Set(['anna']));
    expect(a.graph.unreachable).toEqual([]);
    expect(a.graph.edges.some((e) => e.missing || e.crossLane || e.internal)).toBe(false);
  });

  it('indexes variable reads and writes', () => {
    expect(a.usage.varWrites.get('post_barricade')).toHaveLength(1);
    expect(a.usage.varReads.get('post_barricade')).toHaveLength(4);
    expect(a.usage.knotReads.get('a_barricade')).toHaveLength(1);
    expect(a.usage.diverts.get('hub')).toHaveLength(7);
  });
});
