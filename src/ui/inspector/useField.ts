import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../state/store';

let focusSeq = 0;

/**
 * A text field that applies edits as you type (debounced), with one undo step
 * per focus: `commit` receives a merge key that is the same for the whole
 * focus. The field follows outside changes while it isn't focused.
 */
export function useField(
  value: string,
  commit: (value: string, merge: string) => void,
  delay = 300,
) {
  // What the writer is typing; null shows the stored value (no copying in an
  // effect, so a new value is there in the same render as the new item).
  const [draft, setDraft] = useState<string | null>(null);
  const key = useRef(`field:${++focusSeq}`);
  const pending = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = undefined;
    const v = pending.current;
    pending.current = undefined;
    if (v !== undefined) commitRef.current(v, key.current);
  };
  useEffect(() => flush, []);

  return {
    value: draft ?? value,
    set(v: string) {
      setDraft(v);
      pending.current = v;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    flush,
    onFocus() {
      key.current = `field:${++focusSeq}`;
    },
    onBlur() {
      flush();
      setDraft(null);
    },
  };
}

/** A ref that focuses and selects its element when `requestFocus(name)` runs. */
export function useFocusRequest<T extends HTMLInputElement>(name: string | undefined) {
  const ref = useRef<T>(null);
  const request = useStore((s) => s.focusRequest);
  const done = useRef(0);
  useEffect(() => {
    if (!name || !request || request.field !== name || request.seq === done.current) return;
    // Next frame: the field may still be taking its new value (another item
    // was just selected), which would undo the selection. The request counts
    // as handled only once it ran (a cancelled frame leaves it for the next run).
    const seq = request.seq;
    const frame = requestAnimationFrame(() => {
      done.current = seq;
      ref.current?.focus();
      ref.current?.select();
      // Used up: a field mounted later (another selection) must not take it.
      if (useStore.getState().focusRequest?.seq === seq) useStore.setState({ focusRequest: null });
    });
    return () => cancelAnimationFrame(frame);
  }, [name, request]);
  return ref;
}
