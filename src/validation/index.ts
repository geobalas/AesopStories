/**
 * Validation (CLAUDE.md §7.5): pure rules over the parsed story and JSON
 * files, plus mapping of inkjs compiler messages. Saving never waits for this.
 */
import type { CompilerMessage } from '../compiler/compile';
import { Ctx, type ValidationInput } from './context';
import { choiceRules } from './rules/choices';
import { compilerRules } from './rules/compiler';
import { continuityRules } from './rules/continuity';
import { flowRules } from './rules/flow';
import { introRules } from './rules/intro';
import { jsonRules } from './rules/json';
import { layoutRules } from './rules/layout';
import { stateRules } from './rules/state';
import { syntaxRules } from './rules/syntax';
import { tagRules } from './rules/tags';
import { SEVERITY_ORDER, type Problem } from './types';

export * from './types';
export type { ValidationInput } from './context';

export function sortProblems(problems: Problem[]): Problem[] {
  const fileOrder = { ink: 0, characters: 1, endings: 2, intro: 3 };
  return problems.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      fileOrder[a.location.file] - fileOrder[b.location.file] ||
      a.location.line - b.location.line ||
      a.rule.localeCompare(b.rule),
  );
}

/** All rule problems. Pure and synchronous. */
export function validate(input: ValidationInput): Problem[] {
  const ctx = new Ctx(input);
  syntaxRules(ctx);
  jsonRules(ctx);
  introRules(ctx);
  tagRules(ctx);
  flowRules(ctx);
  choiceRules(ctx);
  stateRules(ctx);
  continuityRules(ctx);
  layoutRules(ctx);
  return sortProblems(ctx.problems);
}

/** Compiler messages as problems (INK001/INK002), located against the current source. */
export function compilerProblems(
  input: ValidationInput,
  messages: readonly CompilerMessage[],
): Problem[] {
  const ctx = new Ctx(input);
  compilerRules(ctx, messages);
  return ctx.problems;
}
