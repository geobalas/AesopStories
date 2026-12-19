/** Browser-only: ELK running in a Web Worker, with a result cache (CLAUDE.md §6.5). */
import ELK from 'elkjs/lib/elk-api.js';
import workerUrl from 'elkjs/lib/elk-worker.min.js?url';
import { computeLayout, layoutKey, type ElkLike, type LayoutInput, type LayoutResult } from './elk';

let elk: ElkLike | undefined;
const cache = new Map<string, LayoutResult>();
const CACHE_LIMIT = 20;

function instance(): ElkLike {
  elk ??= new ELK({ workerUrl }) as unknown as ElkLike;
  return elk;
}

/** Lays out the input, reusing the previous result when nothing relevant changed. */
export async function layoutInWorker(
  input: LayoutInput,
): Promise<{ key: string; result: LayoutResult }> {
  const key = layoutKey(input);
  const hit = cache.get(key);
  if (hit) return { key, result: hit };
  const result = await computeLayout(input, instance());
  cache.set(key, result);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return { key, result };
}
