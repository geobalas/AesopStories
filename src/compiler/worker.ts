/// <reference lib="webworker" />
/** Compiles Ink off the main thread (CLAUDE.md §7.5). */
import { compileInk, type CompilerMessage } from './compile';

export interface CompileRequest {
  id: number;
  ink: string;
}
export interface CompileResponse {
  id: number;
  messages: CompilerMessage[];
}

self.onmessage = (e: MessageEvent<CompileRequest>) => {
  const { id, ink } = e.data;
  const { messages } = compileInk(ink);
  const response: CompileResponse = { id, messages };
  self.postMessage(response);
};
