import { describe, expect, it } from 'vitest';
import { orderTags } from '../../../src/edits';
import { expectAllStyles, run } from './helpers';

const eq = (a: string, b: string) => expect(a).toBe(b);
const S = '=== a ===\n    Hi -> b # from:sam # busy:sam:x // note\n# unlock:lee # odd thing\n';

describe('addTag', () => {
  it('writes tags in contract order', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: 'delay:5m' }),
      S.replace('# from:sam #', '# from:sam # delay:5m #'),
      eq,
    );
    expect(
      run(S, (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: 'checkpoint:c1:Label: here' }))
        .ink,
    ).toBe(S.replace('busy:sam:x //', 'busy:sam:x # checkpoint:c1:Label: here //'));
    expect(run(S, (f) => ({ type: 'addTag', cstId: f.item('unlock'), body: 'from:sam' })).ink).toBe(
      S.replace('# unlock:lee', '# from:sam # unlock:lee'),
    );
    expect(run(S, (f) => ({ type: 'addTag', cstId: f.item('unlock'), body: 'mystery' })).ink).toBe(
      S.replace('# odd thing', '# odd thing # mystery'),
    );
  });

  it('changes a known tag that is already there instead of repeating it', () => {
    expect(
      run(S, (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: 'busy:sam:x:5m' })).ink,
    ).toBe(S.replace('busy:sam:x', 'busy:sam:x:5m'));
  });

  it('adds after the text or divert when there are no tags, in the file style', () => {
    expect(
      run('Hi -> b\n', (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: 'from:s' })).ink,
    ).toBe('Hi -> b # from:s\n');
    expect(
      run('A #from:s\nB\n', (f) => ({ type: 'addTag', cstId: f.item('B'), body: 'from:s' })).ink,
    ).toBe('A #from:s\nB #from:s\n');
    expect(
      run('Hi\n', (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: 'odd # thing' })).ink,
    ).toBe('Hi # odd \\# thing\n');
    expect(run('Hi\n', (f) => ({ type: 'addTag', cstId: f.item('Hi'), body: ' ' })).changed).toBe(
      false,
    );
  });
});

describe('setTag and removeTag', () => {
  it('changes only the tag body', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'setTag', cstId: f.tag('Hi', 'busy'), body: 'busy:sam:x:10m' }),
      S.replace('busy:sam:x', 'busy:sam:x:10m'),
      eq,
    );
    expect(
      run(S, (f) => ({ type: 'setTag', cstId: f.tag('unlock', 'odd thing'), body: 'odder' })).ink,
    ).toBe(S.replace('odd thing', 'odder'));
    expect(
      run(S, (f) => ({ type: 'setTag', cstId: f.tag('Hi', 'busy'), body: 'busy:sam:x' })).changed,
    ).toBe(false);
  });

  it('removes a tag and the space before it', () => {
    expectAllStyles(
      S,
      (f) => ({ type: 'removeTag', cstId: f.tag('Hi', 'busy') }),
      S.replace(' # busy:sam:x', ''),
      eq,
    );
    expect(run(S, (f) => ({ type: 'setTag', cstId: f.tag('Hi', 'from'), body: '' })).ink).toBe(
      S.replace(' # from:sam', ''),
    );
    expect(run(S, (f) => ({ type: 'removeTag', cstId: f.tag('unlock', 'unlock') })).ink).toBe(
      S.replace('# unlock:lee ', ''),
    );
    expect(run(S, (f) => ({ type: 'removeTag', cstId: f.tag('unlock', 'odd thing') })).ink).toBe(
      S.replace(' # odd thing', ''),
    );
  });

  it('removing the only tag of a tag-only line removes the line', () => {
    expect(
      run('A # from:s\n# kill:s\nB # from:s\n', (f) => ({
        type: 'removeTag',
        cstId: f.tag('kill', 'kill'),
      })).ink,
    ).toBe('A # from:s\nB # from:s\n');
  });

  it('orders tag bodies', () => {
    expect(orderTags(['zz', 'busy:a:b', ' ', 'from:a', 'delay:1s', 'yy'])).toEqual([
      'from:a',
      'delay:1s',
      'busy:a:b',
      'zz',
      'yy',
    ]);
  });
});
