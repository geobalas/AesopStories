# Story Graph — visual editor for chat-game Ink stories

This file is the source of truth for how this project works. Read it fully at the start of every session. Detailed references:

- `docs/PLAN.md` — the staged build plan. **Work on one stage at a time.**
- `docs/INK_FORMAT.md` — the game's Ink contract (tags, durations) and the exact Ink subset the parser understands.
- `docs/UI_SPEC.md` — screens, card anatomy, interactions, wording.
- `fixtures/` — real and synthetic stories used by the tests.

---

## 1. What this is

Story Graph is a **browser app for writing branching chat stories** for a messenger-style game. In the game, the player texts virtual characters. Characters send messages, the player taps one of 2–4 reply options, characters can be busy, go offline, die, and the story can end. The game runs stories written in **Ink** (compiled with inkjs) that follow a small tag convention (see `docs/INK_FORMAT.md`).

**The user is a writer, not a programmer.** She builds the story visually: scenes are cards on a canvas, messages are chat bubbles, replies are arrows to other scenes. She never has to read or type Ink syntax, though she can if she wants to.

**The output is a normal `.ink` file** (plus `characters.json`, `endings.json` and `intro.json`), which the developer drops straight into the game. There is no separate export step: the files the app saves *are* the deliverable.

The tool is **generic to the file format, not to any one story.** Nothing in the code may refer to specific characters, knots, variables or endings from the fixtures.

---

## 2. Golden rules (non-negotiable)

1. **Lossless round-trip.** Opening a story and saving it without changes must produce byte-identical files. Editing one thing must change only the text for that thing. Comments, blank lines, indentation, line endings (LF/CRLF), a BOM, and Ink the editor doesn't understand are all preserved exactly.
2. **The source text is the single source of truth.** The app holds the four files as strings (`intro.json` may be absent: `null`). Every edit is computed as a list of **text patches** against the current source, applied, then the source is re-parsed. There is no separate "model" that gets serialised back to Ink. Never regenerate a whole file from a tree.
3. **Unknown Ink is preserved, never dropped.** Anything the parser doesn't understand becomes a `Raw` node. Raw nodes are displayed as grey code blocks and are only changed if the writer edits them in the raw Ink editor.
4. **Saving never blocks.** A story with errors (missing targets, unknown contacts, compile errors) still saves. Problems are shown in the Problems panel, never in a modal that stops work.
5. **Never lose work.** Auto-save to the folder, plus a version history in the browser (IndexedDB) that survives tab closes, crashes and failed writes.
6. **Deterministic layout.** The same file always gives the same layout. Saved positions always win over automatic layout.
7. **The parser is total.** It never throws, on any input. Malformed input produces Raw nodes and diagnostics.
8. **The game contract lives in one place:** `src/format/contract.ts`. Tag names, arities, duration syntax and root conventions are defined there as data, and everything else reads from it.
9. **Small stages, tests first, then stop.** Finish the current stage in `docs/PLAN.md`, make all its tests pass, write the manual checklist results in your summary, and **stop for approval**. Don't start the next stage on your own.

---

## 3. Tech stack

| Concern | Choice | Notes |
|---|---|---|
| Build | Vite + React 18 + TypeScript (strict) | `noUncheckedIndexedAccess: true` |
| Canvas | `@xyflow/react` (React Flow v12) | Custom node type per card; custom edges |
| Layout | `elkjs` (layered, left→right) | Run in a Web Worker (`elkjs/lib/elk-worker`) |
| Ink compile/run | `inkjs` (includes the compiler) | Check the import path for the installed version (`inkjs/full` or `inkjs/compiler/Compiler`). Run in a Web Worker |
| State | `zustand` | One store, see §6.7 |
| Validation schemas | `zod` | JSON files and tag payloads |
| Raw Ink editor | CodeMirror 6 (`@codemirror/*`) | Simple Ink highlighting via a stream parser is enough |
| Persistence | File System Access API + IndexedDB (`idb-keyval` or `idb`) | Behind a `StorageAdapter` interface |
| Unit tests | Vitest | Pure modules have ≥90% line coverage |
| E2E tests | Playwright (Chromium) | Uses the in-memory storage adapter (`?storage=memory`) |
| Lint/format | ESLint + Prettier | Prettier never runs on `fixtures/` |

