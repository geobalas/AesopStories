/**
 * The inkjs compiler, wrapped so it never throws and reports structured
 * messages. Runs in the compile worker (browser) and in Node (tests, scripts).
 */
// See docs/DECISIONS.md: `inkjs/full` is the entry point that includes the compiler.
import { Compiler, CompilerOptions } from 'inkjs/full';

export type CompilerSeverity = 'error' | 'warning' | 'todo';

export interface CompilerMessage {
  severity: CompilerSeverity;
  /** 1-based source line, when the message names one. */
  line?: number;
  /** The message without its `ERROR: line N:` prefix. */
  message: string;
  /** The message as the compiler wrote it. */
  raw: string;
}

export interface CompileOutput {
  messages: CompilerMessage[];
  /** The compiled story as JSON, when there were no errors. */
  json?: string;
}

const PREFIX_RE = /^(?:[A-Z ]+:\s*)?(?:'[^']*'\s+)?line (\d+):\s*/;

/** Splits `ERROR: line 4: Divert target not found` into line and message. */
export function parseCompilerMessage(raw: string, severity: CompilerSeverity): CompilerMessage {
  const m = PREFIX_RE.exec(raw);
  if (m) return { severity, line: Number(m[1]), message: raw.slice(m[0].length).trim(), raw };
  return { severity, message: raw.replace(/^[A-Z ]+:\s*/, '').trim(), raw };
}

export function compileInk(source: string): CompileOutput {
  const messages: CompilerMessage[] = [];
  // ErrorType: 0 = Author (TODO), 1 = Warning, 2 = Error. With an error handler
  // set, the compiler reports every problem through it instead of only throwing.
  const handler = (message: string, type: number) => {
    const severity: CompilerSeverity = type === 2 ? 'error' : type === 1 ? 'warning' : 'todo';
    messages.push(parseCompilerMessage(message, severity));
  };
  // sourceFilename stays null: setting it makes the compiler try to resolve the
  // file through a FileHandler, which a single in-memory source doesn't need.
  const options = new CompilerOptions(null, [], false, handler, null);
  let json: string | undefined;
  try {
    const story = new Compiler(source, options).Compile();
    if (!messages.some((m) => m.severity === 'error')) json = story?.ToJson() ?? undefined;
  } catch (e) {
    // "Compilation failed." is thrown after errors were already reported.
    if (!messages.some((m) => m.severity === 'error')) {
      const raw = `Compiler threw: ${(e as Error).message}`;
      messages.push({ severity: 'error', message: raw, raw });
    }
  }
  return { messages, ...(json !== undefined ? { json } : {}) };
}
