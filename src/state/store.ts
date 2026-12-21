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
  mapThroughResult,
  type EditOp,
  type FileKey,
  type ItemAnchor,
  type Sources,
} from '../edits';
import type { CompilerMessage } from '../compiler/compile';
import type { LayoutResult } from '../layout/elk';
import type { Severity } from '../syntax';
import type { AdapterKind } from '../storage/adapter';
import type { ExternalChange, SaveStatus } from '../storage/autosave';
import type { Snapshot } from '../storage/history';
import type { StoryView } from '../view/cards';
import { remapTabs, tabbedBlocks, tabsAfter } from './tabs';
import { derive, type Derived } from '../view/derive';
import { itemAtOffset } from '../view/select';

export type BackEdgeMode = 'chips' | 'arrows';

export interface ViewSettings {
  backEdges: BackEdgeMode;
  showLogic: boolean;
  minimap: boolean;
  /** Compact cards: one-line bubbles, stacked replies, reply bodies collapsed. */
  compact: boolean;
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

/**
 * Inline editing on a card: the selected message's text, or a new message
 * being typed (it's only written once it has text).
 */
export type Editing =
  | { mode: 'text'; cstId: number; caret?: 'start' | 'end' | number }
  /** `condition`: the first message of a new condition block (written with it). */
  | { mode: 'draft'; knot: string; anchor: ItemAnchor; from?: string; condition?: string };

export interface DispatchOptions {
  /** Consecutive edits with the same key make one undo step (typing in one field). */
  merge?: string;
}

export interface SidebarItem {
  kind: 'character' | 'ending';
  id: string;
}

export interface PanelState {
  problemsOpen: boolean;
  inspectorOpen: boolean;
  /** The left sidebar (absent in older saved state: open). */
  sidebarOpen?: boolean;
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
  /** Changes when the writer selects something (not when an edit re-finds the selection). */
  selectionKey: number;
  editing: Editing | null;
  /** An inspector field to focus (scene name, reply label…); `seq` makes repeats count. */
  focusRequest: { field: string; seq: number } | null;
  /** A request for the canvas to centre on something (n makes repeats distinct). */
  focus?: Selection & { n: number };
  panels: PanelState;
  /** Selected tab per condition block (`<scene>#<index>`). */
  condTabs: Record<string, number>;
  layout: LayoutState;

