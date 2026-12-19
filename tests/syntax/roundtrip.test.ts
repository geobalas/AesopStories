import { describe, expect, it } from 'vitest';
import { cstOutline, walk } from '../../src/syntax';
import { FIXTURES, VARIANTS, parseChecked, readFixture } from './helpers';

describe('round-trip', () => {
  for (const file of FIXTURES) {
    for (const [name, make] of Object.entries(VARIANTS)) {
      it(`${file} (${name}) prints back byte-identical with a valid tiling`, () => {
        const src = make(readFixture(file));
        const { cst } = parseChecked(src);
        let gaps = 0;
        walk(cst, (n) => {
          if (n.kind === 'Tok' && n.role === 'gap') gaps++;
        });
        expect(gaps).toBe(0);
      });
    }

    it(`${file}: line endings, BOM and tabs don't change the structure`, () => {
      const src = readFixture(file);
      const base = cstOutline(parseChecked(src).cst, src);
      for (const name of ['crlf', 'tabs'] as const) {
        const v = VARIANTS[name]!(src);
        expect(cstOutline(parseChecked(v).cst, v), name).toBe(base);
      }
      const bom = VARIANTS.bom!(src);
      const lines = cstOutline(parseChecked(bom).cst, bom).split('\n');
      expect(lines[1]).toBe('  Trivia @1: bom');
      expect([lines[0], ...lines.slice(2)].join('\n')).toBe(base);
    });
  }
});
