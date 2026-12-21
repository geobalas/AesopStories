/**
 * Version history (CLAUDE.md §7.1): snapshots of the sources in a key-value
 * store (IndexedDB in the browser, memory in tests). Snapshots recorded before
 * intro.json was a story file have no `intro`; they read as `intro: null`.
 *
 * Layout in the store: `index:<storyKey>` → SnapshotMeta[] (oldest first),
 * `snap:<id>` → Sources.
 */
import type { Sources } from '../edits/patch';
import { hashSources } from './hash';
import { summarizeChange } from './summary';

export type SnapshotReason = 'autosave' | 'manual' | 'before-restore' | 'before-reload';

export interface SnapshotMeta {
  id: string;
  storyKey: string;
  timestamp: number;
  reason: SnapshotReason;
  /** The writer's name for a manual version. */
  name?: string;
  summary: string;
  hash: string;
}

export interface Snapshot extends SnapshotMeta {
  sources: Sources;
}

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export function memoryKv(): KeyValueStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: <T>(k: string) => Promise.resolve(structuredClone(data.get(k)) as T | undefined),
    set: (k, v) => {
      data.set(k, structuredClone(v));
      return Promise.resolve();
    },
    del: (k) => {
      data.delete(k);
      return Promise.resolve();
    },
  };
}

/** Sources as stored; older snapshots have no intro. */
type StoredSources = Omit<Sources, 'intro'> & { intro?: string | null };

const normalize = (s: StoredSources): Sources => ({ ...s, intro: s.intro ?? null });

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Local calendar day of a timestamp, e.g. "2026-12-20". */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Which snapshots to keep: everything from the last hour; then the newest per
 * 10 minutes for 24 h; then the newest per day for 30 days; plus every manual
 * and "before-…" snapshot, and always the newest one.
 */
export function retainedIds(metas: readonly SnapshotMeta[], now: number): Set<string> {
  const keep = new Set<string>();
  const buckets = new Map<string, SnapshotMeta>();
  let newest: SnapshotMeta | undefined;
  for (const m of metas) {
    if (!newest || m.timestamp > newest.timestamp) newest = m;
    const age = now - m.timestamp;
    if (m.reason !== 'autosave' || age < HOUR) {
      keep.add(m.id);
      continue;
    }
    let bucket: string;
    if (age < DAY) bucket = `m${Math.floor(m.timestamp / (10 * MINUTE))}`;
    else if (age < 30 * DAY) bucket = `d${dayKey(m.timestamp)}`;
    else continue;
    const cur = buckets.get(bucket);
    if (!cur || m.timestamp > cur.timestamp) buckets.set(bucket, m);
  }
  for (const m of buckets.values()) keep.add(m.id);
  if (newest) keep.add(newest.id);
  return keep;
}

export class History {
  private queue: Promise<unknown> = Promise.resolve();
  private seq = 0;

  constructor(
    private readonly kv: KeyValueStore,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Snapshots of a story, newest first. */
  async list(storyKey: string): Promise<SnapshotMeta[]> {
    await this.queue;
    return [...(await this.index(storyKey))].reverse();
  }

  async get(id: string): Promise<Snapshot | undefined> {
    const stored = await this.kv.get<StoredSources>(`snap:${id}`);
    if (!stored) return undefined;
    const sources = normalize(stored);
    const storyKey = id.slice(0, id.lastIndexOf('@'));
    const meta = (await this.index(storyKey)).find((m) => m.id === id);
    return meta ? { ...meta, sources } : undefined;
  }

  async latest(storyKey: string): Promise<Snapshot | undefined> {
    const [first] = await this.list(storyKey);
    return first ? this.get(first.id) : undefined;
  }

  /**
   * Records a snapshot. An autosave identical to the newest snapshot is not
   * stored (returns undefined). Prunes old snapshots afterwards.
   */
  record(
    storyKey: string,
    sources: Sources,
    reason: SnapshotReason,
    name?: string,
    /** What to summarise against when this is the story's first snapshot (the opened files). */
    baseline?: Sources,
  ): Promise<SnapshotMeta | undefined> {
    const run = async () => {
      const index = await this.index(storyKey);
      const hash = hashSources(sources);
      const prev = index.at(-1);
      if (reason === 'autosave' && prev?.hash === hash) return undefined;
      const stored = prev ? await this.kv.get<StoredSources>(`snap:${prev.id}`) : undefined;
      const prevSources = stored ? normalize(stored) : prev ? undefined : baseline;
      const timestamp = Math.max(this.now(), (prev?.timestamp ?? 0) + 1);
      const meta: SnapshotMeta = {
        id: `${storyKey}@${timestamp.toString(36)}.${(this.seq++).toString(36)}`,
        storyKey,
        timestamp,
        reason,
        summary: summarizeChange(prevSources, sources),
        hash,
        ...(name ? { name } : {}),
      };
      await this.kv.set(`snap:${meta.id}`, { ...sources });
      index.push(meta);
      await this.writeIndex(storyKey, await this.pruned(index));
      return meta;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async pruned(index: SnapshotMeta[]): Promise<SnapshotMeta[]> {
    const keep = retainedIds(index, this.now());
    for (const m of index) if (!keep.has(m.id)) await this.kv.del(`snap:${m.id}`);
    return index.filter((m) => keep.has(m.id));
  }

  private async index(storyKey: string): Promise<SnapshotMeta[]> {
    return (await this.kv.get<SnapshotMeta[]>(`index:${storyKey}`)) ?? [];
  }

  private writeIndex(storyKey: string, index: SnapshotMeta[]): Promise<void> {
    return this.kv.set(`index:${storyKey}`, index);
  }
}
