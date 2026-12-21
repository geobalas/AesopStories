import type { Sources } from '../edits/patch';
import { FILE_KEYS, type FileMeta, type ReadResult, type StoryFolder } from './adapter';
import { hashText } from './hash';

/** Reads all four files of a story folder. Missing files read as '' (intro.json: `null`). */
export async function readStory(folder: StoryFolder): Promise<ReadResult> {
  const sources: Sources = { ink: '', characters: '', endings: '', intro: null };
  const meta = { ink: null, characters: null, endings: null, intro: null } as ReadResult['meta'];
  for (const f of FILE_KEYS) {
    const state = await folder.readFile(f);
    if (state) {
      sources[f] = state.text;
      meta[f] = { lastModified: state.lastModified, hash: hashText(state.text) } satisfies FileMeta;
    }
  }
  return { sources, meta };
}
