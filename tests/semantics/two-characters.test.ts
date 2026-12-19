import { describe, expect, it } from 'vitest';
import { analyseFixture, describeEdge } from './helpers';

const a = analyseFixture('fixtures/two-characters');

describe('two-characters', () => {
  it('lists every knot', () => {
    expect(a.graph.nodes).toEqual([
      'start',
      'anna_wait',
      'anna_wait_again',
      'anna_relief',
      'marek_start',
      'marek_stay',
      'marek_hide',
      'marek_run',
    ]);
  });

  it('resolves roots via @root and via <id>_start', () => {
    expect(a.graph.roots).toEqual([
      { contact: 'anna', knot: 'start', via: 'explicit' },
      { contact: 'marek', knot: 'marek_start', via: 'convention' },
    ]);
    expect(a.graph.entries).toEqual(['start', 'marek_start']);
  });

  it('has exactly these edges', () => {
    expect(a.graph.edges.map(describeEdge)).toEqual([
      'start -> marek_start ~unlock',
      'start -> anna_wait',
      'anna_wait -> anna_relief',
      'anna_wait -> anna_wait_again',
      'anna_wait_again -> anna_wait !back',
      'anna_relief -> END',
      'marek_start -> marek_stay',
      'marek_start -> marek_run',
      'marek_stay -> marek_hide',
      'marek_stay -> marek_run',
      'marek_hide -> anna_relief',
      'marek_run -> END',
    ]);
  });

  it('has two lanes, with cross-lane edges flagged', () => {
    expect([...a.graph.lanes]).toEqual([
      ['start', 'anna'],
      ['anna_wait', 'anna'],
      ['anna_wait_again', 'anna'],
      ['anna_relief', 'anna'],
      ['marek_start', 'marek'],
      ['marek_stay', 'marek'],
      ['marek_hide', 'marek'],
      ['marek_run', 'marek'],
    ]);
    expect(a.graph.edges.filter((e) => e.crossLane).map(describeEdge)).toEqual([
      'start -> marek_start ~unlock',
      'marek_hide -> anna_relief',
    ]);
    expect(a.graph.unreachable).toEqual([]);
  });

  it('parses every message tag in the fixture', () => {
    const tags = new Map<string, string[]>();
    for (const k of a.story.knots) {
      const visit = (items: typeof k.body) => {
        for (const it of items) {
          if (it.t === 'message' || it.t === 'tagline')
            for (const t of it.tags) tags.set(t.name, t.args);
          if (it.t === 'choice') visit(it.body);
          if (it.t === 'cond') it.branches.forEach((b) => visit(b.body));
        }
      };
      visit(k.body);
    }
    expect(Object.fromEntries(tags)).toEqual({
      from: ['marek'],
      unlock: ['marek'],
      busy: ['marek', 'watching-the-road', '10m'],
      delay: ['2m'],
      free: ['anna'],
      logout: [],
      typing: ['6s'],
      ending: ['marek_lost'],
      checkpoint: ['marek_run', 'Marek runs: the bad path'],
      kill: ['marek'],
    });
  });
});
