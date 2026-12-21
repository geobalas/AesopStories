import { describe, expect, it } from 'vitest';
import {
  assignThreads,
  lineEvents,
  type ChatEvent,
  type EventContext,
} from '../../src/play/events';

const ctx: EventContext = {
  names: new Map([
    ['anna', 'Anna'],
    ['marek', 'Marek'],
  ]),
  endings: { roof: { title: 'The Roof', body: 'She waits.' } },
};
const ev = (text: string, tags: string[], knot = 'k') => lineEvents({ text, tags, knot }, ctx);

describe('lineEvents', () => {
  it('a message from a contact', () => {
    expect(ev('Hello?\n', ['from:anna'])).toEqual([
      { t: 'message', contact: 'anna', text: 'Hello?', knot: 'k' },
    ]);
  });

  it('waits and typing come before the message', () => {
    expect(ev('Hi', ['from:anna', 'typing:6s', 'delay:5m'])).toEqual([
      { t: 'wait', kind: 'typing', ms: 6000, text: 'typing… 6s', contact: 'anna', knot: 'k' },
      { t: 'wait', kind: 'delay', ms: 300_000, text: '⏱ 5m', contact: 'anna', knot: 'k' },
      { t: 'message', contact: 'anna', text: 'Hi', knot: 'k' },
    ]);
  });

  it('status changes come after the message', () => {
    const out = ev('Okay. Staying.', ['from:marek', 'busy:marek:watching-the-road:10m', 'logout']);
    expect(out.map((e) => [e.t, 'text' in e ? e.text : ''])).toEqual([
      ['message', 'Okay. Staying.'],
      ['system', 'Marek is busy: watching the road'],
      ['wait', '⏱ 10m (busy)'],
      ['system', 'Marek went offline'],
    ]);
    expect(out[2]).toMatchObject({ kind: 'busy', ms: 600_000, contact: 'marek' });
  });

  it('untimed busy, free, kill and unlock', () => {
    expect(ev('', ['busy:marek:hiding'])).toEqual([
      { t: 'system', tone: 'status', text: 'Marek is busy: hiding', contact: 'marek', knot: 'k' },
    ]);
    expect(ev('', ['free:marek'])[0]).toMatchObject({ text: 'Marek is back', contact: 'marek' });
    expect(ev('', ['kill:anna'])[0]).toMatchObject({ tone: 'danger', text: 'Anna died' });
    expect(ev('', ['unlock:marek'])[0]).toMatchObject({ tone: 'flow', text: 'New contact: Marek' });
    // An unknown contact shows its id.
    expect(ev('', ['kill:zed'])[0]).toMatchObject({ text: 'zed died' });
  });

  it('endings use endings.json, and come last', () => {
    const out = ev('Goodbye.', ['ending:roof', 'from:anna']);
    expect(out.map((e) => e.t)).toEqual(['message', 'ending']);
    expect(out[1]).toEqual({
      t: 'ending',
      id: 'roof',
      title: 'The Roof',
      body: 'She waits.',
      known: true,
      knot: 'k',
    });
    expect(ev('', ['ending:lost'])[0]).toMatchObject({ title: 'lost', body: '', known: false });
  });

  it('debug markers, unknown tags and lines without a sender', () => {
    expect(ev('', ['checkpoint:c1:Act 1: start']).map((e) => 'text' in e && e.text)).toEqual([
      'checkpoint c1 · Act 1: start',
    ]);
    expect(ev('', ['intro', 'intro_end']).map((e) => 'text' in e && e.text)).toEqual([
      'Intro starts',
      'Intro ends',
    ]);
    expect(ev('', ['mood:happy'])[0]).toMatchObject({ tone: 'debug', text: '# mood:happy' });
    expect(ev('Narration', [])[0]).toMatchObject({ t: 'system', tone: 'debug', text: 'Narration' });
    expect(ev('   ', [])).toEqual([]);
  });

  it('ignores malformed durations rather than failing', () => {
    expect(ev('Hi', ['from:anna', 'delay:soon']).map((e) => e.t)).toEqual(['message']);
  });
});

describe('assignThreads', () => {
  it('one thread per contact, with replies and narration in the current one', () => {
    const events: ChatEvent[] = [
      ...ev('Hi', ['from:anna', 'unlock:marek']),
      { t: 'reply', text: 'Hello' },
      ...ev('You there?', ['from:marek', 'delay:1m']),
      ...ev('', ['busy:anna:asleep:1h']),
      { t: 'reply', text: 'Yes' },
    ];
    const r = assignThreads(events, 'anna');
    expect(r.threads).toEqual(['anna', 'marek']);
    expect(r.items.map((e) => [e.t, e.thread])).toEqual([
      ['message', 'anna'],
      ['system', 'anna'], // the unlock is shown where it happened
      ['reply', 'anna'],
      ['wait', 'marek'],
      ['message', 'marek'],
      ['system', 'anna'],
      ['wait', 'anna'],
      ['reply', 'marek'],
    ]);
    expect(r.current).toBe('marek');
  });

  it('starts with the start contact', () => {
    expect(assignThreads([], 'anna')).toEqual({ threads: ['anna'], items: [], current: 'anna' });
  });
});
