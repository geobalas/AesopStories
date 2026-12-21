# Build plan

There are 14 stages. Each stage ends with all tests passing, a manual checklist, and a stop for approval. Each stage has a **prompt** you can paste into Claude Code. Every prompt assumes Claude Code has already read `CLAUDE.md`.

The writer can start using the tool after **stage 6** (open, view, save, edit text and waits). Stages 7–10 make it a full authoring tool. Stages 11–12 add preview and polish, and stage 13 adds the game's intro. The tool is a plain website used in a browser tab, not an installable app (PWA).

| # | Stage | Writer can… |
|---|---|---|
| 0 | Scaffold | — |
| 1 | Lossless parser | — |
| 2 | Story model and graph | — |
| 3 | Read-only canvas | see a story as cards |
| 4 | Files, saving, versions | open a folder, move cards, never lose work |
| 5 | Problems and compiler | see mistakes |
| 6 | Editing I: messages and waits | edit text, senders, waits and status |
| 7 | Editing II: replies and scenes | branch, wire, create and rename scenes |
| 8 | Editing III: conditions and facts | conditions, visit variants, cycles, variables, raw Ink |
| 9 | Characters, endings, lanes | manage cast and endings, multi-character stories |
| 10 | Story notes | keep free-form story notes next to the dialogues |
| 11 | Play preview | play-test from any scene |
| 12 | Deploy and polish | use shortcuts and find, follow a guide |
| 13 | Intro ✅ | write, reorder and preview the intro screens (`intro.json`) |

---

## Stage 0 — Scaffold

**Prompt**

> Read CLAUDE.md and docs/PLAN.md stage 0. Scaffold the project: Vite + React 18 + TypeScript strict (with `noUncheckedIndexedAccess`), Vitest, Playwright (Chromium only), ESLint + Prettier (exclude `fixtures/`), and the npm scripts from CLAUDE.md §4. Create the folder structure from CLAUDE.md §5 with placeholder `index.ts` files. Install `inkjs` and write `scripts/compile-fixtures.ts`, which compiles every `fixtures/**/story.ink` in Node with the inkjs compiler and prints errors and warnings. Find and document the correct compiler import path for the installed inkjs version in `docs/DECISIONS.md`. Add a minimal app shell that renders "Story Graph". Set up GitHub Actions CI that runs `npm run check` and `npm run e2e`. Stop after stage 0 and report.

