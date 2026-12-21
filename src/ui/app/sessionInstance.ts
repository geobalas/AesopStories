/**
 * The page's single editing session, chosen from the URL:
 * `?storage=memory` (or `?fixture=…` in dev) uses in-memory folders seeded
 * with the fixtures; otherwise folder access when the browser has it, else the
 * fallback.
 */
import { Session, defaultAdapterKind } from '../../state/session';
import { useStore } from '../../state/store';
import { History } from '../../storage/history';
import { idbKv } from '../../storage/idb';
import { MemoryDisk } from '../../storage/memory';
import { RecentStories } from '../../storage/recent';
import { fixtureNames, loadFixture } from './fixtures';

const kind = defaultAdapterKind(window.location.search);
const kv = idbKv(kind === 'memory' ? 'story-graph-memory' : 'story-graph');
const disk = kind === 'memory' ? new MemoryDisk() : undefined;

export const session = new Session({
  kind,
  history: new History(kv),
  recents: new RecentStories(kv),
  ...(disk ? { disk } : {}),
  persist: async () => navigator.storage?.persist?.(),
});

/** Seeds the memory disk with the fixtures (dev). Resolves when done. */
export const memoryReady: Promise<void> = (async () => {
  if (!disk) return;
  for (const name of fixtureNames()) {
    const s = await loadFixture(name);
    if (!s) continue;
    disk.setFolder(
      name,
      {
        'story.ink': s.ink,
        'characters.json': s.characters || undefined,
        'endings.json': s.endings || undefined,
        'intro.json': s.intro ?? undefined,
      },
      1,
    ); // old files, as on a real disk: browser versions from earlier sessions are newer
  }
  // Test hook: e2e reads and changes files "on disk" through this.
  (window as unknown as { __storyGraph: unknown }).__storyGraph = {
    disk,
    session,
    store: useStore,
  };
})();
