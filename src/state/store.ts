/**
 * The app store (CLAUDE.md §6.7). The only ways to change `sources` are
 * `dispatch(op)` (an edit, undoable), `loadStory` (opening a story) and
 * `replaceSources` (restoring a version or reloading from disk; undoable).
 * Derived data is recomputed synchronously; layout runs in a worker.
 */
import { create } from 'zustand';
import {
  applyPatches,
  computePatches,
  describeOp,
  type EditOp,
  type FileKey,
  type Sources,
} from '../edits';
import type { CompilerMessage } from '../compiler/compile';
import type { LayoutResult } from '../layout/elk';
import type { Severity } from '../syntax';
import type { AdapterKind } from '../storage/adapter';
import type { ExternalChange, SaveStatus } from '../storage/autosave';
import type { Snapshot } from '../storage/history';
import type { StoryView } from '../view/cards';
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
  /** The view the result was computed for (cards render from it until the next result). */
  view?: StoryView;
  error?: string;
}

export interface StoryInfo {
  key: string;
  name: string;
  kind: AdapterKind;
  files: Record<FileKey, string>;
  canWrite: boolean;
}

export interface SaveState {
  status: SaveStatus;
  lastSavedAt?: number;
  error?: string;
}

export interface UndoEntry {
  sources: Sources;
  label: string;
}

export interface CompareSpec {
  title: string;
  leftLabel: string;
  rightLabel: string;
  left: Sources;
  right: Sources;
}

export const UNDO_LIMIT = 300;

export interface CompileState {
  status: 'idle' | 'running' | 'ok' | 'error';
  messages: CompilerMessage[];
  /** The ink the messages are for (they may lag behind while typing). */
  ink?: string;
}

/** The selected item (or scene). */
export interface Selection {
  knot: string;
  cstId?: number;
}

export interface PanelState {
  problemsOpen: boolean;
  filter: Record<Severity, boolean>;
}

export interface AppState {
  sources: Sources | null;
  story?: StoryInfo;
  derived: Derived | null;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  save: SaveState;
  /** A file changed on disk while there were unsaved edits. */
  conflict?: ExternalChange;
  /** Unsaved work found in versions that is newer than the files. */
  restoreOffer?: Snapshot;
  toast?: { id: number; text: string };
  versionsOpen: boolean;
  compare?: CompareSpec;
  viewSettings: ViewSettings;
  compile: CompileState;
  selection: Selection | null;
  /** A request for the canvas to centre on something (n makes repeats distinct). */
  focus?: Selection & { n: number };
  panels: PanelState;
  /** Selected tab per condition block (`<scene>#<index>`). */
  condTabs: Record<string, number>;
  layout: LayoutState;

  loadStory(sources: Sources, story: StoryInfo): void;
  closeStory(): void;
  /** Applies an edit. Returns false when it changed nothing. */
  dispatch(op: EditOp): boolean;
  /** Replaces the sources as one undoable step (restore a version, reload from disk). */
  replaceSources(sources: Sources, label: string): void;
  undo(): void;
  redo(): void;
  set(patch: Partial<AppState>): void;
  showToast(text: string): void;
  setViewSetting<K extends keyof ViewSettings>(key: K, value: ViewSettings[K]): void;
  setCondTab(key: string, tab: number): void;
  setLayout(layout: LayoutState): void;
  /** Selects an item (or scene), opens the condition tabs it's in, and centres it. */
  select(selection: Selection | null, centre?: boolean): void;
  setPanels(patch: Partial<PanelState>): void;
}

const VIEW_KEY = 'story-graph:view';
const TABS_KEY = 'story-graph:tabs';
const PANELS_KEY = 'story-graph:panels';
const DEFAULT_PANELS: PanelState = {
  problemsOpen: true,
  filter: { error: true, warning: true, info: true },
};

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

let focusSeq = 0;

const push = (stack: UndoEntry[], entry: UndoEntry) => [...stack, entry].slice(-UNDO_LIMIT);

let toastSeq = 0;

export const useStore = create<AppState>()((set, get) => ({
  sources: null,
  derived: null,
  undoStack: [],
  redoStack: [],
  save: { status: 'saved' },
  versionsOpen: false,
  viewSettings: load(VIEW_KEY, DEFAULT_VIEW),
  compile: { status: 'idle', messages: [] },
  selection: null,
  panels: load(PANELS_KEY, DEFAULT_PANELS),
  condTabs: load<Record<string, number>>(TABS_KEY, {}),
  layout: { status: 'idle' },

  loadStory(sources, story) {
    set({
      sources,
      story,
      derived: derive(sources),
      undoStack: [],
      redoStack: [],
      conflict: undefined,
      restoreOffer: undefined,
      compare: undefined,
      save: { status: story.canWrite ? 'saved' : 'browser' },
      layout: { status: 'idle' },
      compile: { status: 'idle', messages: [] },
      selection: null,
      focus: undefined,
    });
  },
  closeStory() {
    set({
      sources: null,
      story: undefined,
      derived: null,
      undoStack: [],
      redoStack: [],
      conflict: undefined,
      restoreOffer: undefined,
      compare: undefined,
      versionsOpen: false,
      layout: { status: 'idle' },
      compile: { status: 'idle', messages: [] },
      selection: null,
      focus: undefined,
    });
  },
  dispatch(op) {
    const { sources, derived } = get();
    if (!sources || !derived) return false;
    const { patches } = computePatches(sources, derived.parse.cst, derived.analysis.story, op);
    if (patches.length === 0) return false;
    const next = applyPatches(sources, patches);
    set({
      sources: next,
      derived: derive(next),
      undoStack: push(get().undoStack, { sources, label: describeOp(op) }),
      redoStack: [],
    });
    return true;
  },
  replaceSources(next, label) {
    const { sources } = get();
    if (!sources) return;
    set({
      sources: next,
      derived: derive(next),
      undoStack: push(get().undoStack, { sources, label }),
      redoStack: [],
    });
  },
  undo() {
    const { sources, undoStack, redoStack } = get();
    const entry = undoStack.at(-1);
    if (!sources || !entry) return;
    set({
      sources: entry.sources,
      derived: derive(entry.sources),
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, { sources, label: entry.label }],
    });
  },
  redo() {
    const { sources, undoStack, redoStack } = get();
    const entry = redoStack.at(-1);
    if (!sources || !entry) return;
    set({
      sources: entry.sources,
      derived: derive(entry.sources),
      redoStack: redoStack.slice(0, -1),
      undoStack: push(undoStack, { sources, label: entry.label }),
    });
  },
  set(patch) {
    set(patch);
  },
  showToast(text) {
    set({ toast: { id: ++toastSeq, text } });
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
  select(selection, centre = false) {
    if (!selection) {
      set({ selection: null });
      return;
    }
    const place =
      selection.cstId !== undefined
        ? get().derived?.view.itemPlaces.get(selection.cstId)
        : undefined;
    if (place && place.tabs.length > 0) {
      const condTabs = { ...get().condTabs };
      for (const t of place.tabs) condTabs[t.tabKey] = t.tab;
      save(TABS_KEY, condTabs);
      set({ condTabs });
    }
    set({ selection, ...(centre ? { focus: { ...selection, n: ++focusSeq } } : {}) });
  },
  setPanels(patch) {
    const panels = { ...get().panels, ...patch };
    save(PANELS_KEY, panels);
    set({ panels });
  },
}));
