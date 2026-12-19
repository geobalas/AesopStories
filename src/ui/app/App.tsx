import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../state/store';
import { Canvas } from '../canvas/Canvas';
import { fixtureNames, loadFixture } from './fixtures';
import { readPicked } from './openFiles';

function useOpenFiles() {
  const replaceSources = useStore((s) => s.replaceSources);
  const [error, setError] = useState<string>();
  const open = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const result = await readPicked(files);
    if (!result.ok) setError(result.error);
    else {
      setError(undefined);
      replaceSources(result.sources, result.storyFile);
    }
  };
  return { open, error };
}

function OpenFilesButton({ onFiles }: { onFiles: (f: FileList | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn" onClick={() => input.current?.click()}>
        Open files…
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept=".ink,.json"
        hidden
        data-testid="open-files"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );
}

function TopBar({ onFiles }: { onFiles: (f: FileList | null) => void }) {
  const storyName = useStore((s) => s.storyName);
  const settings = useStore((s) => s.viewSettings);
  const set = useStore((s) => s.setViewSetting);
  return (
    <header className="topbar">
      <h1>Story Graph</h1>
      {storyName ? <span className="story-name">{storyName}</span> : null}
      <span className="spacer" />
      <span className="toggle">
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
      </span>
      <label className="toggle">
        <input
          type="checkbox"
          checked={settings.showLogic}
          onChange={(e) => set('showLogic', e.target.checked)}
        />
        Logic
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={settings.minimap}
          onChange={(e) => set('minimap', e.target.checked)}
        />
        Minimap
      </label>
      <OpenFilesButton onFiles={onFiles} />
    </header>
  );
}

function StartScreen({
  onFiles,
  error,
}: {
  onFiles: (f: FileList | null) => void;
  error?: string;
}) {
  const fixtures = import.meta.env.DEV ? fixtureNames() : [];
  return (
    <main
      className="start"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onFiles(e.dataTransfer.files);
      }}
    >
      <h1>Story Graph</h1>
      <p>Open story.ink together with characters.json and endings.json, or drop the files here.</p>
      <OpenFilesButton onFiles={onFiles} />
      {error ? <p className="error">{error}</p> : null}
      {fixtures.length > 0 ? (
        <div className="fixtures">
          Dev fixtures:
          {fixtures.map((f) => (
            <a key={f} href={`?fixture=${encodeURIComponent(f)}`}>
              {f}
            </a>
          ))}
        </div>
      ) : null}
    </main>
  );
}

export function App() {
  const hasStory = useStore((s) => s.sources !== null);
  const replaceSources = useStore((s) => s.replaceSources);
  const { open, error } = useOpenFiles();

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const name = new URLSearchParams(window.location.search).get('fixture');
    if (!name) return;
    void loadFixture(name).then((sources) => {
      if (sources) replaceSources(sources, name);
    });
  }, [replaceSources]);

  const onFiles = (f: FileList | null) => void open(f);
  return (
    <div className="app">
      {hasStory ? (
        <>
          <TopBar onFiles={onFiles} />
          <Canvas />
        </>
      ) : (
        <StartScreen onFiles={onFiles} error={error} />
      )}
    </div>
  );
}