Don't add other runtime dependencies without saying why in your stage summary.

## 4. Commands

```
npm run dev          # Vite dev server
npm run build        # type-check + production build
npm run test         # vitest run
npm run test:watch
npm run e2e          # playwright test
npm run lint
npm run check        # lint + typecheck + test (must pass before a stage is "done")
```

## 5. Repository layout

```
src/
  format/            # the game contract — pure, no React
    contract.ts      # TAG_SPECS, duration grammar, root conventions
    duration.ts
    files.ts         # zod schemas for characters.json, endings.json, intro.json (mirrors the game's)
  syntax/            # lossless parsing — pure, no React
    lexer.ts         # physical lines → LineToken
    parser.ts        # LineTokens → CST
    inline.ts        # content-line inline parser (text, {…}, tags, divert, glue)
    cst.ts           # node types
    print.ts         # CST → text (must equal input)
    spans.ts         # helpers: node → [start,end) offsets
  semantics/         # meaning derived from the CST — pure
    model.ts         # Story, Knot, Message, Choice, Condition, …
    symbols.ts       # VARs, knots, stitches, labels, references
    graph.ts         # edges, roots, lanes, back-edges, reachability
  edits/             # edit operations → TextPatch[] — pure
    patch.ts         # TextPatch, applyPatches, conflict checks
    ops/*.ts         # one file per operation family
    format.ts        # indentation detection, line generation
  layout/
    positions.ts     # read/write the layout comment block
    sizes.ts         # deterministic card size estimates
    elk.ts           # ELK graph building + worker call
  validation/
    rules/*.ts       # one file per rule family
    index.ts
  compiler/
    worker.ts        # inkjs compile + run in a worker
    client.ts
  storage/
    adapter.ts       # StorageAdapter interface
    fsAccess.ts      # File System Access API implementation
    fallback.ts      # file input / download implementation
    memory.ts        # tests + e2e
    history.ts       # IndexedDB version snapshots
    autosave.ts
  state/store.ts
  ui/                # React components only
    app/ canvas/ cards/ inspector/ panels/ play/ start/
  main.tsx
tests/               # vitest specs mirror src/ paths
e2e/                 # playwright specs
fixtures/            # see fixtures/README.md
docs/
```

Everything outside `ui/`, `state/`, `storage/fsAccess.ts` and the workers must be pure, synchronous where possible, and unit-testable in Node.

---

## 6. Architecture

### 6.1 Data flow

```
 files on disk ──StorageAdapter──▶ Sources {ink, characters, endings, intro}   (strings; intro may be null)
                                        │
                              parse (syntax/)          ◀───────────────┐
                                        ▼                              │
                                   CST (lossless)                      │
                                        │                              │
                            analyse (semantics/)                       │
                                        ▼                              │
                    Story model + Graph + Symbols                      │
                     │            │             │                      │
          view model (cards)  layout (ELK +   validation ──▶ Problems  │
                     │        saved positions)                         │
                     ▼            ▼                                    │
                  React Flow canvas  ── writer action ──▶ EditOp       │
                                                           │           │
                                     edits/: EditOp → TextPatch[] ─────┘
                                                           │  (apply → new Sources → re-parse)
                                                           ▼
                                              autosave ──▶ StorageAdapter + history
```

Re-parsing the whole file after every edit is intended. A 3,000-line story must parse, analyse and validate in under 50 ms. (Layout is cached; see §6.5.)

### 6.2 Syntax layer (CST)

