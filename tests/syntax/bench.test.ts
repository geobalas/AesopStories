import { describe, expect, it } from 'vitest';
import { parse } from '../../src/syntax';
import { parseChecked } from './helpers';

/** A story with roughly `lines` lines using every common construct. */
function generateStory(lines: number): string {
  const out: string[] = ['VAR flag = false', 'VAR count = 0', '', '-> k0', ''];
  let k = 0;
  while (out.length < lines) {
    out.push(
      `=== k${k} ===`,
      `{k${k} == 1:`,
      `    First time here, {name}. # from:anna # delay:5s`,
      '- else:',
      `    {&Back again.|Hello again.|You again.} # from:anna`,
      '}',
      'A longer message with some words in it to make the line realistic. # from:anna',
      'Another message. # from:anna # busy:anna:thinking:2m',
      `~ count += 1`,
      `+ {not flag} [Option one for k${k}] -> k${k + 1}`,
      `+ [Option two] # tag`,
      '    Reply in the body. # from:anna',
      `    -> k${k + 1}`,
      `{flag: -> k${k + 1}}`,
      '-> END',
      '',
    );
    k++;
  }
  return out.slice(0, lines).join('\n') + '\n';
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function time(src: string, runs: number): number {
  for (let i = 0; i < 3; i++) parse(src); // warm up
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    parse(src);
    times.push(performance.now() - t0);
  }
  return median(times);
}

const onCI = !!process.env.CI;

describe('benchmark', () => {
  it('parses a generated 3,000-line story in under 50 ms', () => {
    const src = generateStory(3000);
    parseChecked(src);
    const ms = time(src, 9);
    console.log(`[bench] 3,000 lines: ${ms.toFixed(1)} ms (median of 9)`);
    // Shared CI runners are noisy: report there, enforce the budget locally.
    expect(ms).toBeLessThan(onCI ? 250 : 50);
  });

  it('handles a 10,000-character line', () => {
    const long = 'word '.repeat(2000);
    const src = `=== k ===\n${long}{&a|b} # from:anna\n* [${long}] -> k\n`;
    parseChecked(src);
    const ms = time(src, 5);
    console.log(`[bench] 10k-char lines: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(onCI ? 250 : 50);
  });

  it('handles 2,000 knots', () => {
    const src = Array.from(
      { length: 2000 },
      (_, i) => `=== k${i} ===\nHi # from:a\n-> k${i + 1}\n`,
    ).join('');
    const { cst } = parseChecked(src);
    expect(cst.knots).toHaveLength(2000);
    const ms = time(src, 5);
    console.log(`[bench] 2,000 knots (6,000 lines): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(onCI ? 500 : 100);
  });
});
