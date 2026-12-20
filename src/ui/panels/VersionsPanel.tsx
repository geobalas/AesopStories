import { useCallback, useEffect, useState } from 'react';
import { storagePersisted } from '../../state/session';
import { useStore } from '../../state/store';
import type { SnapshotMeta, SnapshotReason } from '../../storage/history';
import { formatDay, formatTime } from '../app/format';
import { session } from '../app/sessionInstance';

const REASON: Record<SnapshotReason, { icon: string; text: string }> = {
  autosave: { icon: '⟳', text: 'Auto-saved' },
  manual: { icon: '★', text: 'Saved version' },
  'before-restore': { icon: '↺', text: 'Before restore' },
  'before-reload': { icon: '⇣', text: 'Before reload' },
};

export function VersionsPanel() {
  const open = useStore((s) => s.versionsOpen);
  const sources = useStore((s) => s.sources);
  const save = useStore((s) => s.save);
  const set = useStore((s) => s.set);
  const [versions, setVersions] = useState<SnapshotMeta[]>([]);
  const [naming, setNaming] = useState<string | undefined>();
  const [persisted, setPersisted] = useState<boolean | undefined>();

  const refresh = useCallback(() => void session.listVersions().then(setVersions), []);
  useEffect(() => {
    if (open) refresh();
  }, [open, refresh, save.status, save.lastSavedAt]);
  useEffect(() => {
    if (open) void storagePersisted().then(setPersisted);
  }, [open]);

  if (!open) return null;
  const groups = new Map<string, SnapshotMeta[]>();
  for (const v of versions) {
    const day = formatDay(v.timestamp);
    groups.set(day, [...(groups.get(day) ?? []), v]);
  }
  const compare = async (v: SnapshotMeta) => {
    const snap = await session.getVersion(v.id);
    if (snap && sources) {
      set({
        compare: {
          title: `Version from ${formatTime(v.timestamp)} compared with now`,
          leftLabel: `Version ${formatTime(v.timestamp)}`,
          rightLabel: 'Now',
          left: snap.sources,
          right: sources,
        },
      });
    }
  };

  return (
    <aside className="drawer" aria-label="Versions" data-testid="versions">
      <header>
        <h2>Versions</h2>
        <button
          type="button"
          className="btn ghost"
          aria-label="Close versions"
          onClick={() => set({ versionsOpen: false })}
        >
          ×
        </button>
      </header>
      {naming === undefined ? (
        <button type="button" className="btn" onClick={() => setNaming('')}>
          Save version…
        </button>
      ) : (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void session.saveVersion(naming.trim() || 'Saved version').then(refresh);
            setNaming(undefined);
          }}
        >
          <input
            autoFocus
            aria-label="Version name"
            placeholder="Version name"
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
          />
          <button type="submit" className="btn primary">
            Save
          </button>
        </form>
      )}
      <div className="versions-list">
        {versions.length === 0 ? (
          <p className="muted">No versions yet. They appear as you work.</p>
        ) : null}
        {[...groups].map(([day, list]) => (
          <section key={day}>
            <h3>{day}</h3>
            <ul>
              {list.map((v) => (
                <li key={v.id} data-testid="version">
                  <span className="when" title={REASON[v.reason].text}>
                    <span className="reason">{REASON[v.reason].icon}</span>{' '}
                    {formatTime(v.timestamp)}
                  </span>
                  <span className="what">
                    {v.name ? <strong>{v.name}</strong> : null}
                    <span className="muted">
                      {v.reason === 'autosave' ? v.summary : REASON[v.reason].text}
                    </span>
                  </span>
                  <span className="actions">
                    <button type="button" className="link" onClick={() => void compare(v)}>
                      Compare
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => void session.restoreVersion(v.id).then(refresh)}
                    >
                      Restore
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <footer className="muted">
        {persisted === true
          ? 'Browser history protected'
          : persisted === false
            ? 'Browser may clear old versions if space runs low'
            : ''}
      </footer>
    </aside>
  );
}
