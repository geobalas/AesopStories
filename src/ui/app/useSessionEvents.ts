import { useEffect } from 'react';
import { useStore } from '../../state/store';
import { session } from './sessionInstance';

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Save on hide/pagehide, check for outside changes on focus, and the global shortcuts. */
export function useSessionEvents() {
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void session.saveNow();
      else void session.checkExternal();
    };
    const onPageHide = () => void session.saveNow();
    const onFocus = () => void session.checkExternal();
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        void session.saveNow();
      } else if (k === 'z' && !isEditable(e.target)) {
        e.preventDefault();
        if (e.shiftKey) useStore.getState().redo();
        else useStore.getState().undo();
      } else if (k === 'y' && !isEditable(e.target)) {
        e.preventDefault();
        useStore.getState().redo();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('focus', onFocus);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
}
