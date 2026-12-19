/**
 * Sources → everything derived synchronously (CLAUDE.md §6.1): CST, model,
 * graph and view. Pure; recomputed on every sources change.
 */
import type { Sources } from '../edits/patch';
import {
  parseCharacters,
  parseEndings,
  type Character,
  type Endings,
  type FileParse,
} from '../format/files';
import { analyse, type Analysis } from '../semantics';
import { parse, type ParseResult } from '../syntax';
import { buildView, type StoryView } from './cards';

export interface Derived {
  parse: ParseResult;
  characters: FileParse<Character[]>;
  endings: FileParse<Endings>;
  analysis: Analysis;
  view: StoryView;
}

export function derive(sources: Sources): Derived {
  const parsed = parse(sources.ink);
  const characters = parseCharacters(sources.characters);
  const endings = parseEndings(sources.endings);
  const chars = characters.ok ? characters.value : undefined;
  const analysis = analyse(parsed.cst, sources.ink, { characters: chars });
  const view = buildView({
    analysis,
    characters: chars,
    endings: endings.ok ? endings.value : undefined,
  });
  return { parse: parsed, characters, endings, analysis, view };
}
