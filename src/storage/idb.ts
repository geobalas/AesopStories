/** IndexedDB key-value store (browser only), via idb-keyval. */
import { createStore, del, get, set } from 'idb-keyval';
import type { KeyValueStore } from './history';

export function idbKv(dbName: string, storeName = 'kv'): KeyValueStore {
  const store = createStore(dbName, storeName);
  return {
    get: <T>(k: string) => get<T>(k, store),
    set: (k, v) => set(k, v, store),
    del: (k) => del(k, store),
  };
}