**Acceptance tests**
- `npm run check` passes with a trivial test.
- `npx tsx scripts/compile-fixtures.ts` compiles `fixtures/anna` and `fixtures/two-characters` with zero errors. `fixtures/syntax-torture.ink` is skipped (it's a parser fixture, not guaranteed to compile).
- A Playwright smoke test loads the app and sees "Story Graph".

**Manual checklist**
- [ ] `npm run dev` opens the shell.
- [ ] The CI workflow file exists and is correct.
- [ ] `docs/DECISIONS.md` records the inkjs compiler import.

---

## Stage 1 — Lossless parser

**Prompt**

> Implement stage 1: `src/syntax/` (lexer, parser, inline parser, CST types, printer, span helpers), exactly as specified in docs/INK_FORMAT.md §3–5 and CLAUDE.md §6.2. No UI. The parser must be total and lossless. Every CST node has a span; children tile their parent; `print(parse(src)) === src` for any input. Implement the weave nesting rule, conditional blocks with the implicit first branch, choice-line and content-line anatomy, inline nodes (text, glue, interpolation, the four sequence types, inline conditionals, raw), tags with `\#` escapes and trailing `//` comments, the layout block, and Raw nodes with diagnostics for everything not modelled. Add a `cstOutline(cst)` function that produces a compact human-readable outline, and write golden outline files for every fixture. Write the round-trip suite, CRLF/BOM/no-final-newline/tab variants, the totality fuzz (500 mutations per fixture, with a fixed seed), and one test for every edge case in INK_FORMAT §7. Add a benchmark test: a generated 3,000-line story parses in under 50 ms (skip on CI if flaky, but report numbers). Stop after stage 1 and report.

**Acceptance tests**
- Round-trip: all fixtures plus all variants, byte-identical.
- Fuzz: 0 throws, 100% round-trip.
- Golden outlines are checked in for `anna`, `two-characters` and `syntax-torture`.
- Each INK_FORMAT §7 edge case has a named test.
- Spans: a test walks every CST and asserts the tiling invariant.

**Manual checklist**
- [ ] Read `fixtures/anna/story.outline.txt`. It mirrors the story's structure: knots, choices nested under gathers, conditional branches, visit blocks.
- [ ] In `syntax-torture.outline.txt`, the function block, LIST, tunnel and thread are Raw, and the comments are Trivia.
- [ ] Benchmark numbers are reported.

---

## Stage 2 — Story model and graph

**Prompt**

> Implement stage 2: `src/format/` (contract.ts with TAG_SPECS, the duration parser, `resolveRoots`; zod schemas for characters.json and endings.json) and `src/semantics/` (model, symbols, graph), as in CLAUDE.md §6.3–6.4 and §7.2 and docs/INK_FORMAT.md §2. Build the Story model from the CST: knots, items, the weave structure, visit-conditional detection, tags parsed against TAG_SPECS (unknown tags kept), conditions kept as text with referenced identifiers extracted, and set-variable items. Build the graph: edges (solid, conditional, from-choice, from-divert, unlock), roots via resolveRoots, lanes (dominant sender, then inherited, then unassigned), back-edges via ordered DFS, and reachability. Add `src/edits/patch.ts` (TextPatch, applyPatches with overlap detection) with tests; no ops yet. Write explicit tests for anna and two-characters: knot list, every edge, roots, lanes, back-edges (for anna: every `-> hub` return is a back-edge), unreachable set (empty). Stop after stage 2 and report.

**Acceptance tests**
- The anna graph has the expected edge count and exact edge list (hand-written in the test, not snapshotted).
- `hub`'s five replies map to the right targets with the right conditions.
- The `f_search`, `e_moving`, `d_products` and `d_storage` conditional diverts to `j_event` are dashed edges labelled `post_barricade`.
- `a_barricade`, `a_storage`, `c_body` and `b_escape` have visit-kind conditionals.
- two-characters has two lanes, and its roots resolve via `@root` and via `<id>_start`.
- Tag parsing covers every TAG_SPECS entry, including busy with and without duration, and `checkpoint` with a colon in its label.
- The duration parser accepts and rejects the right forms.

**Manual checklist**
- [ ] Review the edge list for anna against the story by eye.
- [ ] Confirm nothing in `src/` mentions fixture names.

---

## Stage 3 — Read-only canvas

**Prompt**

> Implement stage 3: the read-only canvas. Build the view model (cards and items from the Story model), `src/layout/sizes.ts` and `src/layout/elk.ts` (ELK in a worker, per-lane layered graphs, model order, seed, back-edges excluded), and React Flow custom nodes and edges following docs/UI_SPEC.md §3–5 (card anatomy, bubbles in sender colors, reply bubbles with handles, weave forks, condition tabs, visit tabs, wait rows, fact chips, divert rows, back-edge chips, end rows, raw blocks; edge styles). For now, load stories with a temporary "Open files…" button (file input with multi-select) and with `?fixture=anna` in dev. Add the view settings toggle for back-edges (chips/arrows). Clicking a back-edge chip centres the target. Read-only: no dragging persistence yet (dragging works but resets on reload). Layout tests: determinism and model order. Playwright: `?fixture=anna` renders the expected number of cards, and the hub card shows 5 reply bubbles. Stop after stage 3 and report, with a screenshot of anna and two-characters.

**Acceptance tests**
- Layout is identical across two runs (exact coordinates).
- Card size estimates are deterministic and independent of the DOM.
- E2E: the card count matches the knot count, and condition tabs switch content.

**Manual checklist**
- [ ] Anna reads left to right: start → hub → the A/B/C/D branches → endings.
- [ ] Hub returns show as `↩ hub` chips; the toggle shows faint arrows instead.
- [ ] The `start` card shows its four reply forks rejoining.
- [ ] Waits ("⏸ 4m · checking-storage") appear in the right places.
- [ ] two-characters shows two lanes with headers and a dashed unlock edge.
- [ ] 60 fps panning with 100+ cards (use the generated benchmark story).

---

## Stage 4 — Files, saving, versions

**Prompt**

> Implement stage 4 following CLAUDE.md §7.1 and §7.3 and docs/UI_SPEC.md §1 and §10. Build the StorageAdapter interface with three implementations: fsAccess (File System Access API, directory handle persisted in IndexedDB, permission re-request), fallback (file input / drag-drop / downloads) and memory (selected with `?storage=memory`, used by e2e). Then add: the start screen (continue, open, new story with starter files, recent stories); autosave (1.5 s debounce, visibilitychange/pagehide, only changed files, Cmd/Ctrl+S); save status in the top bar; external change detection with the non-blocking banner (Load theirs / Keep mine / Compare); version history in IndexedDB with the retention policy, Versions drawer, restore, named versions; session restore prompt; write-failure retry; the one-time `navigator.storage.persist()` request and its status line in the Versions drawer (CLAUDE.md §7.1). Implement the layout block read/write: dragging a card updates only its `@pos` line (via a `moveCards` EditOp producing patches), "Tidy up" rewrites all positions, and opening and saving without moving anything leaves the file byte-identical. Add the undo/redo stack (Sources snapshots) and wire it to moves. Unit-test all storage logic against the memory adapter, including the retention pruning with a fake clock. Stop after stage 4 and report.

**Acceptance tests**
- Open → save with no edits → files are byte-identical, and no layout block is added.
- Move one card → exactly one line changes (or a block is appended the first time).
- Autosave writes only changed files, and is debounced.
- An external change with local edits pauses autosave and raises the banner; one without local edits reloads.
- Retention pruning matches the policy at 1 h / 24 h / 30 d boundaries.
- Restore creates a `before-restore` snapshot first.
- Undo/redo of moves.

**Manual checklist (Chrome, real folder)**
- [ ] Open the anna folder, drag cards, close the tab, reopen: "Continue anna", one click, and positions are kept.
- [ ] Edit `story.ink` in a text editor while the app is open with unsaved moves → banner appears. Try all three actions.
- [ ] Revoke permission (site settings) → status shows "Not saved — retrying", and nothing is lost.
- [ ] Firefox: open files, move cards, see "Saved in this browser", download, and the files are correct.
- [ ] Versions: restore an older snapshot, then restore "before restore".
- [ ] `git diff` after moving two cards shows two `@pos` lines changed.

---

## Stage 5 — Problems and compiler

**Prompt**

> Implement stage 5: `src/validation/` with every rule in CLAUDE.md §7.5 (except quick fixes that need ops from later stages; stub them and leave a TODO list in DECISIONS.md), the inkjs compile worker (debounced 500 ms, errors and warnings mapped to lines and then to items), the Problems panel (docs/UI_SPEC.md §8), the problem dots on cards, and the top-bar badge. Clicking a problem selects and centres the item. Write a fixture `fixtures/broken/` (create it, plus its expected-problems list) that triggers every rule at least once, and test that exactly the expected problems appear. Rules must be pure and run in under 20 ms on the 3,000-line benchmark. Stop after stage 5 and report.

**Acceptance tests**
- `fixtures/broken` yields exactly the expected problem set (id + line).
- anna and two-characters yield zero errors and zero warnings (infos allowed and listed).
- Compile errors map to the right item.

**Manual checklist**
- [ ] Introduce a typo in a divert in a text editor; FLOW001 appears and clicking it centres the card.
- [ ] Remove `school` from endings.json; TAG006 appears.
- [ ] A compile error doesn't block saving.

---

## Stage 6 — Editing I: messages and waits

**Prompt**

> Implement stage 6: the edit-op framework (`src/edits/ops/`, `format.ts` with indentation, line-ending and tag-style detection, Ink text escaping per INK_FORMAT §6) and these ops: message set text / set sender / add before/after / delete / move up/down / split / merge; tag add / change / remove for every TAG_SPECS tag; unknown tags as raw text. Build the UI: selection (extend the stage-5 store `selection` / `select()` and the `data-cst` item outline rather than adding a second mechanism), the inspector for messages (docs/UI_SPEC.md §6), inline editing on cards (double-click or Enter; Enter splits/creates, Backspace on empty deletes), the hover "+" insert menu (Message and Wait/Status entries for now), Alt+↑/↓, Delete. Undo merges typing per field focus. Add the "compact cards" view setting (UI_SPEC §6, Nothing selected): bubbles clamp to one line with tighter spacing, replies that rejoin stack instead of sitting side by side, a reply's own messages collapse to "n messages" until the reply is selected, and `layout/sizes.ts` estimates the compact heights (still deterministic, still no DOM). Compact cards keep the header problem dot, and clicking a problem still outlines and centres its item: if the item is clamped or stacked, it is shown in full while selected. For every op, write the exact-output tests and run the generic property checks (untouched text unchanged, re-parses, still compiles). E2E: edit a message in anna, add a 5m delay, undo twice, redo once, and assert the source. Stop after stage 6 and report.

**Acceptance tests**
- Exact-output tests for every op, in LF and CRLF files and with tab-indented files.
- Escaping round-trips (`#`, `{`, `}`, `[`, `]`, `//`, `->`, `<>`, leading `*`/`-`).
- Property checks pass for all ops on all compilable fixtures.
- Compact cards: size estimates are deterministic, and anna's `start` card is less than half its normal estimated height.
- E2E: with compact cards on, the problem dot still shows, and clicking a problem in `fixtures/broken` outlines its item in view.

**Manual checklist**
- [ ] Type a new message under Anna's first line and press Enter three times; you get three new bubbles, all `# from:anna`.
- [ ] Set "busy for 10m · checking" after a message; the wait row appears and the tag is correct in the file.
- [ ] `git diff` after editing one message shows one changed line.
- [ ] Undo/redo feel natural while typing.
- [ ] With compact cards on, anna fits on one screen at a readable zoom, and switching it off restores the full cards.
- [ ] With compact cards on, problem dots are visible and clicking a problem shows its item in full.

---

## Stage 7 — Editing II: replies and scenes

**Prompt**

> Implement stage 7: ops for replies (add, delete, set label, toggle once/sticky, set/clear condition as raw text for now, set/clear target, add inline reply body, move) and scenes (create, create-from-reply-drag, rename with reference updates in diverts and visit-count expressions, delete with incoming-edge guard and force, duplicate), plus flow ops (add divert, add conditional divert, add ending + END). Build the UI: the reply inspector (target picker; the condition is a raw text field until stage 8), the scene inspector, drag-to-rewire on handles, drop on empty canvas → New scene popover (auto-slug, unique), Delete on a selected edge, the card ⋯ menu, and keyboard N/M/R/W. New scenes are inserted in the source after the originating scene; their position is the drop point. Also wire the stage-5 quick fixes that are now possible (see the TODO list in DECISIONS.md, stage 5): **Create scene** on FLOW001 (creates the missing scene, inserted after the scene with the divert) and **Create character** on TAG002 (a stub entry with the missing id; stage 9 adds choosing the color). *Remove* for orphaned layout lines already exists (stage 5). Rename must not touch message text, strings or comments. Test that explicitly. Keep the remembered condition tab (localStorage `story-graph:tabs`, keyed `<scene>#<n>` since stage 3) attached to its block: renaming a scene moves its entries to the new name, deleting a scene drops them, and duplicating copies them. E2E: drag from a hub reply to empty space, name it, add a message, and check the source. Stop after stage 7 and report.

**Acceptance tests**
- Rename tests: a knot named `hub` with a message containing "hub" and a VAR `hub_visits`. Only real references change.
- Delete guard, and force-delete clears the diverts.
- Create-from-drag yields the exact expected Ink and an `@pos` line.
- Property checks for all new ops.
- Renaming a scene keeps the tab selected in each of its condition blocks.
- Quick fixes: in `fixtures/broken` (copied in the test), *Create scene* clears FLOW001 for `nowhere` and *Create character* clears TAG002 for `zed`, with exact expected output.

**Manual checklist**
- [ ] Build a 3-scene branch from scratch without touching Ink, and it compiles.
- [ ] Rename `hub` to `crossroads` in a copy of anna, and it still compiles and plays the same (compare with the stage 11 preview later, or with inklecate now).
- [ ] Drop-on-card and drop-on-empty both feel obvious.

---

## Stage 8 — Editing III: conditions, facts, cycles, raw Ink

**Prompt**

> Implement stage 8: the condition builder (story fact / scene visited rows, operators, and/or, Advanced raw), used for reply conditions and branch conditions; condition-block ops (wrap, add/remove/reorder branch, edit condition, convert to visit variants, unwrap); variables ops (add VAR, rename with reference updates, change default, delete with guard, add set item) and the Story facts sidebar; cycle/sequence variant editing; the raw Ink editor per scene (CodeMirror 6 with simple Ink highlighting, live diagnostics, Apply/Cancel, name-change warning). Insert menu gains Reply, Condition, Set story fact, Go to scene, Ending. The condition builder parses existing expressions it understands back into rows and falls back to Advanced otherwise, and test this both ways. Condition-block ops must keep each block's remembered tab: wrapping, unwrapping or adding a block above another must not make that block show a different tab (re-key the stored tabs when blocks are added or removed, or switch to a key that doesn't depend on block order; record the choice in DECISIONS.md). Stop after stage 8 and report.

