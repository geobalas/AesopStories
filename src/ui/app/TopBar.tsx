import { useEffect, useState } from 'react';
import { useStore } from '../../state/store';
import { SAVE_STATUS_TEXT } from '../../storage/autosave';
import type { Problem } from '../../validation';
import { tidyUp } from '../canvas/tidy';
import { formatTime } from './format';
import { session } from './sessionInstance';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const mod = isMac ? '⌘' : 'Ctrl+';

function SaveStatusText() {
  const save = useStore((s) => s.save);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  const text =
    save.status === 'saved' && save.lastSavedAt
      ? `Saved ${formatTime(save.lastSavedAt)}`
      : SAVE_STATUS_TEXT[save.status];
  return (
    <span className={`save-status s-${save.status}`} data-testid="save-status" title={save.error}>
      {text}
    </span>
  );
}

function ViewMenu() {
  const settings = useStore((s) => s.viewSettings);
  const set = useStore((s) => s.setViewSetting);
  return (
    <details className="menu">
      <summary className="btn">View</summary>
      <div className="menu-body">
        <div className="toggle">
          Going back:
          <span className="segmented" role="group" aria-label="Back-edges">
            <button
              type="button"
              aria-pressed={settings.backEdges === 'chips'}
              onClick={() => set('backEdges', 'chips')}
            >
              Chips
            </button>
            <button
              type="button"
              aria-pressed={settings.backEdges === 'arrows'}
              onClick={() => set('backEdges', 'arrows')}
            >
              Arrows
            </button>
          </span>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.showLogic}
            onChange={(e) => set('showLogic', e.target.checked)}
          />
          Show logic
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.minimap}
            onChange={(e) => set('minimap', e.target.checked)}
          />
          Minimap
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={settings.compact}
            onChange={(e) => set('compact', e.target.checked)}
          />
          Compact cards
        </label>
      </div>
    </details>
  );
}

function ProblemsBadge({ problems }: { problems: Problem[] }) {
  const panels = useStore((s) => s.panels);
  const setPanels = useStore((s) => s.setPanels);
  const errors = problems.filter((p) => p.severity === 'error').length;
  const warnings = problems.filter((p) => p.severity === 'warning').length;
  const n = errors + warnings;
  return (
    <button
      type="button"
      className={`btn badge-btn${errors > 0 ? ' has-errors' : n > 0 ? ' has-warnings' : ''}`}
      data-testid="problems-badge"
      title={`${errors} errors, ${warnings} warnings`}
      onClick={() => setPanels({ problemsOpen: !panels.problemsOpen })}
    >
      {n > 0 ? `⚠ ${n}` : '✓'}
    </button>
  );
}

export function TopBar({ problems }: { problems: Problem[] }) {
  const story = useStore((s) => s.story);
  const undoLabel = useStore((s) => s.undoStack.at(-1)?.label);
  const redoLabel = useStore((s) => s.redoStack.at(-1)?.label);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const versionsOpen = useStore((s) => s.versionsOpen);
  const set = useStore((s) => s.set);
  return (
    <header className="topbar">
      <button
        type="button"
        className="btn ghost"
        title="Back to the start screen"
        onClick={() => void session.close()}
      >
        ←
      </button>
      <h1>{story?.name ?? 'Story Graph'}</h1>
      <SaveStatusText />
      <span className="group">
        <button
          type="button"
          className="btn"
          aria-label="Undo"
          title={undoLabel ? `Undo: ${undoLabel} (${mod}Z)` : 'Nothing to undo'}
          disabled={!undoLabel}
          onClick={undo}
        >
          ↶
        </button>
        <button
          type="button"
          className="btn"
          aria-label="Redo"
          title={
            redoLabel ? `Redo: ${redoLabel} (${isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z'})` : 'Nothing to redo'
          }
          disabled={!redoLabel}
          onClick={redo}
        >
          ↷
        </button>
      </span>
      <span className="spacer" />
      <PlayButton />
      <ProblemsBadge problems={problems} />
      <button
        type="button"
        className="btn"
        title="Lay out every scene again automatically (can be undone)"
        onClick={() => void tidyUp()}
      >
        Tidy up
      </button>
      <button
        type="button"
        className="btn"
        aria-pressed={versionsOpen}
        onClick={() => set({ versionsOpen: !versionsOpen })}
      >
        Versions
      </button>
      {story && !story.canWrite ? (
        <button
          type="button"
          className="btn"
          title="Download story.ink, characters.json and endings.json"
          onClick={() => session.download()}
        >
          Download
        </button>
      ) : null}
      <ViewMenu />
    </header>
  );
}

function PlayButton() {
  const open = useStore((s) => s.playOpen);
  const toggle = useStore((s) => s.togglePlay);
  return (
    <button
      type="button"
      className="btn"
      data-testid="play-toggle"
      aria-pressed={open}
      title="Play the story in a chat preview (P)"
      onClick={() => toggle()}
    >
      {open ? '■ Stop' : '▶ Play'}
    </button>
  );
}
