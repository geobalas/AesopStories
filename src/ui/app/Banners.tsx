import { useEffect, useState } from 'react';
import { useStore } from '../../state/store';
import { formatTime } from './format';
import { session } from './sessionInstance';

const FALLBACK_NOTE_KEY = 'story-graph:fallback-note';

export function Banners() {
  const conflict = useStore((s) => s.conflict);
  const offer = useStore((s) => s.restoreOffer);
  const story = useStore((s) => s.story);
  const sources = useStore((s) => s.sources);
  const set = useStore((s) => s.set);
  const [noteSeen, setNoteSeen] = useState(
    () => !!globalThis.localStorage?.getItem(FALLBACK_NOTE_KEY),
  );

  const fileNames = conflict?.files.map((f) => story?.files[f] ?? f).join(' and ');
  return (
    <div className="banners">
      {conflict && sources ? (
        <div className="banner warn" role="alert" data-testid="conflict-banner">
          <span>
            {fileNames} {conflict.files.length === 1 ? 'was' : 'were'} changed outside the editor.
          </span>
          <button
            type="button"
            className="btn"
            title="Your current work goes to Versions first"
            onClick={() => void session.loadTheirs()}
          >
            Load theirs
          </button>
          <button
            type="button"
            className="btn"
            title="Overwrite the file with the editor's version"
            onClick={() => void session.keepMine()}
          >
            Keep mine
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              set({
                compare: {
                  title: 'Changed outside the editor',
                  leftLabel: 'On disk (theirs)',
                  rightLabel: 'In the editor (mine)',
                  left: conflict.theirs,
                  right: sources,
                },
              })
            }
          >
            Compare
          </button>
        </div>
      ) : null}
      {offer ? (
        <div className="banner" role="status" data-testid="restore-banner">
          <span>Restore unsaved work from {formatTime(offer.timestamp)}?</span>
          <button
            type="button"
            className="btn primary"
            onClick={() => void session.acceptRestoreOffer()}
          >
            Restore
          </button>
          <button type="button" className="btn" onClick={() => set({ restoreOffer: undefined })}>
            Not now
          </button>
        </div>
      ) : null}
      {story && !story.canWrite && !noteSeen ? (
        <div className="banner" role="status">
          <span>
            Your work is saved in this browser. Use Download to get the files. Chrome or Edge saves
            straight into the story folder.
          </span>
          <button
            type="button"
            className="btn"
            onClick={() => {
              globalThis.localStorage?.setItem(FALLBACK_NOTE_KEY, '1');
              setNoteSeen(true);
            }}
          >
            Got it
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => set({ toast: undefined }), 5000);
    return () => clearTimeout(id);
  }, [toast, set]);
  return toast ? (
    <div className="toast" role="status" data-testid="toast">
      {toast.text}
    </div>
  ) : null;
}
