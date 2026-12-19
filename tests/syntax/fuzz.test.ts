import { describe, expect, it } from 'vitest';
import { FIXTURES, parseChecked, readFixture, rng } from './helpers';

const INSERTS = [
  '{',
  '}',
  '*',
  '-',
  '#',
  '\n',
  '\r\n',
  '/*',
  '*/',
  '//',
  '->',
  '\\',
  '"',
  '|',
  ':',
  '=',
  '~',
  '[',
  ']',
];
const MUTATIONS = 500;

function mutate(src: string, rand: () => number): string {
  const pick = (n: number) => Math.floor(rand() * n);
  const lines = src.split('\n');
  switch (pick(6)) {
    case 0: // delete a line
      lines.splice(pick(lines.length), 1);
      return lines.join('\n');
    case 1: {
      // duplicate a line
      const i = pick(lines.length);
      lines.splice(i, 0, lines[i] ?? '');
      return lines.join('\n');
    }
    case 2: {
      // swap two lines
      const i = pick(lines.length);
      const j = pick(lines.length);
      const t = lines[i]!;
      lines[i] = lines[j]!;
      lines[j] = t;
      return lines.join('\n');
    }
    case 3: {
      // delete random characters
      const i = pick(src.length + 1);
      return src.slice(0, i) + src.slice(i + 1 + pick(3));
    }
    default: {
      // insert a special character
      const i = pick(src.length + 1);
      return src.slice(0, i) + INSERTS[pick(INSERTS.length)]! + src.slice(i);
    }
  }
}

describe('totality fuzz', () => {
  for (const [k, file] of FIXTURES.entries()) {
    it(`${file}: ${MUTATIONS} mutations never throw and always round-trip`, () => {
      const rand = rng(0x5eed + k);
      const original = readFixture(file);
      let failures = 0;
      for (let n = 0; n < MUTATIONS; n++) {
        let src = original;
        const count = 1 + Math.floor(rand() * 3);
        for (let m = 0; m < count; m++) src = mutate(src, rand);
        try {
          parseChecked(src);
        } catch (e) {
          failures++;
          if (failures === 1)
            console.error(`mutation ${n} failed:`, e, JSON.stringify(src.slice(0, 200)));
        }
      }
      expect(failures).toBe(0);
    });
  }
});
