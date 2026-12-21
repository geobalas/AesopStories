import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/semantics';
import { parse } from '../../src/syntax';
import { parseCharacters, parseEndings, parseIntro } from '../../src/format/files';
import { validate, type ValidationInput } from '../../src/validation';
import { generateStory } from '../helpers/generate';

describe('validation performance', () => {
  it('runs the rules on a 3,000-line story in under 20 ms', () => {
    const src = generateStory(3000);
    const characters =
      '[{"id":"anna","name":"Anna","avatarColor":"#112233","startsUnlocked":true}]';
    const { cst, diagnostics } = parse(src);
    const input: ValidationInput = {
      src,
      doc: cst,
      diagnostics,
      analysis: analyse(cst, src),
      characters: parseCharacters(characters),
      charactersText: characters,
      endings: parseEndings('{}'),
      endingsText: '{}',
      intro: parseIntro(null),
      introText: null,
    };
    for (let i = 0; i < 3; i++) validate(input);
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      validate(input);
      times.push(performance.now() - t);
    }
    const median = times.sort((a, b) => a - b)[7]!;
    console.log(`validate(3,000 lines): median ${median.toFixed(1)} ms`);
    if (!process.env.CI) expect(median).toBeLessThan(20);
  });
});
