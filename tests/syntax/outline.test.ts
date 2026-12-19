import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cstOutline } from '../../src/syntax';
import { FIXTURES, parseChecked, readFixture } from './helpers';

const update = process.env.UPDATE_GOLDEN === '1';

describe('golden CST outlines', () => {
  for (const file of FIXTURES) {
    const golden = file.replace(/\.ink$/, '.outline.txt');
    it(`${golden} matches`, () => {
      const src = readFixture(file);
      const outline = cstOutline(parseChecked(src).cst, src);
      if (update || !existsSync(golden)) {
        if (!update) throw new Error(`${golden} is missing; run UPDATE_GOLDEN=1 npm run test`);
        writeFileSync(golden, outline);
      }
      expect(outline).toBe(readFileSync(golden, 'utf8'));
    });
  }
});