**Acceptance tests**
- Builder ↔ expression round-trip for supported shapes. Unsupported shapes stay verbatim.
- Every condition-block op has exact-output tests, including nested blocks inside replies.
- VAR rename doesn't touch strings or text.
- Adding or removing a condition block above another keeps the lower block's selected tab.
- The raw editor applying invalid Ink still saves and produces SYN/INK problems.

**Manual checklist**
- [ ] Recreate `a_barricade`'s "1st visit / later" pattern from the UI.
- [ ] Recreate a hub reply "only if weapon is none".
- [ ] Edit `j_event` in the raw editor and apply. Only that scene's text changes.

---

## Stage 9 — Characters, endings, lanes

**Prompt**

> Implement stage 9: characters and endings sidebars (docs/UI_SPEC.md §7) with JSON patch ops (add, edit, reorder, delete with guard, change id with tag reference updates across from/unlock/busy/free/kill; endings add/edit/rename/delete with `# ending:` updates). JSON edits preserve the file's formatting style; test this against compact, 2-space and 4-space files. Lanes: lane headers with root display, "Set as start of <character>" (writes `@root`), "+ New character" creates the character, an optional `<id>_start` scene in its lane, and its `@root`. The Unassigned lane appears only when needed. Add the remaining quick fixes: **Create ending** on TAG006 (adds the id to `endings.json` and opens it in the endings sidebar), and let *Create character* (stage 7) choose the name and color. After this stage no quick fix from the stage-5 TODO list is left; remove that list from DECISIONS.md. Stop after stage 9 and report.