- The lexer splits the source into **physical lines** and keeps each line's exact text, including its line terminator. Concatenating all line texts must give back the source.
- The parser groups lines into a tree. **Every node owns a contiguous range of source offsets**, and the children's ranges tile the parent's range exactly (no gaps, no overlaps). Trivia (blank lines, comment lines) are nodes too. `print(cst)` is just the concatenation of leaf texts.
- Line kinds, inline grammar, and how each maps to nodes are specified in `docs/INK_FORMAT.md`.
- A `Raw` node holds lines that couldn't be classified. The parser also records a `Diagnostic` for each Raw node (info level unless it's clearly malformed).
- Block comments `/* … */` and `TODO:` lines are trivia.

```ts
type Span = { start: number; end: number };            // offsets into source
interface NodeBase { kind: string; span: Span; children: CstNode[] }
// Key node kinds (full list in INK_FORMAT.md):
// Document, Trivia, VarDecl, ConstDecl, Include, Knot, Stitch, ContentLine,
// TagLine, Choice, Gather, LogicLine, DivertLine, CondBlock, CondBranch,
// LayoutBlock, Raw
```

Inline structures inside a content line (text runs, tags, a trailing divert, glue, `{…}` sequences, conditionals, interpolations) have their own spans, so an edit can replace just a tag or just the text.

### 6.3 Semantics layer

This layer turns the CST into a model that is convenient for the UI, validation and edits. Every model object keeps a reference (`cstId`) to the node it came from, so edits can find spans.

```ts
interface Story {
  vars: VarDef[]; knots: Knot[];            // knots in source order
  topDivert?: string;                       // `-> start` before the first knot
  layout: LayoutData;                       // parsed layout block (or empty)
}
interface Knot { name: string; cstId: NodeId; body: Item[]; stitches: Stitch[] }
type Item =
  | { t: 'message';  cstId; text: InlineText; from?: string; tags: Tag[] }
  | { t: 'tagline';  cstId; tags: Tag[] }                      // tag-only line
  | { t: 'choice';   cstId; sticky: boolean; label: string; condition?: Expr;
                     labelName?: string; body: Item[]; divert?: DivertRef; tags: Tag[] }
  | { t: 'gather';   cstId; labelName?: string }
  | { t: 'set';      cstId; varName: string; expr: string }   // ~ x = …
  | { t: 'logic';    cstId; code: string }                    // other ~ lines
  | { t: 'divert';   cstId; target: DivertTarget }            // -> x / -> END / -> DONE
  | { t: 'cond';     cstId; kind: 'if' | 'switch' | 'visit'; branches: Branch[] }
  | { t: 'raw';      cstId; text: string };
interface Tag { cstId; name: string; args: string[]; raw: string; spec?: TagSpec }
```

- **Weave:** choices and gathers are nested by depth (`*`, `**`, `-`, `--`). A choice's `body` holds everything up to the next choice or gather at the same or a shallower depth.
- **Visit conditionals:** a `cond` whose first branch tests `<currentKnot> == 1` (or `<currentKnot> > 1`) with an `else` gets `kind: 'visit'` (UI shows "1st visit / later" tabs).
- **Inline text** parses `{&a|b|c}` (cycle), `{~a|b}` (shuffle), `{!a|b}` (once), `{a|b}` (sequence), `{cond: a|b}` (inline conditional), `{var}` (interpolation) and `<>` (glue) into segments. Anything else stays a raw segment.

### 6.4 Graph

- **Nodes = knots.** Stitches show as labelled sections inside their knot's card (v1 doesn't give them their own card).
- **Edges** come from:
  - a choice's divert, inline or at the end of its body, giving a solid edge from that choice bubble;
  - an unconditional divert line, giving a solid edge from the card's footer or from the item;
  - a divert inside a conditional branch, giving a **dashed** edge labelled with the condition.

  Each edge records `{from: knot, fromItem: cstId, to: knot | 'END' | 'DONE', conditional: boolean, label?}`.
