/**
 * Play preview engine (docs/UI_SPEC.md §9): runs a compiled story with inkjs,
 * from a scene, with story facts set beforehand. Synchronous and free of DOM
 * APIs, so it runs in the compiler worker and in Node tests.
 */
import { Story } from 'inkjs/full';
import type { PlayLine } from './events';

export interface PlayChoice {
  index: number;
  text: string;
}

export interface PlayStep {
  /** Lines output since the last choice (or the start). */
  lines: PlayLine[];
  choices: PlayChoice[];
  /** True when the story stops with nothing more to choose. */
  ended: boolean;
  /** Runtime errors and warnings from inkjs, as it words them. */
  errors: string[];
  /** The scene the story is in now. */
  knot?: string;
}

export type FactValue = string | number | boolean;

export interface StartOptions {
  /** Scene to start from; the story's own start when absent. */
  knot?: string;
  /** Story facts (VARs) to set before starting. */
  facts?: Readonly<Record<string, FactValue>>;
}

/** Lines per step before giving up (a loop with no choice). */
export const MAX_LINES = 2000;

const KNOT_RE = /^[A-Za-z_]\w*$/;

/** The scene of an inkjs path (`hub.0.c-1` → `hub`); undefined at the top level. */
export function knotOfPath(path: string | null | undefined): string | undefined {
  const first = path?.split('.')[0];
  return first && KNOT_RE.test(first) ? first : undefined;
}

export class PlayEngine {
  private readonly story: Story;
  private errors: string[] = [];
  /** An error (not a warning) happened: the story can't go on. */
  private failed = false;
  private knot?: string;

  constructor(json: string) {
    this.story = new Story(json);
    // ErrorType: 0 author, 1 warning, 2 error. With a handler, inkjs reports
    // runtime problems here instead of throwing.
    this.story.onError = (message: string, type: number) => {
      if (type === 0) return;
      this.errors.push(message);
      if (type === 2) this.failed = true;
    };
  }

  start(options: StartOptions = {}): PlayStep {
    this.errors = [];
    this.failed = false;
    this.knot = undefined;
    try {
      this.story.ResetState();
      for (const [name, value] of Object.entries(options.facts ?? {})) {
        try {
          this.story.variablesState.$(name, value);
        } catch (e) {
          this.errors.push(`Story fact ${name}: ${(e as Error).message}`);
        }
      }
      if (options.knot !== undefined) {
        this.story.ChoosePathString(options.knot);
        this.knot = options.knot;
      }
    } catch (e) {
      this.fail(e);
      return this.step([]);
    }
    return this.run();
  }

  choose(index: number): PlayStep {
    this.errors = [];
    try {
      this.story.ChooseChoiceIndex(index);
    } catch (e) {
      this.fail(e);
      return this.step([]);
    }
    return this.run();
  }

  private run(): PlayStep {
    const lines: PlayLine[] = [];
    try {
      while (this.story.canContinue) {
        if (lines.length >= MAX_LINES) {
          this.errors.push(
            `The story went on for ${MAX_LINES} lines without a reply to choose; it may be stuck in a loop.`,
          );
          this.failed = true;
          break;
        }
        const text = this.story.Continue() ?? '';
        const knot = knotOfPath(this.story.state.previousPointer.path?.toString());
        if (knot) this.knot = knot;
        lines.push({
          text,
          tags: [...(this.story.currentTags ?? [])],
          ...(this.knot !== undefined ? { knot: this.knot } : {}),
        });
      }
    } catch (e) {
      this.fail(e);
    }
    return this.step(lines);
  }

  private fail(e: unknown) {
    this.errors.push(e instanceof Error ? e.message : String(e));
    this.failed = true;
  }

  private step(lines: PlayLine[]): PlayStep {
    const choices = this.failed
      ? []
      : this.story.currentChoices.map((c) => ({ index: c.index, text: c.text }));
    return {
      lines,
      choices,
      ended: this.failed || (!this.story.canContinue && choices.length === 0),
      errors: [...this.errors],
      ...(this.knot !== undefined ? { knot: this.knot } : {}),
    };
  }
}

/** An Ink literal from the facts table (`true`, `3`, `"front"`) as a value; undefined if it isn't one. */
export function factValue(literal: string): FactValue | undefined {
  const v = literal.trim();
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d+\.\d+$/.test(v)) return Number(v);
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(v);
  if (m) return m[1]!.replace(/\\(.)/g, '$1');
  return undefined;
}