**Acceptance tests**
- Change id `anna` → `anna_k` updates every tag. Text containing "anna" is untouched.
- JSON style preservation for the three formats.
- A new character gets a lane, a root scene and an `@root` line, and validates cleanly.
- *Create ending* on TAG006 in a copy of `fixtures/broken` clears the problem, and `endings.json` keeps its style.

**Manual checklist**
- [ ] Add a second character to anna, give them a start scene and an unlock from Anna's hub. The two lanes render, and so does the unlock edge.
- [ ] Rename an ending's id, and the ending tag updates.

---

## Stage 10 — Story notes

The writer keeps free-form notes (the story outline, character backgrounds, reminders) next to the dialogues. They are saved inside `story.ink` as Ink comments, so they travel with the story, the developer sees them, and the game ignores them.

**Format** (add to `docs/INK_FORMAT.md` §5 next to the layout block)

```
// ═══ story-graph · notes ═══
// Anna is 24, works nights at the supermarket.
//
// Act 1: the outbreak starts while she's on shift.
```

- A comment run at the **top of the file** (after a BOM, before any other non-blank line) that starts with the exact header line is a `NotesBlock` CST node. It ends at the first line that doesn't start with `//`. Anywhere else, the same text is an ordinary comment.
- Each note line is written as `// ` + text; an empty note line is written as `//`. Reading strips exactly one `//` and one following space, so a note line that itself starts with `//` round-trips.
- The block is followed by one blank line. It's created when the notes first become non-empty, and removed (with that blank line) when they're emptied. Opening and saving without touching the notes adds nothing (golden rule 1).
- The file's line ending is used. Editing the notes replaces only the block's span.

