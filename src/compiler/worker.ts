/// <reference lib="webworker" />
/** Compiles Ink off the main thread (CLAUDE.md §7.5), and runs the Play preview. */
import { compileInk, type CompilerMessage } from './compile';
import { PlaySession, type PlayRequest } from '../play/session';

export interface CompileRequest {
  id: number;
  ink: string;
}
export interface CompileResponse {
  id: number;
  messages: CompilerMessage[];
}

const play = new PlaySession();

self.onmessage = (e: MessageEvent<CompileRequest | PlayRequest>) => {
  if ('play' in e.data) {
    self.postMessage(play.handle(e.data));
    return;
  }
  const { id, ink } = e.data;
  const { messages } = compileInk(ink);
  const response: CompileResponse = { id, messages };
  self.postMessage(response);
};
