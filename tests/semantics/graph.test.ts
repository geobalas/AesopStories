import { describe, expect, it } from 'vitest';
import { analyseSrc, describeEdge } from './helpers';

const chars = (...ids: string[]) => ids.map((id, i) => ({ id, startsUnlocked: i === 0 }));

describe('graph rules', () => {
  it('labels nested conditions and else branches; choices reset the condition context', () => {
    const { graph } = analyseSrc(
      '=== k ===\n{a:\n  {b:\n    -> x\n  - else:\n    -> y\n  }\n  * [c] -> z\n}\n=== x ===\n=== y ===\n=== z ===\n',
    );
    expect(graph.edges.map(describeEdge)).toEqual([
      'k -> x ?a and b',
      'k -> y ?a and else',
      'k -> z',
    ]);
  });

  it('marks missing targets and internal stitch/label diverts', () => {
    const { graph } = analyseSrc(
      '=== k ===\n- (top) A\n-> top\n-> k.s\n-> nowhere\n-> k\n= s\nB\n',
    );
    expect(graph.edges.map((e) => [e.to, e.missing, e.internal, e.backEdge])).toEqual([
      ['k', false, true, false],
      ['k', false, true, false],
      ['nowhere', true, false, false],
      ['k', false, false, true],
    ]);
  });

  it('unlock edges go to the contact root; without a root there is no edge', () => {
    const { graph } = analyseSrc(
      '=== a_start ===\nHi # from:a # unlock:b\n# unlock:c\n* [x] # unlock:b\n{f:\n  # unlock:b\n}\n=== b_start ===\nYo # from:b\n',
      chars('a', 'b', 'c'),
    );
    expect(graph.edges.map(describeEdge)).toEqual([
      'a_start -> b_start ~unlock',
      'a_start -> b_start ~unlock',
      'a_start -> b_start ~unlock ?f',
    ]);
    expect(graph.edges.every((e) => e.crossLane && !e.backEdge)).toBe(true);
  });

  it('lanes: dominant sender, ties to the first sender, inherited, unassigned', () => {
    const { graph } = analyseSrc(
      [
        '-> one',
        '=== one ===',
        'A # from:a',
        'B # from:b',
        'B # from:b',
        '-> two',
        '=== two ===',
        'B # from:b',
        'A # from:a',
        '-> three',
        '=== three ===',
        '-> four',
        '=== four ===',
        '~ x = 1',
        '=== orphan ===',
        'Hello # from:stranger',
        '=== loop1 ===',
        '-> loop2',
        '=== loop2 ===',
        '-> loop1',
        '',
      ].join('\n'),
      chars('a', 'b'),
    );
    expect(Object.fromEntries(graph.lanes)).toEqual({
      one: 'b',
      two: 'b',
      three: 'b',
      four: 'b',
      orphan: null,
      loop1: null,
      loop2: null,
    });
    expect(graph.unreachable).toEqual(['orphan', 'loop1', 'loop2']);
    expect(graph.edges.find((e) => e.from === 'loop2')?.backEdge).toBe(true);
  });

  it('without characters.json every sender counts as a lane', () => {
    const { graph } = analyseSrc('=== k ===\nHello # from:stranger\n');
    expect(graph.lanes.get('k')).toBe('stranger');
    expect(graph.roots).toEqual([]);
    expect(graph.entries).toEqual([]);
    expect(graph.unreachable).toEqual(['k']);
  });

  it('roots from @root also count as entries, and END/DONE edges are kept', () => {
    const { graph } = analyseSrc(
      '=== s ===\n-> DONE\n=== t ===\n-> END\n// ═══ story-graph · editor layout · safe to delete ═══\n// @root b t\n',
      chars('a', 'b'),
    );
    expect(graph.roots).toEqual([{ contact: 'b', knot: 't', via: 'explicit' }]);
    expect(graph.entries).toEqual(['t']);
    expect(graph.edges.map((e) => e.to)).toEqual(['DONE', 'END']);
    expect(graph.unreachable).toEqual(['s']);
  });
});
