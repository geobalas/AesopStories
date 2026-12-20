import { useEffect, useRef, useState } from 'react';
import type { OpenResult } from '../../state/session';
import type { PickedFile } from '../../storage/fallback';
import type { RecentStory } from '../../storage/recent';
import { session } from '../app/sessionInstance';
import { formatTime, formatWhen } from '../app/format';
import { NewStoryForm } from './NewStoryForm';

async function readFiles(list: FileList | File[]): Promise<PickedFile[]> {
  return Promise.all(
    [...list].map(async (f) => ({
      name: f.name,
      text: await f.text(),
      lastModified: f.lastModified,
    })),
  );
}

interface Unsaved {
  entry: RecentStory;
  at: number;
}

export function StartScreen() {
  const [recent, setRecent] = useState<RecentStory[]>([]);
  const [unsaved, setUnsaved] = useState<Unsaved>();
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const kind = session.env.kind;

  useEffect(() => {
    void (async () => {
      const list = await session.env.recents.list();
      setRecent(list);
      const first = list[0];
      if (first?.kind === 'fs') {
        const latest = (await session.env.history.list(first.key))[0];
        if (latest && latest.timestamp > (first.lastSavedAt ?? Infinity)) {
          setUnsaved({ entry: first, at: latest.timestamp });
        }
      }
    })();
  }, []);

  const run = async (p: Promise<OpenResult>) => {
    try {
      const r = await p;
      if (!r.ok && 'error' in r) setError(r.error);
      else setError(undefined);
      return r;
    } catch (e) {
      setError(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
      return { ok: false as const, error: String(e) };
    }
  };
  const openFiles = async (files: FileList | null) => {
    if (files && files.length > 0) await run(session.openFiles(await readFiles(files)));
  };
  const forget = async (key: string) => setRecent(await session.env.recents.forget(key));
  const memoryFolders = kind === 'memory' ? [...(session.env.disk?.folders.keys() ?? [])] : [];
  const [latest, ...others] = recent;

  return (
    <main
      className="start"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void openFiles(e.dataTransfer.files);
      }}
    >
      <h1>Story Graph</h1>
      {unsaved ? (
        <div className="banner" role="status">
          Restore unsaved work from {formatTime(unsaved.at)}?
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              void run(session.continueRecent(unsaved.entry)).then(async (r) => {
                if (r.ok) await session.acceptRestoreOffer();
              })
            }
          >
            Restore
          </button>
          <button type="button" className="btn" onClick={() => setUnsaved(undefined)}>
            Not now
          </button>
        </div>
      ) : null}

      {creating ? (
        <NewStoryForm
          onCancel={() => setCreating(false)}
          onCreate={(input) => void run(session.newStory(input))}
          folderNote={kind === 'fs' ? 'Next, choose an empty folder for the story.' : undefined}
        />
      ) : (
        <div className="start-actions">
          {latest ? (
            <button
              type="button"
              className="btn primary big"
              onClick={() => void run(session.continueRecent(latest))}
            >
              Continue “{latest.name}”<small>Last opened {formatWhen(latest.lastOpened)}</small>
            </button>
          ) : null}
          {kind === 'fs' ? (
            <button
              type="button"
              className="btn big"
              onClick={() => void run(session.openWithPicker())}
            >
              Open story folder…
            </button>
          ) : null}
          {kind !== 'fs' ? (
            <>
              <button type="button" className="btn big" onClick={() => input.current?.click()}>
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
                  void openFiles(e.target.files);
                  e.target.value = '';
                }}
              />
            </>
          ) : null}
          <button type="button" className="btn big" onClick={() => setCreating(true)}>
            New story…
          </button>
        </div>
      )}

      {error ? <p className="error">{error}</p> : null}

      {others.length > 0 ? (
        <section className="recent">
          <h2>Recent stories</h2>
          <ul>
            {others.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  className="link"
                  onClick={() => void run(session.continueRecent(r))}
                >
                  {r.name}
                </button>
                <span className="muted">{formatWhen(r.lastOpened)}</span>
                <button type="button" className="link muted" onClick={() => void forget(r.key)}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {memoryFolders.length > 0 ? (
        <div className="fixtures">
          Test stories:
          {memoryFolders.map((f) => (
            <button
              key={f}
              type="button"
              className="link"
              onClick={() => void run(session.openMemory(f))}
            >
              {f}
            </button>
          ))}
        </div>
      ) : null}

      {kind === 'fallback' ? (
        <p className="note">
          This browser can't save into a folder, so your work is saved in the browser. Use Download
          to get the files. Chrome or Edge saves straight into the story folder.
        </p>
      ) : null}
    </main>
  );
}
