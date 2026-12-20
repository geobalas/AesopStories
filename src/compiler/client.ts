/**
 * Browser side of the compile worker: debounced (500 ms), and only the newest
 * request's result is reported.
 */
import type { CompilerMessage } from './compile';
import type { CompileRequest, CompileResponse } from './worker';

export const COMPILE_DELAY = 500;

export interface CompileResult {
  ink: string;
  messages: CompilerMessage[];
}

export class CompileClient {
  private worker?: Worker;
  private timer?: ReturnType<typeof setTimeout>;
  private seq = 0;
  private pending = new Map<number, string>();

  constructor(
    private readonly onResult: (r: CompileResult) => void,
    private readonly onStart: () => void = () => {},
  ) {}

  request(ink: string, delay = COMPILE_DELAY): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(ink), delay);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = undefined;
  }

  private run(ink: string) {
    const id = ++this.seq;
    this.pending.set(id, ink);
    this.onStart();
    try {
      this.ensureWorker().postMessage({ id, ink } satisfies CompileRequest);
    } catch (e) {
      this.fail(id, e);
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<CompileResponse>) => {
      const ink = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      if (e.data.id === this.seq && ink !== undefined)
        this.onResult({ ink, messages: e.data.messages });
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.worker?.terminate();
      this.worker = undefined;
      this.fail(this.seq, e.message);
    };
    this.worker = w;
    return w;
  }

  private fail(id: number, e: unknown) {
    const ink = this.pending.get(id) ?? '';
    this.pending.delete(id);
    const raw = `The Ink compiler couldn't run: ${e instanceof Error ? e.message : String(e)}`;
    if (id === this.seq)
      this.onResult({ ink, messages: [{ severity: 'error', message: raw, raw }] });
  }
}