**Prompt**

> Implement stage 10: story notes. Add `NotesBlock` to the parser (format above, also documented in docs/INK_FORMAT.md), `Story.notes: string | undefined` in the model, and one edit op `setNotes(text)` that creates, replaces or removes the block. UI: a **Notes** section at the top of the left sidebar showing the first lines, and an "Open notes" button that opens a large plain-text editor (a wide panel over the canvas, closable with Esc, monospace off, soft-wrapped). Typing autosaves like any other edit, and one typing session is one undo step. Notes are not shown on the canvas and don't affect layout or validation. Stop after stage 10 and report.

**Acceptance tests**
- Round-trip: fixtures with and without a notes block, plus CRLF, a BOM and a block that is the whole file.
- A comment run with the header that isn't at the top of the file is ordinary trivia.
- `setNotes` exact output: create (in a file with VARs at the top, and in a file starting with a knot), edit, clear (removes the block and its blank line), text with blank lines, lines starting with `//`, `*/`, `{`, `#` and `->`, and non-ASCII text.
- After `setNotes`, every fixture still compiles with inkjs.
- E2E: type notes, reload the page, and the notes are back. `story.ink` on the memory disk starts with the block.

**Manual checklist**
- [ ] Write a page of notes in anna, close the tab, reopen the folder: the notes are there.
- [ ] Open `story.ink` in a text editor: the notes are at the top as comments, and the game (or inklecate) still runs the story unchanged.
- [ ] Undo after typing a paragraph removes that paragraph in one step.

