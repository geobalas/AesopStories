/** Dev only: load a fixture with `?fixture=<name>`. Not included in production builds. */
import type { Sources } from '../../edits/patch';

const files: Record<string, () => Promise<string>> = import.meta.env.DEV
  ? import.meta.glob<string>('/fixtures/**/*.{ink,json}', { query: '?raw', import: 'default' })
  : {};

export function fixtureNames(): string[] {
  const names = new Set<string>();
  for (const path of Object.keys(files)) {
    const m = /^\/fixtures\/(?:([^/]+)\/story\.ink|([^/]+)\.ink)$/.exec(path);
    if (m) names.add((m[1] ?? m[2])!);
  }
  return [...names].sort();
}

export async function loadFixture(name: string): Promise<Sources | undefined> {
  const read = async (path: string) => (files[path] ? await files[path]() : undefined);
  const ink = (await read(`/fixtures/${name}/story.ink`)) ?? (await read(`/fixtures/${name}.ink`));
  if (ink === undefined) return undefined;
  return {
    ink,
    characters: (await read(`/fixtures/${name}/characters.json`)) ?? '',
    endings: (await read(`/fixtures/${name}/endings.json`)) ?? '',
    intro: (await read(`/fixtures/${name}/intro.json`)) ?? null,
  };
}
