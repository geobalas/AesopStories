import { describe, expect, it } from 'vitest';
import { formatDuration, isDuration, parseDuration } from '../../src/format';

describe('duration', () => {
  it('accepts the contract forms', () => {
    expect(parseDuration('30s')).toEqual({ value: 30, unit: 's', ms: 30_000 });
    expect(parseDuration('10m')?.ms).toBe(600_000);
    expect(parseDuration('8h')?.ms).toBe(28_800_000);
    expect(parseDuration('500ms')?.ms).toBe(500);
    expect(parseDuration('0s')?.ms).toBe(0);
    expect(parseDuration('0ms')?.ms).toBe(0);
  });

  it('rejects everything else', () => {
    for (const bad of [
      '',
      's',
      '5',
      '1.5s',
      '-1s',
      '1 s',
      ' 1s',
      '1s ',
      '1h30m',
      '5S',
      '5sec',
      '5d',
      'ms',
      '1e3s',
      '99999999999999999999s',
    ]) {
      expect(isDuration(bad), bad).toBe(false);
    }
  });

  it('formats as written', () => {
    expect(formatDuration(parseDuration('90s')!)).toBe('90s');
    expect(formatDuration(parseDuration('1h')!)).toBe('1h');
  });
});