- **Roots** (one per character; see §7.2) plus `topDivert` are the entry points.
- **Back-edges** are found by a DFS from the roots in source order, with outgoing edges also visited in source order. Back-edges are left out of the ELK layout, and by default they're rendered as a `↩ target` chip on the item instead of an arrow (there's a toggle in View settings to draw faint arrows instead).
- **Reachability** follows every edge and ignores conditions.

### 6.5 Layout

- One ELK `layered` graph per **lane** (character), direction `RIGHT`. Lanes are stacked vertically in contact order (the order of `characters.json`), with a lane header showing the character's name and color.
- Nodes are fed to ELK in source order, and edges in source order. Set `elk.layered.considerModelOrder.strategy = NODES_AND_EDGES`, `elk.randomSeed = 1`, and generous spacing.
- Card sizes come from `layout/sizes.ts`: fixed card width (280 px), with the height estimated from content (line count × wrapped-line estimate using a fixed chars-per-line). Never measure the DOM for layout.
- **Saved positions override.** Only knots without a saved position get ELK positions. When ELK runs, nodes with saved positions are given to it as fixed (or excluded), so new knots go into free space.
- Layout is cached by a hash of (knot names, edges, sizes, saved positions). Text edits that don't change an estimated size don't re-run ELK.
- "Tidy up" (toolbar button) re-runs ELK for everything and replaces all saved positions. This can be undone.

### 6.6 Edits

- Every writer action is an `EditOp` (a discriminated union). `edits/` has a pure function: `computePatches(sources, cst, story, op) → { patches: TextPatch[]; select?: Selection }`.
- `TextPatch = { file: 'ink' | 'characters' | 'endings' | 'intro'; start; end; text }`. A patch to an intro that is `null` creates the file. Patches for one op must not overlap. `applyPatches` applies them from the end of the file backwards.
- Generated Ink follows the file's own style: detect the indent unit (default 4 spaces), the line ending, and whether tags are separated with ` # ` (default). New lines are inserted with the indentation of their siblings. Rules are in `docs/INK_FORMAT.md` §6.
- JSON files are edited by patch too: replace only the changed object or property text, keep the file's existing indentation, and append new entries in the file's style. If a JSON file is unparseable, show a problem and refuse JSON edits (Ink editing still works).
- **Undo/redo** keeps the full `Sources` (all four files) per step (cap 300 steps). Typing inside one text field merges into one step. Undo history is in memory only; persistent history is the version snapshots.
- Operation list (each with unit tests: input Ink, op, exact expected output Ink):
  - Messages: set text, set sender, add after/before, delete, move up/down within a container, split (Enter mid-text), merge with next.
  - Tags: add, change args, remove. This covers delay, typing, logout, unlock, busy (with or without duration), free, kill, ending, intro, intro_end, checkpoint, anchor, and unknown tags edited as raw text.
  - Choices: add, delete, set label, toggle once/sticky, set/clear condition, set target (inline divert), clear target, add an inline reply (body message), move up/down.
  - Knots: create (empty, or from a choice with the target set), rename (updates every divert and every visit-count reference in expressions; never touches text inside strings or message text), delete (refused while there are incoming edges unless `force`, which also clears those diverts), duplicate.
  - Flow: add a divert line, add a conditional divert, add `-> END` with an ending tag.
  - Conditions: wrap items in `{cond: … }`, add/remove a branch, edit a branch condition, convert to visit variants ("1st visit / later"), unwrap.
  - Variables: add a VAR, rename a VAR (updates all references in expressions), change its default, delete it (refused while referenced), add a `~ x = value` item.
  - Cycles: edit the variants of a `{&…}` / `{~…}` / `{!…}` / sequence segment.
  - Raw: replace a knot's whole text from the raw editor.
  - Characters: add, edit name/color/startsUnlocked, reorder, delete (refused while referenced), change id (updates every tag that references it).
  - Endings: add, edit title/body, rename id (updates `# ending:` tags), delete (refused while referenced).
  - Intro (`intro.json`, screens by position): add (at the end or at a position; id = smallest free `s<n>`; creates a missing file), set text, move (ids never change), delete (the last one leaves `"screens": []`), give a screen a new id, remove fields the game ignores.
  - Layout: move card(s), tidy up, set/clear a lane root.

