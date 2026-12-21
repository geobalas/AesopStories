/**
 * Browser side of the Play preview: sends start/choose requests to its own
 * compiler worker and resolves with the result. Only the newest request
 * resolves; older ones are dropped (the writer restarted meanwhile).
 */
import type { PlayRequest, PlayResponse } from '../play/session';
import type { StartOptions } from '../play/engine';

type Pending = { id: number; resolve: (r: PlayResponse | null) => void };

export class PlayClient {
  private worker?: Worker;
  private seq = 0;
  private pending?: Pending;

  start(ink: string, options: StartOptions): Promise<PlayResponse | null> {
    return this.send({ play: 'start', id: ++this.seq, ink, options });
  }

  choose(index: number): Promise<PlayResponse | null> {
    return this.send({ play: 'choose', id: ++this.seq, index });
  }

  dispose(): void {
    this.pending?.resolve(null);
    this.pending = undefined;
    this.worker?.terminate();
    this.worker = undefined;
  }

  private send(req: PlayRequest): Promise<PlayResponse | null> {
    this.pending?.resolve(null);
    return new Promise((resolve) => {
      this.pending = { id: req.id, resolve };
      try {
        this.ensureWorker().postMessage(req);
      } catch (e) {
        this.failed(String(e));
      }
    });
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<PlayResponse>) => {
      if (!('play' in e.data) || e.data.id !== this.pending?.id) return;
      const p = this.pending;
      this.pending = undefined;
      p.resolve(e.data);
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.worker?.terminate();
      this.worker = undefined;
      this.failed(e.message);
    };
    this.worker = w;
    return w;
  }

  private failed(message: string) {
    const p = this.pending;
    if (!p) return;
    this.pending = undefined;
    p.resolve({
      id: p.id,
      play: true,
      step: {
        lines: [],
        choices: [],
        ended: true,
        errors: [`The preview couldn't run: ${message}`],
      },
    });
  }
}
