/**
 * The app store (CLAUDE.md §6.7). Stage 3: read-only. Sources are replaced as a
 * whole when a story is loaded; derived data is recomputed synchronously and the
 * layout runs asynchronously in a worker.
 */
import { create } from 'zustand';
import type { Sources } from '../edits/patch';
import type { LayoutResult } from '../layout/elk';
import { derive, type Derived } from '../view/derive';

export type BackEdgeMode = 'chips' | 'arrows';

export interface ViewSettings {
  backEdges: BackEdgeMode;
  showLogic: boolean;
  minimap: boolean;
}

export interface LayoutState {
  status: 'idle' | 'running' | 'ready' | 'error';
  key?: string;
  result?: LayoutResult;
  error?: string;
}

export interface AppState {
  sources: Sources | null;
  storyName?: string;
  derived: Derived | null;
  viewSettings: ViewSettings;
  /** Selected tab per condition block (`<scene>#<index>`). */
  condTabs: Record<string, number>;
  layout: LayoutState;
  replaceSources(sources: Sources, storyName?: string): void;
  closeStory(): void;
  setViewSetting<K extends keyof ViewSettings>(key: K, value: ViewSettings[K]): void;
  setCondTab(key: string, tab: number): void;
  setLayout(layout: LayoutState): void;
}

const VIEW_KEY = 'story-graph:view';
const TABS_KEY = 'story-graph:tabs';

const DEFAULT_VIEW: ViewSettings = { backEdges: 'chips', showLogic: true, minimap: false };

function load<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as T) } : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled: the setting just isn't remembered.
  }
}

export const useStore = create<AppState>()((set, get) => ({
  sources: null,
  derived: null,
  viewSettings: load(VIEW_KEY, DEFAULT_VIEW),
  condTabs: load<Record<string, number>>(TABS_KEY, {}),
  layout: { status: 'idle' },

  replaceSources(sources, storyName) {
    set({ sources, storyName: storyName ?? get().storyName, derived: derive(sources) });
  },
  closeStory() {
    set({ sources: null, derived: null, storyName: undefined, layout: { status: 'idle' } });
  },
  setViewSetting(key, value) {
    const viewSettings = { ...get().viewSettings, [key]: value };
    save(VIEW_KEY, viewSettings);
    set({ viewSettings });
  },
  setCondTab(key, tab) {
    const condTabs = { ...get().condTabs, [key]: tab };
    save(TABS_KEY, condTabs);
    set({ condTabs });
  },
  setLayout(layout) {
    set({ layout });
  },
}));
