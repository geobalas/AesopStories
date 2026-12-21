/**
 * Find (Cmd/Ctrl+F): searches message and reply text, scene names and tags.
 * Enter goes to the next result, Shift+Enter to the previous one, Esc closes.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../state/store';
import { findInStory, type FindHit } from '../../view';

const KIND: Record<FindHit['kind'], string> = {
  scene: 'Scene',
  message: 'Message',
  reply: 'Reply',
  tag: 'Tag',
};

export function FindBar() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  /** The result last shown; -1 before the first Enter. */
  const [at, setAt] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const story = useStore((s) => s.derived?.analysis.story);
  const hits = useMemo(() => (story ? findInStory(story, query) : []), [story, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setOpen(true);
        // Already open: put the cursor back in the box.
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const go = (dir: 1 | -1) => {
    if (hits.length === 0) return;
    const next = at < 0 ? (dir > 0 ? 0 : hits.length - 1) : (at + dir + hits.length) % hits.length;
    setAt(next);
    const h = hits[next]!;
    useStore
      .getState()
      .select({ knot: h.knot, ...(h.cstId !== undefined ? { cstId: h.cstId } : {}) }, true);
  };
  const close = () => {
    setOpen(false);
    setAt(-1);
  };
  const current = at >= 0 && at < hits.length ? hits[at] : undefined;
  const count =
    query.trim() === ''
      ? ''
      : hits.length === 0
        ? 'No results'
        : current
          ? `${at + 1} of ${hits.length}`
          : `${hits.length} found`;
  return (
    <div className="find-bar" role="search" data-testid="find-bar">
      <input
        ref={input}
        type="search"
        autoFocus
        placeholder="Find messages, replies, scenes, tags"
        aria-label="Find"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            go(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            close();
          }
        }}
      />
      <span className="find-count" data-testid="find-count">
        {count}
      </span>
      {current ? (
        <span className="find-where muted" title={current.text}>
          {KIND[current.kind]} in {current.knot}
        </span>
      ) : null}
      <button
        type="button"
        className="btn small"
        aria-label="Previous result"
        disabled={hits.length === 0}
        onClick={() => go(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="btn small"
        aria-label="Next result"
        disabled={hits.length === 0}
        onClick={() => go(1)}
      >
        ↓
      </button>
      <button type="button" className="btn small" aria-label="Close find" onClick={close}>
        ✕
      </button>
    </div>
  );
}