---

## Stage 11 — Play preview

**Prompt**

> Implement stage 11: the Play panel (docs/UI_SPEC.md §9) using inkjs in the compile worker (compile the current source, run from a root or from the selected scene via `ChoosePathString`, with pre-set VARs). Map tags to chat events: per-contact threads, wait rows with speed toggle (instant default), busy/free/offline/kill/unlock system rows, endings as cards using endings.json. Highlight the current scene on the canvas. Restart, and "jump to scene" from bubbles. Runtime errors inline. Unit-test the tag→event mapper. E2E: play anna from start choosing the first reply each time until a choice set repeats, and assert the sequence of bubbles for the first two scenes. Stop after stage 11 and report.

**Manual checklist**
- [ ] Play anna to each of the three endings.
- [ ] Start from `j_event` with `barricade_spot = "front"`, and the right branch plays.
- [ ] Playing doesn't change the source or the dirty state.

---

## Stage 12 — Deploy and polish

**Prompt**

> Implement stage 12: a deploy workflow to GitHub Pages (or Netlify, whichever is in DECISIONS.md) for a plain static site (no service worker, no PWA), Find (Cmd/Ctrl+F), minimap toggle, all shortcuts from UI_SPEC §11, the empty states, the error boundary ("Your work is saved in Versions"), and the story summary in the empty inspector. Run a performance pass on the 3,000-line benchmark (parse+analyse+validate < 50 ms, interaction stays at 60 fps, layout < 1 s). Write `docs/WRITER_GUIDE.md`: a short, friendly guide for the writer with screenshots (opening a story, writing messages, replies and scenes, waits, conditions, characters, endings, play-testing, versions, handing files over). Stop after stage 12 and report.

