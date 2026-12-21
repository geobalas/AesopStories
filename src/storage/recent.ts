/**
 * Recent stories (start screen): up to 200, newest first, stored in the
 * key-value store. Folder stories keep their directory handle so "Continue"
 * can re-open them with one permission click; browser-only stories (fallback)
 * re-open from their newest version.
 */
import type { AdapterKind } from './adapter';
import type { KeyValueStore } from './history';

export const MAX_RECENT = 200;
const KEY = 'recent';

export interface RecentStory {
  key: string;
  name: string;
  kind: AdapterKind;
  lastOpened: number;
  /** When the files were last written by the editor. */
  lastSavedAt?: number;
  /** The writer named it on the start screen: opening it again keeps that name. */
  renamed?: boolean;
  /** Browser-only stories: the .ink file name they were opened from. */
  source?: string;
  /** FileSystemDirectoryHandle for 'fs' stories (structured-cloneable). */
  handle?: unknown;
}

export class RecentStories {
  constructor(private readonly kv: KeyValueStore) {}

  async list(): Promise<RecentStory[]> {
    return (await this.kv.get<RecentStory[]>(KEY)) ?? [];
  }

  async touch(entry: RecentStory): Promise<RecentStory[]> {
    const all = await this.list();
    const old = all.find((r) => r.key === entry.key);
    const list = all.filter((r) => r.key !== entry.key);
    const kept = old?.renamed ? { name: old.name, renamed: true } : {};
    const source = entry.source ?? old?.source;
    const next = [{ ...entry, ...kept, ...(source ? { source } : {}) }, ...list].slice(
      0,
      MAX_RECENT,
    );
    await this.kv.set(KEY, next);
    return next;
  }

  async update(key: string, patch: Partial<RecentStory>): Promise<void> {
    const list = await this.list();
    const i = list.findIndex((r) => r.key === key);
    if (i < 0) return;
    list[i] = { ...list[i]!, ...patch };
    await this.kv.set(KEY, list);
  }

  /** Renames a story on the start screen (a blank name changes nothing). */
  async rename(key: string, name: string): Promise<RecentStory[]> {
    const clean = name.trim();
    if (clean) await this.update(key, { name: clean, renamed: true });
    return this.list();
  }

  /**
   * The newest browser-only story opened from a .ink file with this name
   * (older entries didn't record it, so their name stands in).
   */
  async copyOf(storyFile: string): Promise<RecentStory | undefined> {
    const base = storyFile.replace(/\.ink$/i, '');
    return (await this.list()).find(
      (r) => r.kind === 'fallback' && (r.source ? r.source === storyFile : r.name === base),
    );
  }

  async forget(key: string): Promise<RecentStory[]> {
    const next = (await this.list()).filter((r) => r.key !== key);
    await this.kv.set(KEY, next);
    return next;
  }
}

/** `base`, or `base (2)`, `base (3)`, … whichever no story has yet (case ignored). */
export function uniqueName(names: readonly string[], base: string): string {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  let i = 2;
  while (taken.has(`${base} (${i})`.toLowerCase())) i++;
  return `${base} (${i})`;
}