### 6.7 State store (zustand)

```ts
{
  sources: { ink: string; characters: string; endings: string; intro: string | null };
  derived: { cst; story; graph; problems; view };   // recomputed on sources change
  undo: Sources[]; redo: Sources[];
  selection: Selection | null;
  storage: { adapterKind; folderName?; status: SaveStatus; lastSavedAt?; dirty: boolean };
  compile: { status: 'idle' | 'running' | 'ok' | 'error'; errors: CompileError[] };
  viewSettings: { backEdges: 'chips' | 'arrows'; showLogic: boolean; zoom… };
}
```

The only way to change `sources` is `dispatch(op)` (or `replaceSources` when loading or restoring a version). Derived data is recomputed synchronously; compile and layout run in workers and update asynchronously.

---

## 7. Behaviour details

### 7.1 Files, saving and versions

A **story** is a folder containing `story.ink`, `characters.json`, `endings.json` and `intro.json`. Other files in the folder are never touched. (The file names come from `contract.ts`. If the folder has exactly one `.ink` file under a different name, use that.)

- **Open folder** (Chromium): `showDirectoryPicker({ mode: 'readwrite' })`. The directory handle is stored in IndexedDB under "recent stories". On the next launch the start screen offers "Continue *folder name*", which calls `requestPermission` (one click) and reopens it.
- **New story:** pick an empty folder, and the app writes starter files (a minimal `story.ink` with one character's start knot, a `characters.json` with one placeholder character, an empty `{}` endings file, and an `intro.json` with one starter screen, "Write the first intro line here.", which INTRO005 flags until it's changed).
- **Missing JSON files:** a missing `characters.json` or `endings.json` is created on first save, but only the missing ones. **`intro.json` is required by the game**, but a missing one is reported (INTRO003) rather than auto-created: it stays `null` until the writer adds a screen (or uses the quick fix). The tool never deletes `intro.json`; an editor state of `null` (e.g. after undoing its creation) writes nothing.
- **Auto-save:** 1.5 s after the last edit, and also on `visibilitychange` (hidden) and `pagehide`. It writes only the files whose content changed, using `createWritable()` (which commits atomically on `close()`). **Cmd/Ctrl+S** saves immediately.
- **External change detection:** keep each file's `lastModified` and the content hash from the last read/write. Before writing, re-read the file metadata. If it changed on disk and the app also has unsaved edits, pause auto-save and show a non-blocking banner: *"story.ink was changed outside the editor."* with the actions **Load theirs** (current work goes to versions first), **Keep mine** (overwrite), and **Compare** (side-by-side text diff). If it changed on disk with no local edits, reload silently and show a toast. Check again on window focus.
- **Version history (IndexedDB):** every successful auto-save also records a snapshot `{ storyKey, timestamp, sources, reason: 'autosave' | 'manual' | 'before-restore' | 'before-reload' }`. If a snapshot's sources are identical to the previous one, don't store it. Retention: everything from the last hour; then one per 10 minutes for 24 h; then one per day for 30 days; plus all manual and "before-…" snapshots. The **Versions** panel lists them with timestamp and a summary ("+3 messages, 1 scene renamed"); restoring one creates a `before-restore` snapshot first. The writer can also name a version ("Save version…").
- **Persistent storage:** after a story is first opened, call `navigator.storage.persist()` once, so the browser is less likely to clear the version history when the disk is nearly full. If it's refused, carry on as normal; the files on disk are unaffected either way. Record the result in the Versions panel footer ("Browser history protected" / "Browser may clear old versions if space runs low").
- **Write failure** (permission revoked, disk error): status turns to "Not saved — retrying", retry with backoff, and the work stays safe in versions. Never discard in-memory state.
- **Fallback (Safari/Firefox or no FS Access API):** "Open files" uses a multi-file input or drag-and-drop. Auto-save goes to IndexedDB versions only, and the status reads *"Saved in this browser."* **Download** writes the files (`intro.json` only when there is one) (as separate downloads, or one `.zip` if `fflate` is approved as a dependency). A banner explains once that Chrome or Edge saves straight into the folder.
- **Session restore:** if the app opens and the newest snapshot for the last story is newer than the files on disk (for example, after a crash before a write), offer *"Restore unsaved work from 14:32?"*.
- Save-status states shown in the top bar: `Saved` · `Saving…` · `Unsaved changes` · `Not saved — retrying` · `Saved in this browser` · `Paused — file changed on disk`.

