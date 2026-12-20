/**
 * Recent stories (start screen): up to 8, newest first, stored in the
 * key-value store. Folder stories keep their directory handle so "Continue"
 * can re-open them with one permission click; browser-only stories (fallback)
 * re-open from their newest version.
 */
import type { AdapterKind } from './adapter';
import type { KeyValueStore } from './history';

export const MAX_RECENT = 8;
const KEY = 'recent';

export interface RecentStory {
  key: string;
  name: string;
  kind: AdapterKind;
  lastOpened: number;
  /** When the files were last written by the editor. */
  lastSavedAt?: number;
  /** FileSystemDirectoryHandle for 'fs' stories (structured-cloneable). */
  handle?: unknown;
}

export class RecentStories {
  constructor(private readonly kv: KeyValueStore) {}

  async list(): Promise<RecentStory[]> {
    return (await this.kv.get<RecentStory[]>(KEY)) ?? [];
  }

  async touch(entry: RecentStory): Promise<RecentStory[]> {
    const list = (await this.list()).filter((r) => r.key !== entry.key);
    const next = [entry, ...list].slice(0, MAX_RECENT);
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

  async forget(key: string): Promise<RecentStory[]> {
    const next = (await this.list()).filter((r) => r.key !== key);
    await this.kv.set(KEY, next);
    return next;
  }
}
