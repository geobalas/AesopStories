/**
 * What the compiler worker does for the Play panel: compiles the story once
 * per text and keeps one running engine. Pure apart from inkjs; testable in Node.
 */
import { compileInk, type CompilerMessage } from '../compiler/compile';
import { PlayEngine, type PlayStep, type StartOptions } from './engine';

export type PlayRequest =
  | { play: 'start'; id: number; ink: string; options: StartOptions }
  | { play: 'choose'; id: number; index: number };

export interface PlayResponse {
  id: number;
  play: true;
  /** Set when the story didn't compile; nothing was played. */
  compileErrors?: CompilerMessage[];
  step?: PlayStep;
}

export class PlaySession {
  private ink?: string;
  private engine?: PlayEngine;
  private compileErrors: CompilerMessage[] = [];

  handle(req: PlayRequest): PlayResponse {
    if (req.play === 'start') {
      if (req.ink !== this.ink) {
        this.ink = req.ink;
        const { json, messages } = compileInk(req.ink);
        this.compileErrors = messages.filter((m) => m.severity === 'error');
        this.engine = json && this.compileErrors.length === 0 ? new PlayEngine(json) : undefined;
      }
      if (!this.engine) return { id: req.id, play: true, compileErrors: this.compileErrors };
      return { id: req.id, play: true, step: this.engine.start(req.options) };
    }
    if (!this.engine) return { id: req.id, play: true, compileErrors: this.compileErrors };
    return { id: req.id, play: true, step: this.engine.choose(req.index) };
  }
}