### 7.2 Characters, lanes and roots

- Each character (`characters.json` entry) has a **lane** and a **root knot**: the start of that character's conversation tree.
- Root rule (configurable in `contract.ts` → `resolveRoots`), checked in this order:
  1. an explicit `// @root <contactId> <knot>` line in the layout block;
  2. a knot named `<contactId>_start`;
  3. for the first `startsUnlocked` character, the target of the top-level divert (`-> start`).
- **A knot's lane** is the contact who sends the most messages in it (ties go to the first sender in source order). Knots with no messages inherit the lane of their first incoming edge in source order. Otherwise they're "Unassigned", shown in a final lane.
- Edges that cross lanes are drawn dashed. A `# unlock:<id>` item draws a dashed edge to that character's root.
- Group chats (several senders in one knot) render fine (each bubble has its sender's color). v1 doesn't add more than that.
- **Open question for the game engine:** how the engine actually starts a second character's conversation. The tool only records and displays roots. If the engine needs a different convention, change `resolveRoots` and the starter template only.

### 7.3 Layout block

Positions and editor metadata live in a comment block at the very end of `story.ink`. Ink ignores comments, so the game never sees it.

```
// ═══ story-graph · editor layout · safe to delete ═══
// @layout v1
// @root anna start
// @pos start 0 40
// @pos hub 340 120
// @pos a_barricade 680 20
```

- One line per entry, sorted: `@layout`, then `@root` lines in contact order, then `@pos` lines in knot source order. Coordinates are integers. This keeps diffs small.
- It's parsed as a `LayoutBlock` CST node. It's recognised only if it starts with the exact header line and is the last non-blank content in the file. Anything else that looks like it is just a comment.
- Moving a card rewrites only its `@pos` line. Renaming or deleting a knot updates or removes its line. Unknown `@` lines inside the block are preserved.
- If the block is absent, it's appended on the first position change (preceded by one blank line). Opening and saving without moving anything adds nothing (golden rule 1).
- If entries are orphaned (they name knots that don't exist), they're kept and listed as an info problem with a "Remove" quick fix.

### 7.4 Writer-facing language

The UI uses plain words. The Ink term is shown in a tooltip and in the raw editor:

| UI word | Ink |
|---|---|
| Scene | knot |
| Section | stitch |
| Message | content line with `# from:` |
| Reply | choice |
| "Disappears after use" / "Always available" | `*` / `+` |
| Rejoin point | gather |
| Condition | `{…}` |
| Variable / "Story fact" | VAR |
| Wait | delay / timed busy |

### 7.5 Validation

Rules run on every change (pure, fast). The inkjs compile runs in a worker, debounced 500 ms. Each problem has `{ id, severity: 'error'|'warning'|'info', message, location: {knot?, cstId?, line}, quickFixes?: EditOp[] }`. Clicking a problem selects and centres the item.

| ID | Sev. | Rule |
|---|---|---|
| INK001 | error | inkjs compile error (mapped to line → item) |
| INK002 | warning | inkjs compile warning |
| SYN001 | info | Unrecognised Ink kept as raw text |
| TAG001 | error | Message line without `# from:` |
| TAG002 | error | Unknown contact id in `from`/`unlock`/`busy`/`free`/`kill` (quick fix: create character) |
| TAG003 | warning | Unknown tag name |
| TAG004 | error | Malformed duration |
| TAG005 | error | Wrong tag arity, or a colon inside a busy reason |
| TAG006 | error | `# ending:` id missing from `endings.json` (quick fix: create ending) |
| TAG007 | warning | Duplicate tag kind on one line (e.g. two `from`) |
| TAG008 | warning | Status tag on a line of its own before a message (the game applies it after that message; quick fix: put it on the message above) |
| FLOW001 | error | Divert to a knot that doesn't exist (quick fix: create scene) |
| FLOW002 | warning | Scene unreachable from any root |
| FLOW003 | warning | Scene can run out of content (no choice, divert or END on some path) |
| FLOW004 | warning | `# ending:` not followed by `-> END` |
| FLOW005 | info | Every reply in a scene is conditional (could leave the player stuck) |
| CHO001 | warning | Reply label not in brackets (Ink would echo it as a message) |
| STATE001 | info | Variable read but never changed |
| STATE002 | info | Variable changed but never read |
| CON001 | warning | Message from a contact after their `# kill` on the same path within a scene |
| CON002 | warning | Untimed `# busy` for a contact with no `# free` anywhere |
| CON003 | warning | Messages from a contact who never starts unlocked and is never unlocked |
| LAY001 | info | Layout entry for a scene that doesn't exist |
| JSON001 | error | `characters.json` / `endings.json` / `intro.json` unparseable or fails the (structural) schema; edits to that file are refused |
| INTRO001 | error | Intro screen id duplicated or empty (quick fix: give it a new id) |
| INTRO002 | error | Intro screen with empty or whitespace-only text (quick fix: delete the screen) |
| INTRO003 | error | No intro: `intro.json` missing, or `screens` empty. "The game needs at least one intro screen." (quick fix: add intro screen, creating the file if missing) |
| INTRO004 | warning | Unknown fields in `intro.json`: "The game ignores these fields: …" (quick fix: remove them) |
| INTRO005 | warning | Starter intro text still in place |

Clicking an intro problem opens the Intro panel and focuses that screen.

### 7.6 Intro

- **What it is:** the game shows a fullscreen intro before the messenger UI: one line per screen, the player taps to go on (no back, no auto-advance), and after the last tap it fades out (~600 ms, `INTRO_FADE_MS` in `contract.ts`) into the chat. It lives in `intro.json` (`{ "screens": [{ "id", "text" }] }`), not in Ink.
- **Independent of the story:** the game starts the Ink story at the same moment, under the intro overlay. The intro can't hold back or trigger anything in the story, and the editor doesn't link them.
- **Schema:** `src/format/files.ts` has `GameIntroSchema`, which mirrors the game's `introSchema` (game repo: `src/engine/schemas/intro.ts`; keep them in sync), and a looser structural `IntroSchema` the editor edits against. Rule violations are INTRO001–005, not structural errors, so the writer can fix them in the editor. Unknown fields are kept by every op (the game strips them; INTRO004 warns).
- **Editing:** the Intro panel in the left sidebar (docs/UI_SPEC.md §7): numbered cards (ids are never shown), inline editing (one undo step per focus; Enter commits, since the game shows a screen as one paragraph), drag or Alt+↑/↓ to reorder, "+" to add, Delete to remove.
- **Preview:** the Play panel's "Start from: the beginning" (the default) shows the intro screens over the chat, then fades into it; "Skip intro" is remembered. Starting from a character's root or a scene never shows the intro (docs/UI_SPEC.md §9).

---

## 8. Testing strategy

- **Round-trip suite** (stage 1, then forever): for every file under `fixtures/`, `print(parse(src)) === src`. Also run on variants made in the test: CRLF line endings, a BOM, no trailing newline, tabs for indentation.
- **Totality fuzz:** for each fixture, 500 random mutations (delete, duplicate or swap lines, delete random characters, insert `{`, `}`, `*`, `-`, `#`). The parser must not throw and must still round-trip.
- **CST golden tests:** compact, human-readable outlines of the CST (`kind @line: summary`) for fixtures, checked in as `.outline.txt` files. Review the diffs when the parser changes.
- **Semantics tests:** knot list, edges, roots, lanes and back-edges for each fixture, asserted explicitly.
- **Edit tests:** for every `EditOp`, assert the exact expected Ink text. Also run a generic property check: after any op, (a) all text outside the patched ranges is unchanged, (b) the result re-parses, (c) where the fixture compiled before, it still compiles (with the inkjs compiler in Node).
- **Layout tests:** same input gives identical positions (run twice); saved positions are kept exactly; adding a knot doesn't move positioned knots.
- **Storage tests** against `MemoryAdapter`: auto-save debounce, only changed files written, external change detection, version retention pruning, restore.
- **E2E (Playwright, memory adapter):** open fixture → edit a message → undo → redo → output matches expected; drag from a reply to empty canvas → new scene created and wired; versions restore.
- The FS Access implementation gets a manual checklist (it can't be automated reliably).

**Definition of done for a stage:** `npm run check` and `npm run e2e` pass, the stage's acceptance tests from `docs/PLAN.md` exist and pass, round-trip tests still pass, and the summary includes the manual checklist with results and any deviations or new dependencies.

---

## 9. Working agreement for Claude Code

- Start each session by reading this file and the current stage in `docs/PLAN.md`.
- Write tests first for pure modules. Keep functions small and pure; keep React components thin (no parsing or patch logic in components).
- When something in the spec is ambiguous, choose the option that best keeps golden rules 1–5, write the decision into `docs/DECISIONS.md` (create it if needed) with one line of reasoning, and mention it in your summary. If it changes what the writer sees or the files produced, ask instead.
- Never edit files under `fixtures/` to make a test pass. Add new fixtures instead.
- Never hard-code anything from the fixture stories (names like `anna`, `hub`, `weapon`) outside tests.
- Commit at the end of each stage with message `stage N: <title>`.
- At the end of a stage, reply with: what was built, test results, the manual checklist (with ✅/❌ and notes), decisions made, and anything you suggest changing in the plan. Then stop.

---

## 10. Decisions taken and open questions

Defaults assumed. The developer can change these:

- **Writer's browser:** Chrome or Edge on desktop gets full folder saving. Other browsers use the fallback (§7.1). A Tauri desktop shell is out of scope unless requested.
- **Writer and Ink:** she doesn't need to know Ink. Forms cover the common constructs, and the raw editor is the escape hatch.
- **Ownership:** the writer owns `story.ink` while she edits it. External edits are handled by change detection (§7.1), not merged automatically.
- **Hosting:** a plain static website (GitHub Pages / Netlify), used in a normal browser tab. It is not a PWA: no service worker, no install, and no offline loading. Every reload gets the latest deployed version. No server and no accounts; stories never leave the writer's machine.

- **`# intro` / `# intro_end`** are reserved by the game for a future branching Ink intro and currently ignored by the engine. The editor treats them as ordinary tags; the intro is `intro.json` (§7.6).

Open (don't guess. Ask when the stage needs it):

- How the game engine starts additional characters' conversations (affects `resolveRoots` and the new-character template only).
- Whether this project lives inside the game repo (then import the game's tag schemas instead of duplicating them in `src/format/contract.ts`) or stays separate.
