import type { Sources } from '../../src/edits';
import { readStory } from '../../src/storage/read';
import { MemoryDisk } from '../../src/storage/memory';
import { History, memoryKv } from '../../src/storage/history';
import { SaveController, type SaveEvents, type SaveStatus } from '../../src/storage/autosave';

export const INK = '=== a ===\nHi # from:x\n';
export const CHARS =
  '[\n  { "id": "x", "name": "X", "avatarColor": "#112233", "startsUnlocked": true }\n]\n';
export const ENDS = '{}\n';

export async function setup(
  files: Record<string, string | undefined> = {
    'story.ink': INK,
    'characters.json': CHARS,
    'endings.json': ENDS,
  },
) {
  const disk = new MemoryDisk();
  disk.setFolder('s', files);
  const folder = disk.open('s');
  const kv = memoryKv();
  const history = new History(kv);
  const initial = await readStory(folder);
  const log: SaveStatus[] = [];
  const conflicts: Parameters<NonNullable<SaveEvents['conflict']>>[0][] = [];
  const reloads: Sources[] = [];
  const ctl = new SaveController({
    folder,
    history,
    initial,
    events: {
      status: (s) => log.push(s),
      conflict: (c) => conflicts.push(c),
      reload: (s) => reloads.push(s),
    },
  });
  return { disk, folder, kv, history, initial, ctl, log, conflicts, reloads };
}
