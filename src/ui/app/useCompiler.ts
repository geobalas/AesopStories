import { useEffect, useRef } from 'react';
import { CompileClient } from '../../compiler/client';
import { useStore } from '../../state/store';

/** Compiles the story in a worker 500 ms after the last change. */
export function useCompiler() {
  const ink = useStore((s) => s.sources?.ink);
  const client = useRef<CompileClient | null>(null);
  useEffect(() => {
    const c = new CompileClient(
      ({ ink: compiled, messages }) =>
        useStore.getState().set({
          compile: {
            status: messages.some((m) => m.severity === 'error') ? 'error' : 'ok',
            messages,
            ink: compiled,
          },
        }),
      () =>
        useStore.getState().set({ compile: { ...useStore.getState().compile, status: 'running' } }),
    );
    client.current = c;
    return () => c.dispose();
  }, []);
  useEffect(() => {
    if (ink !== undefined) client.current?.request(ink);
  }, [ink]);
}
