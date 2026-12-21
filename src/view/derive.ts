/**
 * Sources → everything derived synchronously (CLAUDE.md §6.1): CST, model,
 * graph and view. Pure; recomputed on every sources change.
 */
import type { Sources } from '../edits/patch';
import {
  parseCharacters,
  parseEndings,
  parseIntro,
  type Character,
  type Endings,
  type FileParse,
  type Intro,
} from '../format/files';
import { analyse, type Analysis } from '../semantics';
import { parse, type ParseResult } from '../syntax';
import { validate, type Problem, type ValidationInput } from '../validation';
import type { CstNode, NodeId } from '../syntax';
import { buildView, type StoryView } from './cards';
import { indexNodes } from './select';

export interface Derived {
  parse: ParseResult;
  characters: FileParse<Character[]>;
  endings: FileParse<Endings>;
  /** intro.json (missing: no screens, `missing: true`). */
  intro: FileParse<Intro>;
  analysis: Analysis;
  view: StoryView;
  /** What the validation rules need (also used to locate compiler messages). */
  validation: ValidationInput;
  /** Rule problems (compiler problems are added separately, asynchronously). */
  problems: Problem[];
  /** CST node by id. */
  nodes: Map<NodeId, CstNode>;
}

export function derive(sources: Sources): Derived {
  const parsed = parse(sources.ink);
  const characters = parseCharacters(sources.characters);
  const endings = parseEndings(sources.endings);
  const intro = parseIntro(sources.intro);
  const chars = characters.ok ? characters.value : undefined;
  const analysis = analyse(parsed.cst, sources.ink, { characters: chars });
  const view = buildView({
    analysis,
    characters: chars,
    endings: endings.ok ? endings.value : undefined,
  });
  const validation: ValidationInput = {
    src: sources.ink,
    doc: parsed.cst,
    diagnostics: parsed.diagnostics,
    analysis,
    characters,
    charactersText: sources.characters,
    endings,
    endingsText: sources.endings,
    intro,
    introText: sources.intro,
  };
  return {
    parse: parsed,
    characters,
    endings,
    intro,
    analysis,
    view,
    validation,
    problems: validate(validation),
    nodes: indexNodes(parsed.cst),
  };
}
