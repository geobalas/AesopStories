import { useEffect, useRef, useState } from 'react';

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
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const key = useRef(`field:${++focusSeq}`);
  const pending = useRef<string | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (!focused.current) setLocal(value);
  }, [value]);

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = undefined;
    const v = pending.current;
    pending.current = undefined;
    if (v !== undefined) commitRef.current(v, key.current);
  };
  useEffect(() => flush, []);

  return {
    value: local,
    set(v: string) {
      setLocal(v);
      pending.current = v;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    flush,
    onFocus() {
      focused.current = true;
      key.current = `field:${++focusSeq}`;
    },
    onBlur() {
      focused.current = false;
      flush();
    },
  };
}
