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

/** Files that were opened in this browser before, waiting for "continue or new copy". */
interface Copy {
  entry: RecentStory;
  files: PickedFile[];
  /** When that copy last changed (its newest version). */
  at: number;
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
  const [copy, setCopy] = useState<Copy>();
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
  const openFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = await readFiles(list);
    const r = await run(session.openFiles(files));
    if (!r.ok && 'copyOf' in r) {
      const at = (await session.env.history.latest(r.copyOf.key))?.timestamp;
      setCopy({ entry: r.copyOf, files, at: at ?? r.copyOf.lastOpened });
    }
  };
  const forget = async (key: string) => setRecent(await session.env.recents.forget(key));
  const rename = async (key: string, name: string) =>
    setRecent(await session.env.recents.rename(key, name));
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

      {copy ? (
        <div className="banner copy-of" role="alertdialog" aria-label="Opened before">
          <p>
            You already have “{copy.entry.name}” in this browser, last changed {formatWhen(copy.at)}
            .
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setCopy(undefined);
                void run(session.continueRecent(copy.entry));
              }}
            >
              Continue that one
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setCopy(undefined);
                void run(session.openFiles(copy.files, true));
              }}
            >
              Open as a new copy
            </button>
            <button type="button" className="btn" onClick={() => setCopy(undefined)}>
              Cancel
            </button>
          </div>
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
          {latest ? (
            <div className="latest-rename">
              <Rename
                name={latest.name}
                label={`Rename “${latest.name}”`}
                onRename={(n) => void rename(latest.key, n)}
              />
            </div>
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
        <RecentList
          stories={others}
          onOpen={(r) => void run(session.continueRecent(r))}
          onForget={(key) => void forget(key)}
          onRename={(key, name) => void rename(key, name)}
        />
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

/** How many recent stories show before "Show all". */
const FIRST = 5;

/** Recent stories: the newest few, then all of them, with a search box when there are many. */
function RecentList({
  stories,
  onOpen,
  onForget,
  onRename,
}: {
  stories: RecentStory[];
  onOpen: (r: RecentStory) => void;
  onForget: (key: string) => void;
  onRename: (key: string, name: string) => void;
}) {
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = all
    ? stories.filter((r) => !q || r.name.toLowerCase().includes(q))
    : stories.slice(0, FIRST);
  return (
    <section className="recent" data-testid="recent">
      <h2>Recent stories</h2>
      {all && stories.length > 10 ? (
        <input
          type="search"
          className="recent-search"
          placeholder="Find a story"
          aria-label="Find a story"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
      ) : null}
      <ul>
        {shown.map((r) => (
          <li key={r.key}>
            <button type="button" className="link" onClick={() => onOpen(r)}>
              {r.name}
            </button>
            <span className="muted">{formatWhen(r.lastOpened)}</span>
            <Rename name={r.name} onRename={(n) => onRename(r.key, n)} />
            <button type="button" className="link muted" onClick={() => onForget(r.key)}>
              Forget
            </button>
          </li>
        ))}
      </ul>
      {all && shown.length === 0 ? <p className="muted">No story matches “{query}”.</p> : null}
      {stories.length > FIRST ? (
        <button
          type="button"
          className="link"
          onClick={() => {
            setAll((v) => !v);
            setQuery('');
          }}
        >
          {all ? 'Show fewer' : `Show all ${stories.length}`}
        </button>
      ) : null}
    </section>
  );
}

/** "Rename", then a name box: Enter or leaving it saves, Escape cancels. */
function Rename({
  name,
  label = 'Rename',
  onRename,
}: {
  name: string;
  label?: string;
  onRename: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const done = useRef(false);
  if (!editing) {
    return (
      <button
        type="button"
        className="link muted"
        onClick={() => {
          done.current = false;
          setValue(name);
          setEditing(true);
        }}
      >
        {label}
      </button>
    );
  }
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save && value.trim() && value.trim() !== name) onRename(value);
    setEditing(false);
  };
  return (
    <input
      className="rename-input"
      aria-label="Story name"
      value={value}
      autoFocus
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}
