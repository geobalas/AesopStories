import { existsSync, readFileSync } from 'node:fs';
import { derive, type Derived } from '../../src/view';

export function deriveFixture(dir: string): Derived {
  const r = (f: string) => readFileSync(`${dir}/${f}`, 'utf8');
  return derive({
    ink: r('story.ink'),
    characters: r('characters.json'),
    endings: r('endings.json'),
    intro: existsSync(`${dir}/intro.json`) ? r('intro.json') : null,
  });
}

export function deriveSrc(ink: string, characters = '', endings = ''): Derived {
  return derive({ ink, characters, endings, intro: null });
}
