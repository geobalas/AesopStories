import { pickSources, type PickResult } from '../../storage/fallback';

export async function readPicked(list: FileList | File[]): Promise<PickResult> {
  const files = await Promise.all(
    [...list].map(async (f) => ({ name: f.name, text: await f.text() })),
  );
  return pickSources(files);
}