  loadStory(sources: Sources, story: StoryInfo): void;
  closeStory(): void;
  /** Applies an edit. Returns false when it changed nothing. */
  dispatch(op: EditOp, options?: DispatchOptions): boolean;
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
  setEditing(editing: Editing | null): void;
  requestFocus(field: string): void;
  /** The scene open in the raw Ink editor. */
  rawEditor: string | null;
  openRawEditor(scene: string | null): void;
  /** The character or ending open in the left sidebar. */
  sidebarItem: SidebarItem | null;
  /** Opens (and shows the sidebar) or closes a character / ending in the sidebar. */
  openSidebarItem(item: SidebarItem | null): void;
  /** Whether the story notes editor is open over the canvas. */
  notesOpen: boolean;
  openNotes(open: boolean): void;
  /** The Play panel (replaces the inspector while open). */
  playOpen: boolean;
  togglePlay(open?: boolean): void;
  /** The scene the Play preview is in, highlighted on the canvas. */
  playingKnot: string | null;
  setPlayingKnot(knot: string | null): void;
  /**
   * A request for the Intro panel to show (and focus) a screen, or its empty
   * state when `index` is null; `seq` makes repeats count.
   */
  introFocus: { index: number | null; seq: number } | null;
  /** Shows the sidebar and the Intro panel, focusing screen `index` if given. */
  openIntro(index?: number): void;
  /** Bumped by the Intro panel's Preview button: the Play panel plays the intro. */
  introPreview: number;
  previewIntro(): void;
}

const VIEW_KEY = 'story-graph:view';
const TABS_KEY = 'story-graph:tabs';
const PANELS_KEY = 'story-graph:panels';
const DEFAULT_PANELS: PanelState = {
  problemsOpen: true,
  inspectorOpen: true,
  filter: { error: true, warning: true, info: true },
};

const DEFAULT_VIEW: ViewSettings = {
  backEdges: 'chips',
  showLogic: true,
  minimap: false,
  compact: false,
};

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
/** Merge key of the last undo entry (reset by any other change). */
let lastMerge: string | undefined;

/** Where the selection is in the source, to find it again after a change. */
function selectionOffset(derived: Derived, sel: Selection | null): number | undefined {
  if (!sel) return undefined;
  const id = sel.cstId ?? derived.analysis.story.knots.find((k) => k.name === sel.knot)?.cstId;
  return id === undefined ? undefined : derived.nodes.get(id)?.span.start;
}

function reselect(derived: Derived, offset: number | undefined): Selection | null {
  if (offset === undefined) return null;
  return itemAtOffset(derived.analysis.story.knots, derived.nodes, offset);
}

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
  selectionKey: 0,
  editing: null,
  rawEditor: null,
  sidebarItem: null,
  notesOpen: false,
  playOpen: false,
  playingKnot: null,
  introFocus: null,
  introPreview: 0,
  focusRequest: null,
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
      editing: null,
      focus: undefined,
      rawEditor: null,
      sidebarItem: null,
      notesOpen: false,
      playOpen: false,
      playingKnot: null,
    });
    lastMerge = undefined;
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
      editing: null,
      focus: undefined,
      rawEditor: null,
      sidebarItem: null,
      notesOpen: false,
      playOpen: false,
      playingKnot: null,
    });
    lastMerge = undefined;
  },
  dispatch(op, options = {}) {
    const { sources, derived, selection, undoStack } = get();
    if (!sources || !derived) return false;
    const result = computePatches(sources, derived.parse.cst, derived.analysis.story, op);
    if (result.patches.length === 0) return false;
    const next = applyPatches(sources, result.patches);
    const nextDerived = derive(next);
    const merge =
      options.merge !== undefined && options.merge === lastMerge && undoStack.length > 0;
    lastMerge = options.merge;
    const old = selectionOffset(derived, selection);
    const offset = result.select ?? (old !== undefined ? mapThroughResult(old, result) : undefined);
    const sel = reselect(nextDerived, offset);
    const editing = get().editing;
    const remapped = remapTabs(
      get().condTabs,
      tabbedBlocks(derived.view, derived.nodes, sources.ink),
      tabbedBlocks(nextDerived.view, nextDerived.nodes, next.ink),
      result,
    );
    const condTabs = tabsAfter(remapped ?? get().condTabs, op) ?? remapped;
    if (condTabs) {
      save(TABS_KEY, condTabs);
      set({ condTabs });
    }
    set({
      sources: next,
      derived: nextDerived,
      undoStack: merge ? undoStack : push(undoStack, { sources, label: describeOp(op) }),
      redoStack: [],
      selection: sel,
      editing:
        editing?.mode === 'text' && sel?.cstId !== undefined
          ? { ...editing, cstId: sel.cstId }
          : editing?.mode === 'text'
            ? null
            : editing,
    });
    return true;
  },
  replaceSources(next, label) {
    const { sources, derived, selection } = get();
    if (!sources) return;
    const nextDerived = derive(next);
    lastMerge = undefined;
    set({
      sources: next,
      derived: nextDerived,
      undoStack: push(get().undoStack, { sources, label }),
      redoStack: [],
      selection: derived ? reselect(nextDerived, selectionOffset(derived, selection)) : null,
      editing: null,
    });
  },
  undo() {
    const { sources, undoStack, redoStack, derived, selection } = get();
    const entry = undoStack.at(-1);
    if (!sources || !entry) return;
    const nextDerived = derive(entry.sources);
    lastMerge = undefined;
    set({
      sources: entry.sources,
      derived: nextDerived,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, { sources, label: entry.label }],
      selection: derived ? reselect(nextDerived, selectionOffset(derived, selection)) : null,
      editing: null,
    });
  },
  redo() {
    const { sources, undoStack, redoStack, derived, selection } = get();
    const entry = redoStack.at(-1);
    if (!sources || !entry) return;
    const nextDerived = derive(entry.sources);
    lastMerge = undefined;
    set({
      sources: entry.sources,
      derived: nextDerived,
      redoStack: redoStack.slice(0, -1),
      undoStack: push(undoStack, { sources, label: entry.label }),
      selection: derived ? reselect(nextDerived, selectionOffset(derived, selection)) : null,
      editing: null,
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
  openRawEditor(scene) {
    set({ rawEditor: scene });
  },
  openSidebarItem(item) {
    if (item && get().panels.sidebarOpen === false) get().setPanels({ sidebarOpen: true });
    set({ sidebarItem: item });
  },
  openNotes(open) {
    set({ notesOpen: open });
  },
  togglePlay(open) {
    const next = open ?? !get().playOpen;
    set(next ? { playOpen: true } : { playOpen: false, playingKnot: null });
  },
  setPlayingKnot(knot) {
    if (get().playingKnot !== knot) set({ playingKnot: knot });
  },
  openIntro(index) {
    if (get().panels.sidebarOpen === false) get().setPanels({ sidebarOpen: true });
    set({ introFocus: { index: index ?? null, seq: (get().introFocus?.seq ?? 0) + 1 } });
  },
  previewIntro() {
    set({ playOpen: true, introPreview: get().introPreview + 1 });
  },
  requestFocus(field) {
    set({ focusRequest: { field, seq: (get().focusRequest?.seq ?? 0) + 1 } });
  },
  setEditing(editing) {
    set({ editing });
  },
  select(selection, centre = false) {
    if (!selection) {
      set({ selection: null, editing: null, selectionKey: get().selectionKey + 1 });
      return;
    }
    const editing = get().editing;
    if (editing && !(editing.mode === 'text' && editing.cstId === selection.cstId)) {
      set({ editing: null });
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
    set({
      selection,
      selectionKey: get().selectionKey + 1,
      ...(centre ? { focus: { ...selection, n: ++focusSeq } } : {}),
    });
  },
  setPanels(patch) {
    const panels = { ...get().panels, ...patch };
    save(PANELS_KEY, panels);
    set({ panels });
  },
}));