**Manual checklist**
- [ ] The deployed site loads in Chrome, and after redeploying a normal reload shows the new version.
- [ ] The Versions drawer shows whether browser history is protected.
- [ ] The writer guide reads well to a non-programmer.
- [ ] A full session: write a new mini-story with two characters and two endings using only the UI; it compiles and plays in the game.

---

## Stage 13 — Intro ✅

The game shows a fullscreen intro before the messenger: a few lines, one per tap, then a ~600 ms fade into the chat. It lives in `intro.json` (`{ "screens": [{ "id", "text" }] }`), which the game requires and validates at startup. The intro is independent of the story: the Ink story starts running underneath it at the same moment. The `# intro` / `# intro_end` tags are not used for this (CLAUDE.md §10).

**Prompt**

> Implement stage 13: intro.json as a fourth story file. `Sources.intro: string | null` (`null`: no file, reported as INTRO003, never auto-created). Load it in all three adapters; include it in autosave (written only when changed), external change detection, versions (with summaries like "intro: 1 screen edited"), restore, undo/redo, session restore and fallback downloads (when there is one). The tool never deletes the file. "New story" writes one starter screen (INTRO005 flags it). Pure, patch-based ops in the file's own style: add (at the end or at a position; smallest free `s<n>` id), set text, move, delete (the last one leaves `"screens": []`), new id, remove unknown fields. Validation INTRO001–005 with quick fixes, and JSON001 for an unreadable or wrongly shaped file (intro editing then refused, everything else works). An Intro panel in the left sidebar (between Endings and Story facts) with numbered cards, inline editing, drag and Alt+↑/↓ reordering, "+" between cards, delete, the empty state and Preview. Play: "Start from: the beginning" (default) shows the intro screens first, "Skip intro" (remembered), click/Space/→ advances, ← and "3 / 4" are editor extras, fade into the chat. The story summary shows the intro screen count. Fixtures: `anna/intro.json` and `two-characters/intro.json`. Stop after stage 13 and report.

**Acceptance tests**
- Schema: valid, each invalid case (no screens, empty text, duplicate ids, wrong types); unknown keys reported (INTRO004) and kept by every other op.
- Exact output for every op against anna's intro.json and compact, 4-space and CRLF variants; ids stable on move; the smallest free id on add.
- Adding a screen to a story without intro.json creates it (2-space, the story's line endings). Deleting every screen leaves `"screens": []` in the file's style and raises INTRO003.
- Round trip: anna and two-characters open and save byte-identical (memory adapter). A story without intro.json stays without it and shows INTRO003.
- "New story" writes the starter intro.json, which raises only INTRO005.
- Storage: intro.json written only when changed; versions and restore include it; an external change raises the existing banner.
- INTRO001–005 and their quick fixes.
- E2E: edit screen 2, move screen 4 to the top, add a screen, undo once, check intro.json; play from the beginning through the 4 screens into the chat.

**Manual checklist**
- [ ] Open anna in Chrome from a real folder, edit screen 2, move screen 4 to the top, add a screen. `git diff` shows only those changes in intro.json, and no other file changed.
- [ ] Open a story folder without intro.json: INTRO003 appears, the panel shows the empty state, and the quick fix creates the file with one screen.
- [ ] Delete all screens: INTRO003 appears and the toast explains why.
- [ ] Play from the beginning: the screens advance one tap at a time and fade into the chat. "Skip intro" works and is remembered.
- [ ] Break intro.json by hand (invalid JSON) while the app is open. JSON001 appears, intro editing is disabled with an explanation, and everything else still works.
- [ ] Copy the edited anna intro.json into the game's `content/` folder and start the game. The intro shows the edited screens with no startup error.
- [ ] Restore a version from before the intro edits, and the intro reverts.
