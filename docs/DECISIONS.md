# Decisions

One line of reasoning per decision. Newest at the bottom of each section.

## Stage 0 — Scaffold

- **inkjs compiler import: `import { Compiler, CompilerOptions } from 'inkjs/full'`** (inkjs 2.4.0). The package `exports` map `inkjs/full` to `dist/ink-full.mjs` (ESM) / `dist/ink-full.js` (CJS), typed by `ink.d.mts`, which exports `Story`, `InkList`, `Compiler`, `CompilerOptions`. Plain `inkjs` is runtime-only (no compiler). `inkjs/compiler/Compiler` also exists but points at per-file CommonJS modules; `inkjs/full` is a single ESM bundle that works in Node (tsx/Vitest) and bundles cleanly with Vite (verified), so the compiler worker will use the same import.
- **Compiler options:** `new CompilerOptions(null, [], false, errorHandler, null)`. Leave `sourceFilename` null — setting it makes the compiler try to resolve the file through a `FileHandler` and fail. With an `errorHandler` the compiler reports every error/warning/TODO through it (`ErrorType` 2/1/0) and then throws `"Compilation failed."`, so callers catch that throw and use the collected messages.
- **Project root:** the docs and fixtures arrived in a `story-graph/` subfolder with duplicate copies of `CLAUDE.md` and `PLAN.md` at the top level. Moved `docs/` and `fixtures/` to the repository root (where CLAUDE.md §5 puts them) and removed the byte-identical duplicates.
- **Toolchain versions:** latest stable at scaffold time (Vite 8, TypeScript 6, Vitest 5, ESLint 10 flat config, Playwright 1.66); React pinned to 18 as specified.
- **`npm run lint` = ESLint + `prettier --check`.** Prettier ignores `fixtures/` (byte-exact inputs) and `*.md` (hand-written docs).
- **`.gitattributes` marks `fixtures/**` as `-text`** so git never normalises their line endings, BOMs or tabs (golden rule 1 tests depend on exact bytes).
- **Typecheck is `tsc -b`** over two projects: `tsconfig.app.json` (`src/`, DOM + WebWorker libs) and `tsconfig.node.json` (configs, `scripts/`, `tests/`, `e2e/`). Both have `strict` and `noUncheckedIndexedAccess`.
- **CI also runs `npm run compile-fixtures`** so a fixture that stops compiling with inkjs fails the build.

## Stage 1 — Lossless parser

- **BOM** becomes its own pseudo-line and a `Trivia` node of kind `bom` at offset 0, so every other node's offsets stay plain and the first line classifies normally.
- **Line terminators** are `\n` and `\r\n`. A lone `\r` stays inside the line text (rare; still round-trips).
- **Layout block start:** the block starts at the *last* exact header line of the trailing `//` run, even if other comment lines sit directly above it. Spec says the run must start with the header; this is stricter-safe because a stray comment above the header would otherwise make the editor append a second block later.
- **Trailing trivia is hoisted out of open choices.** Blank/comment lines after the last item of a scene, section or branch sit at that container's level, not inside the last reply's body. Otherwise deleting the last reply would also delete the next scene's banner comment. Trivia *between* items still belongs to the innermost open container, as the spec says.
- **Unclosed `{` blocks:** the opener line becomes `Raw` (`unclosedBlock`, warning) and the file is re-lexed so the following lines keep their normal kinds. Knot, function and stitch headers close any open block (Ink doesn't allow blocks across them).
- **Lines with unbalanced braces** (`}}} stray closers`, `* {x [a]`) become `Raw` with a warning instead of a half-parsed line.
- **`-` lines inside a `{…}` block** are branch heads if they have a top-level `:`; otherwise `Raw` (`dashInBlock`). Ink treats every `-` line in a block as a branch, so they can't be gathers there.
- **Branch heads, block openers and gathers may carry content on the same line** (`- x > 5: Big.`, `{x: Hello`). It's parsed with the same inline/tag/divert parser as content lines.
- **Multi-line sequences** (`{stopping:` / `{cycle:` / `{shuffle:` / `{once:` / `{shuffle once:` …) become one `Raw` node (info).
- **Comments follow Ink:** `//` starts a comment anywhere outside a string literal, including after tags and inside URLs. A `/* … */` that starts mid-line makes that line `Raw` (and, if unclosed, starts a block comment).
- **`~ temp x = …`** is logic code, not an assignment (it declares a local, not a story variable).
- **Leading `{…}` groups on a choice are always conditions**, as in Ink.
- **Raw diagnostics:** every `Raw` node gets a `SYN001` diagnostic: `info` for valid Ink the editor doesn't model (LIST, EXTERNAL, functions, threads, tunnels, parameter diverts, multi-line sequences), `warning` for malformed lines. Unmodelled `{…}` inside a line becomes `InlineRaw` with an info diagnostic.
- **CST leaves carry their text**, and the document doesn't store the source, so `print(cst)` genuinely rebuilds the file from leaves. A `gap` token role marks text in an unexpected position (tests assert there are none in the fixtures).
- **Node ids** are sequential integers per parse. They're not stable across re-parses; later stages that need stable selection will key on spans/names.
- **Golden outlines** live next to their fixture (`fixtures/anna/story.outline.txt`, `fixtures/syntax-torture.outline.txt`, …), as PLAN.md's checklist expects. They're new files, not edits to fixtures. Regenerate with `UPDATE_GOLDEN=1 npm run test` and review the diff.
- **Benchmark budget** is enforced locally (50 ms) and relaxed on CI (250 ms) where runners are noisy; numbers are always printed.

## Stage 2 — Story model and graph

- **zod 4** is the schema library from the stack table. Schemas use `looseObject`, so unknown properties in characters.json/endings.json are kept (the files are edited by patch anyway). An empty JSON file means "missing" and parses as `[]` / `{}` with `missing: true`.
- **Tag arguments** are split on `:` and trimmed. For `checkpoint`/`anchor` the label takes the rest of the tag, colons included (`restLast` in TAG_SPECS). Every tag records which TAG_SPECS variant it matches (`variant`), or none, so validation can report arity/format problems without re-parsing.
- **`resolveRoots`:** the first `@root` line per contact wins; explicit roots are kept even when the knot doesn't exist (validation reports it); the top-divert rule applies only if the target knot exists.
- **Divert resolution** follows Ink's lookup: END/DONE, then labels and stitches of the current knot, then knots; dotted paths are `knot.stitch`, `knot.label`, `knot.stitch.label`, `stitch.label`. Unresolved targets become `kind: 'unknown'` and their edges are `missing`.
- **Edges from replies:** every divert inside a reply's body is an edge *from the reply* (`fromItem` = the choice). Conditions are counted from the reply inward, so a reply inside a `{…}` block draws a solid edge (the bubble itself is what's conditional); its own `{…}` condition is recorded as `choiceCondition`.
- **Edge labels:** nested conditions are joined with ` and `; an else branch contributes `else`.
- **Internal edges** (diverts to a stitch or label of the same knot) are kept but flagged `internal`, and ignored for back-edges and lanes.
- **Unlock edges** go to the contact's resolved root (no edge if it has none). They count for reachability but not for back-edges or lane inheritance: they're decorative pointers, not conversation flow.
- **Back-edge DFS** starts from the entries (top divert + roots) sorted by source order, then from every unvisited knot in source order, so every edge is classified even in unreachable parts.
- **Lanes:** only senders listed in characters.json count towards a knot's dominant sender, so a scene whose only sender is an unknown contact goes to "Unassigned" (TAG002 will flag the contact). If characters.json is broken, every sender counts. Inheritance uses the first incoming flow edge from another knot.
- **Model shape:** a gather's (or branch head's) same-line content becomes a message item that shares the gather's `cstId`. A line that is only `{cond: -> a}` / `{cond: -> a|-> b}` becomes a `cond` item with `inline: true`. Several `{…}` conditions on a reply are combined as `(a) and (b)`. All assignment operators (`=`, `+=`, `-=`, `++`, `--`) are `set` items with an `op`; `~ temp …` stays `logic`.
- **`exprRefs`** extracts identifiers from expressions, skipping string contents, keywords (`and`, `not`, `mod`, …) and function names (identifiers followed by `(`).
- **Layout reading** (`src/layout/positions.ts`) was needed now for `@root`. A second `@pos` for the same knot is ignored and listed with the unknown entries.
- **`applyPatches`** throws `PatchConflictError` on overlapping patches, two insertions at the same offset, or out-of-range offsets. An insertion at the start of a replaced range lands in front of the replacement.

## Stage 3 — Read-only canvas

- **React Flow is pinned to v12** (`@xyflow/react@^12.12`), as the stack table says; npm's latest is v13. Upgrading is a separate decision.
- **The React Flow attribution stays visible** (hiding it is meant for Pro subscribers).
- **New folder `src/view/`** for the pure view model (`cards.ts`), the sources → derived pipeline (`derive.ts`) and the React Flow mapping (`flow.ts`). CLAUDE.md §5 doesn't name a home for "view model (cards)"; keeping it outside `ui/` keeps it unit-testable.
- **`layout/elk.ts` is pure** (ELK is injected); the browser-only worker wrapper and cache live in `layout/elkClient.ts`.
- **Saved positions and free space:** cards with a saved `@pos` keep it exactly. The other cards of the same lane are laid out by ELK and placed to the right of that lane's saved cards (100 px gap). Lanes without saved cards are laid out from x = 0 below the previous lane.
- **Lanes:** every character in characters.json gets a band (in file order), even if empty; then bands for other senders (only when characters.json is broken); then "Unassigned" if it has cards.
- **Condition blocks are sized by their tallest tab**, so switching tabs never makes a card overlap its neighbours. Edges leaving an item in a hidden tab are drawn from the block's edge handle instead.
- **Reply bubbles show their target:** the reply's inline divert, or the unconditional divert that ends its inline reply (that divert isn't repeated in the body).
- **Weave forks** are side by side (up to three columns) only at the top level of a card; forks inside a reply's body are stacked (columns would be unreadably narrow).
- **Bubble text:** sequences show their first variant followed by ↻ (the card header's "↻ n variants" badge covers opening cycles); inline conditionals show as `[if cond: a / b]`.
- **`# ending:x` followed by `-> END`** renders as one end row ("■ Ending: <title>"); a plain `-> END` is "■ End".
- **View settings and the selected tab per condition block** are remembered in localStorage (keys `story-graph:view`, `story-graph:tabs`). Tab keys are `<scene>#<n>` (n-th block in the scene).
- **Dev fixtures** (`?fixture=anna`, links on the start screen) load through `import.meta.glob` guarded by `import.meta.env.DEV`; the production build contains no fixture text (checked).
- **`scripts/screenshot.mjs`** captures a fixture (optionally zoomed on a scene) from a running dev server, for stage reports.

## Stage 4 — Files, saving, versions

- **New dependency: `idb-keyval`** (≈600 bytes, listed in the stack table) for IndexedDB: version snapshots, recent stories and their folder handles. Everything that uses it goes through a small `KeyValueStore` interface, so tests use an in-memory store.
- **Pinning on the first move:** dropping a card also saves the current position of every card that has no saved position yet (`moveCards.pin`). Without this, the other cards would jump, because unsaved cards are placed to the right of saved ones. So the first move in a story without a layout block appends the whole block; later moves change exactly one line. The undo label counts only the dragged cards.
- **The canvas fits the view once per opened story**, not after every layout, so moving a card doesn't re-zoom.
- **Cards render from the view the current layout was computed for**, so a dropped card doesn't jump back while the next layout runs (a few ms).
- **Missing JSON files** are held in the editor as `[]` / `{}` (with no file on disk) and are created with the first save of any change, or with Cmd/Ctrl+S. Opening a story never writes anything.
- **Snapshots are taken before writing**, on every save attempt (identical auto-saves are skipped), so work is in versions even when the write fails.
- **Only auto-saves are de-duplicated.** Named, "before restore" and "before reload" versions are always stored, so restoring can always be undone from Versions.
- **Cmd/Ctrl+S** saves immediately and records an `autosave` snapshot. `manual` is reserved for named versions ("Save version…"), which are kept forever.
- **Retention buckets:** 10-minute buckets are aligned to the clock; day buckets use the writer's local calendar day. The newest snapshot is always kept, whatever its age.
- **Restore offer:** the newest snapshot is offered when it differs from the files on disk and is newer than all of them. On the start screen it's offered for the most recent folder story when its newest snapshot is newer than the last successful write.
- **External change detection** compares a file's modification time, then its content hash, so a file that was only touched is not a change. With local edits, "Load theirs" replaces only the files that changed on disk; local edits to other files stay. "Keep mine" overwrites only the files that changed.
- **Browser-only stories (fallback)** get a `browser:<uuid>` key and appear in Recent stories; "Continue" opens their newest version. A snapshot is recorded when they are opened, so there is always one to continue from.
- **Starter files:** `story.ink` has a `// <title>` comment, `-> <id>_start`, and a `<id>_start` scene with one message (`Hello?`) and `-> END`. The id is a slug of the character's name (`Zoë Kay` → `zoe_kay`). `characters.json` uses one-line objects (like the fixtures); `endings.json` is `{}`. A folder counts as empty if it only has dot-files.
- **Undo history** is reset when a story is opened. Restoring a version and reloading from disk are undoable steps.
- **`?fixture=<name>` now implies `?storage=memory`**: dev and e2e open fixtures as in-memory folders (files dated 1970, like old files on disk). `window.__storyGraph` exposes the memory disk to e2e in that mode only. `?storage=fallback` forces the fallback in Chromium (for testing).
- **The stage-0 unit test that rendered the app in Node was removed**: the app now needs browser APIs at start-up; the Playwright smoke test covers the shell.
- **The folder adapter is tested in a real browser** against the origin private file system (same handle API), in addition to the manual checklist.
- **The back-edge, logic and minimap toggles moved into a "View" menu** in the top bar, to make room for save status, undo/redo, Tidy up and Versions.

## Stage 5: Problems and compiler

- **Lenient JSON reading:** when `characters.json` / `endings.json` fails the schema (JSON001), entries that still have a usable id are used for TAG002/TAG006/CON checks, so one bad colour doesn't flag every message. If the file can't be parsed at all, those checks are skipped.
- **Problems are computed in `derive`**, together with the view, so they are always in step with the source. Compiler problems come from the worker and are merged in the UI; they may lag behind by up to the 500 ms debounce plus compile time.
- **Compiler line mapping:** a message's line maps to the innermost model item that covers that line, otherwise to the scene, otherwise to the line alone. `TODO:` author messages from inkjs are ignored (they're comments to the writer, not problems).
- **TAG004 vs TAG005:** a bad duration value is TAG004. A busy reason with a colon (a 3rd value that isn't a duration and starts with a non-digit, or more than 3 values) is TAG005, with the message suggesting a dash or space. Anything else with the wrong number of values is TAG005.
- **TAG007 only checks known tags** (two `# sparkle` tags are just an unknown tag, TAG003).
- **TAG001 skips lines joined with glue (`<>`)**: they form one message with the sender on one of the lines.
- **FLOW003 treats raw Ink and threads as ending the scene** (the editor can't tell what they do, so it doesn't guess). Scenes with parameters are skipped. A scene with no body of its own is checked from its first section; other sections are checked separately.
- **FLOW005 is per group of replies** (consecutive choices at one level), not per scene.
- **CHO001 only for plain labels** (`* Hello`). `* [Hi] there` is a deliberate Ink idiom and isn't flagged.
- **An `@root` line naming a missing scene is reported as LAY001** too, with the same Remove fix.
- **CON001 follows paths within a scene:** a kill inside one reply or one condition branch only affects what follows on that path; after a rejoin point or a condition, the contact counts as dead only if every path killed them. A message on the same line as the kill is fine (last words).
- **CON003 is reported once per contact**, at their first message.
- **`fixtures/broken/` is excluded from `npm run compile-fixtures`** (any folder with `expected-problems.txt`), because it is meant to fail.
- **Selection:** clicking a problem selects its item (outlined), switches any condition tabs it is in, and centres the canvas on the item itself rather than the card top (cards can be tall). Clicking empty canvas clears the selection.
- **Problems panel** sits under the canvas, open by default; its open/closed state and severity filters are remembered in the browser. Infos are labelled "tips" in the UI (renamed from "notes" in stage 10, when story notes arrived).
- **Top-bar badge** shows errors + warnings (`⚠ n`), or `✓` when there are none; clicking it toggles the panel.

## Stage 6: Editing I: messages and waits

- **Selection survives edits by source offset.** CST ids change on every parse, so after an edit the selection is the item at the op's `select` offset, or at the old item's start mapped through the patches.
- **Inline editing commits on Enter, Esc or leaving the box**; the inspector applies changes live (300 ms debounce). Each focus of a field (or each inline edit) is one undo step.
- **Split** (Enter mid-text): the first part keeps `from`, `delay` and `typing`; the second part gets `from` plus the other tags, the divert and any trailing comment. **Merge** (Backspace at the start): only with the directly following line; texts join with one space; the first line's `from`/`delay`/`typing` are kept, and the second line's divert.
- **Where items can't be inserted:** between two replies, directly before a rejoin point, or right after a reply. Those places would change the weave structure; the "+" isn't shown there.
- **Nothing can be inserted after a line that leaves the scene** (`-> END`, `-> DONE`, `-> scene`, or text ending in a divert), in the same block: the game would never show it. Tunnels and threads are raw Ink and don't count.
- **Tag fields in the inspector show every value the tag can take** (e.g. busy's optional duration), so an optional value can be added later; empty optional values at the end aren't written.
- **Deleting the last item of a condition branch is refused** (inkjs rejects an empty branch), except the implicit first branch of a block that has other branches.
- **"Wait" from the "+" menu** adds `# delay:1m` to the next message, or a `# delay:1m` line if there is no next message. **Status entries** insert a tag line for the nearest earlier sender (else the card's lane character, else the first character).
- **Escaping:** `\`, `#`, `{`, `}` always; `[`, `]` in reply labels; `//`, `->`, `<-`, `<>` are broken with a backslash; a leading `*`, `+`, `-`, `=`, `~` or a keyword (`VAR`, `CONST`, `INCLUDE`, `LIST`, `EXTERNAL`, `TODO:`) is escaped. Newlines typed into a message become spaces.
- **Tag order:** new tags go in TAG_SPECS order (`from` first, unknown tags last); adding a known tag that's already on the line changes it instead of adding a second one. Removing the only tag of a tag-only line removes the line.
- **Unknown tags** are shown and edited as raw text in the inspector.
- **Compact cards (chosen by the writer):** one line per bubble, tighter spacing, stacked rejoining replies, and reply bodies collapsed to "n messages" until the reply is selected or edited. The selected item is always shown in full.
- **Inspector with nothing selected** shows story stats and "View settings" (compact cards etc.).
- **React Flow nodes keep their last measured size** when rebuilt after an edit. Without it a rebuilt card is hidden until re-measured, and keys typed in that moment were lost (seen on a busy machine).
- **`inkjs/full` is pre-bundled in dev** (`optimizeDeps.include`): it's only imported by the compiler worker, and Vite otherwise discovers it late and reloads the page.

## Stage 7: Editing II: replies and scenes

- **A new scene is `=== name ===` then `-> END`** (chosen by the writer): inkjs rejects an empty knot.
- **New scenes go right after the originating scene's own lines** (before the comments that introduce the next scene). Without an origin they go before the layout block, else at the end of the file. A blank line separates them from their neighbours. Two scenes made from the same scene end up newest-first in the file; the canvas doesn't depend on file order.
- **Scene names** come from the text typed (`Check the roof` → `check_the_roof`), made unique against scenes and variables (`_2`, `_3`, …). A name starting with a digit gets a `scene_` prefix.
- **Rename updates** diverts and visit-count references in expressions (conditions, `~` lines, `{…}` in text, VAR/CONST values) and the layout block's `@pos`/`@root` lines. It never touches message text, strings, comments, raw Ink, or a same-named label or variable (a `{hub}` inside a scene with a `(hub)` label stays).
- **Force delete** (after the writer confirms) clears every link to the scene: a `-> scene` line is removed; if it is the only line of a condition branch, it becomes `-> END` (inkjs rejects an empty branch); a reply's or message's inline divert is removed; a `{c: -> scene}` line is removed. Visit-count references in conditions stay and show as problems.
- **Duplicate** copies the scene's own lines with the new header; diverts inside it (also to itself) are kept as they are.
- **Dropping on the canvas pins the other cards**, as the first card move does (stage 5): the new scene's `@pos` and the current position of every card without one are saved, so nothing jumps.
- **New reply markers** copy the sibling replies' markers (`+`, `*`, `* *`); without siblings, depth n is written `*` × n (`**`).
- **Where a reply can be added:** before another reply, a rejoin point or the end of its block, and not after a line that leaves the scene. **Before a block's final `-> x` line, the new reply takes it over** (`* [New reply] -> x`): in Ink that line would become the reply's body anyway, and it lets a new scene (`-> END`) get replies.
- **Labels:** bracketed labels stay bracketed and plain labels stay plain; a mixed label (`a [b] c`) or one with `{…}` is edited as Ink text.
- **Adding a message to a reply that jumps** (`* [x] -> y`) moves the jump to a `-> y` line after the new message, so the message is shown before going on.
- **"Goes to" for a reply** writes the divert where the reply already has one (inline or the last line of its body), else inline on the reply line when it has no body, else as the last line of the body. "Continues below" removes it.
- **Drop targets:** a drop counts as "on a card" by the card's box, or when it snaps to a card's "in" handle; snapping to another reply's handle doesn't count. A drop on empty canvas (or a link drawn over it) opens "New scene"; a drop on the controls, minimap or outside the canvas cancels.
- **Selected link + Delete** clears that divert (same as "Continues below" / removing the divert line).
- **Undoing a rename doesn't move the remembered condition tabs back** (they're a view preference, not part of the files).
- **Create character stub** (TAG002 quick fix): `{id, name: Id, avatarColor, startsUnlocked: false}`, written in the file's own style. The colour is the first unused one from a fixed palette of eight.
- **Insert menu entries appear only where they apply** (computed by dry-running the op): messages and statuses, Reply, Go to scene… and Ending….
- **React Flow handle positions are re-read** for cards whose handle ids changed. Inserting or removing lines renumbers the items after them, and a card that kept its size would otherwise keep stale handles, so its links disappeared until it resized.
- **Inspector fields show the stored value unless being edited**, rather than copying it into local state in an effect. The copy could arrive after a focus/select call (e.g. after R), which put the cursor at the end.
- **Rejoin point (writer's request):** the "+" after the last reply of a block offers *Rejoin point*. It writes a gather matching the replies' depth (`-`, `- -`), followed by `-> END` at scene level (as a new scene), then opens a message draft below it. Only offered after the *last* reply of a block, because a gather between replies would split them into two groups. Replies that already jump somewhere keep their jump.
- **The "+" below a fork's rejoin line adds after the rejoin point**, where it is drawn (before, it added to the reply group above). A reply is added to a forked group with R on one of its replies.
- **A reply with messages shows where it goes after those messages (writer's request):** its "→ scene" and its drag handle sit in a row at the end of its messages, not on the bubble, so the arrow starts where the jump happens. Replies without messages keep them on the bubble.

## Stage 8: Editing III: conditions, facts, cycles, raw Ink

- **New "otherwise" / "later" branches start as a copy of the first branch's lines.** inkjs rejects an empty `- else:` in every form, so an empty branch would break the compile; a copy compiles and gives the writer text to edit. "+ Otherwise" is disabled while the first branch is empty.
- **Removing a branch is refused when only "otherwise" would remain** (inkjs rejects a block with only `- else:`); the writer uses "Remove condition, keep …" instead. Header-form blocks (`{x: … - else: …}`) switch to the multi form (`{` / `- x:`) when a second condition branch is added or branches are reordered, because inkjs rejects a second condition in header form.
- **Remembered condition tabs follow the block, by the offset of its `{`**, mapped through the edit's patches (and through each step of composed ops such as "create scene from reply"). Blocks that are added or removed above don't move another block's tab; a block that is gone loses its entry.
- **The condition builder never rewrites an expression it can't show as rows.** Those open in *Advanced* (raw text) and are written back only when edited. Rows support one join type (all `and` or all `or`), `not` on a bare fact, and comparisons with literals; parentheses, arithmetic and function calls fall back to Advanced.
- **A new row compares a text or number fact with its starting value** (`weapon == "none"`), true/false facts start as "is true", scenes as "seen".
- **Default condition for a new block** ("Add condition", Insert → Condition, "+ Condition"): the first true/false fact; else the first fact `> 0` / `== "start"`; else `<scene> == 1`. It is edited in the block's inspector right after.
- **Insert → Condition** opens a message draft; the block is written together with its first message (inkjs rejects an empty `{cond:}`), and further typing continues inside the block.
- **Insert → Set story fact** adds `~ fact = value` for the first fact, with the opposite/next value (`false`→`true`, `0`→`1`, text keeps its value). Disabled (with a tooltip) when the story has no facts.
- **New VARs go after the last VAR line**, or before the first knot/content line (followed by a blank line) when there are none.
- **Renaming a fact or deleting it only looks at expressions** (conditions, `~` lines, `{fact}` interpolations, VAR values), never message text, strings, comments, the layout block or raw lines. Delete is refused while any reference remains.
- **Variant texts are escaped** (`|`, `:`, braces, `#`, and a leading `&~!` in the first variant of a plain sequence) so the edited sequence parses back to the same variants. Variants that hold more than text (nested braces, diverts) are only editable as Ink.
- **The raw editor replaces the scene's own lines only** (from its header to the next scene or the layout block). Invalid Ink is applied and saved anyway (golden rule 4) and shows up as SYN/INK problems. A changed header name is not a rename: other scenes' diverts aren't updated, and the editor says so. Its line diagnostics come from parsing the whole story with the replacement; compiler messages are mapped back to editor lines.
- **The left sidebar (Story facts) starts open** and its open/closed state is remembered with the other panels. Characters and Endings join it in stage 9.
- **Dependencies:** `@codemirror/state`, `@codemirror/view`, `@codemirror/language`, `@codemirror/commands` (raw editor, listed in the stack) and `@lezer/highlight` (the highlight tags used by the Ink stream language; already installed as a CodeMirror dependency, now declared because it's imported directly).

## Stage 9: Characters, endings, lanes

- **JSON files are edited through a small offset-keeping scanner** (`src/edits/json.ts`): a changed property's value is replaced in place; a missing property is appended after the object's last one; a new entry is written like the existing entries (one line or several, the same indent step, `{ "a": 1 }` vs `{"a":1}`, `": "` vs `":"`). An empty or missing file is created with 2-space indentation. Unreadable JSON refuses the edit and the sidebar says why.
- **Reordering characters swaps the entries' text and keeps every separator**, so moving a lane changes only those entries' lines.
- **Changing a character's id** updates its `characters.json` entry, every `from`/`unlock`/`busy`/`free`/`kill` tag and every `@root` line. Raw Ink, message text and strings are never touched. If the start scene was found by its name (`<old id>_start`) and had no `@root` line, an `@root <new id> <old id>_start` line is written, so the scene keeps its name and stays the start (renaming the scene behind the writer's back was the alternative).
- **Deleting a character also removes its `@root` lines**; deleting is refused while any tag names the character. Deleting an ending is refused while a `# ending:` tag uses it.
- **New characters** take the first unused colour of a 12-colour palette (the stage-7 palette of 8 plus 4), a name from the id unless given, and `startsUnlocked: false`. "+ New character" offers a start scene `<id>_start` (ticked by default) with a placeholder message `Hello? # from:<id>`, so the scene sits in the new lane, followed by `-> END`. It also writes an `@root` line, as the plan asks, even though the name alone would make it the start.
- **New endings** get their id from the title (`The Bridge` → `the_bridge`), and an empty body.
- **"Add ending here" works at the end of the selected scene:** a scene ending in `-> END` gets a `# ending:<id>` line before it; an open end gets `# ending:<id>` + `-> END`. It's disabled when the scene goes on to another scene (or already names an ending there), rather than changing where the story goes.
- **Quick fixes:** *Create character* (TAG002) and *Create ending* (TAG006) add the entry with defaults, then open it in the sidebar to name it and pick a colour or write the text. A quick fix stays one click.
- **Start scenes:** "Set as start of <character>" (card ⋯ menu), the scene inspector's "Starts the conversation of" ticks, and the character's "Conversation starts in" picker all write or remove that character's `@root` line (kept in contact order). A start that comes from the scene's name or from the story's first divert can't be unticked (there is no line to remove); the tooltip says why.
- **The sidebar opens one character or ending at a time.** Clicking a lane's name opens that character.

## Stage 10: Story notes

- **The notes header may follow blank lines** (and a BOM), as long as it's the first non-blank line; `//` lines below it may be indented (the indent is dropped on reading, so it's gone once the notes are edited). A layout block directly below the notes ends the notes, so a file with only notes and positions keeps both.
- **Only completely empty notes remove the block.** Notes made only of spaces or blank lines are kept, so the editor never throws away what she typed.
- **In an otherwise empty file the block is written without the blank line after it.** A block that is the whole file and has no final newline keeps it missing when edited.
- **The first story fact goes below the notes**, so the notes stay the first thing in the file.
- **The notes editor is a panel over the canvas and Problems panel**; the sidebar and inspector stay visible. It applies typing 400 ms after the last key, and one opening of the editor (one focus) is one undo step. Esc closes it from anywhere on the page, and "Open notes" toggles it. The sidebar preview shows the first 4 lines.
- **Notes are not on the canvas and don't take part in layout or validation**; Ink sees them as comments.

## After stage 10: endings where the story ends

- **An ending can name any `-> END`**, not only an open end. A `-> END` line gets a `# ending:<id>` line just before it; a message ending in `-> END` gets the tag on its own line; a reply written `* [x] -> END` gets the tag in its body, with the `-> END` moved below it.
- **The "+" menu offers "Ending…"** where the story already ends without a named ending: just before or after a closing `-> END`, and in the gap just below a block of replies when the last reply ends the story (the "→ END" shown right above that gap is the last reply's). It isn't offered where an ending is already named; change that one in "Goes to".
- **"Goes to" (replies and go-to lines) lists "Ends: <title>" for each ending.** Picking one makes the reply or line end the story with that ending, replacing where it went before. Picking another ending changes the tag. Picking a scene, or "Continues below", removes the ending tag, since an ending must be followed by `-> END`. A reply that went to a scene on its own line (`* [x] -> hub`) and then gets an ending, then a scene again, keeps the divert on its own line in the body (`* [x]` / `-> hub`).
- **Changing where a reply goes keeps it selected** in the inspector; the "+" menu selects the new ending line.

## After stage 10: increase and decrease number facts

- **Number facts can be set, increased or decreased** from the fact-change inspector ("Set to a value" / "Increase by" / "Decrease by"). They're written as `~ x = 3`, `~ x += 2` and `~ x -= 2`. Switching keeps the number in the field. Changing only the number patches just the number.
- **Existing `~ x++` and `~ x--` lines** show as increase / decrease by 1 and stay as written until edited; editing one rewrites it as `+= n` / `-= n` (or `= n`).
- **Other facts are only set.** Moving an increase line to a true/false or text fact turns it into a set line with that fact's starting value; `+=`/`-=` on a non-number fact stays "edited as Ink".

## Stage 11: Play preview

- **The preview runs in its own copy of the compiler worker** (same script), so checking the story and playing it never wait for each other. The engine (`src/play/engine.ts`) and the tag→chat-event mapper (`src/play/events.ts`) are pure and tested in Node; the worker only passes messages.
- **Start from:** each character's start scene, "This scene" (the selected one), or any scene. The default is the start of the first character who starts unlocked. Starting from a scene jumps straight there (`ChoosePathString`), so anything before the first scene other than story-fact declarations is skipped.
- **Story facts at the start** lists every fact with its starting value; only changed values are applied. True/false, number and text facts get a matching input; facts whose starting value is other Ink are shown but not editable.
- **Speeds:** Instant (default), ×60 and Real time. Waits are `delay`, `typing` and timed `busy`; at the slower speeds bubbles also appear 0.35 s apart, and a "Waiting … Skip" button shows everything at once. At Instant, wait rows read "(skipped)".
- **Threads:** one per contact, in the order they first appear. Waits and status changes go to that contact's thread; the player's replies, lines without a sender and unlocks go to the thread of the latest message. The panel follows the newest thread unless the writer picks a tab.
- **Rows:** lines without `# from:` show as grey italic rows (TAG001 flags them anyway); unknown tags as `# tag` rows; checkpoint, anchor and intro markers as small debug rows.
- **Endings** show as a card over the chat with Restart and "Back to the chat" (the ending then stays as a button at the end of the chat). An ending missing from endings.json shows its id and says so.
- **Runtime problems:** inkjs warnings (e.g. "ran out of content") appear inline in red and the story goes on; errors stop it. A step that outputs 2,000 lines without a choice is stopped as a probable loop. A story that doesn't compile lists the compiler errors instead of playing.
- **Playing never edits the story**: nothing in the panel dispatches, so undo, the save status and the files are untouched. The playing scene has a green outline on the canvas, cleared when the panel closes.
- **Unlocking a contact doesn't switch to their conversation** in the preview; it plays the Ink as written (how the game starts a second conversation is still an open question, CLAUDE.md §10).
- **Play replaces the inspector while open**; the top bar has ▶ Play / ■ Stop and P toggles it.

## Statuses go on the message they follow (after stage 11)

- **The game applies busy, free, unlock, kill and logout after the message on their line** (confirmed by the developer). Ink attaches a tag-only line to the next message, so a status written on its own line between two messages happens after the second one, while the card showed it between them.
- **The "+" menu puts a status on the message directly above.** If that message already has the same kind of status, it is selected instead of getting a second one. With no message directly above (top of a scene, after replies or a condition), the status items are disabled with a tooltip.
- **TAG008 (warning)** flags a status-only line that a message follows (lines that output nothing in between are skipped). Quick fix "Put on the message above" (also a button in the inspector) moves the tags onto the message above and deletes the line. It is offered only when the line has nothing but status tags, no comment, and the message above has none of the same kind. Status lines before replies, a go-to line or the end of a scene aren't flagged.
- `fixtures/broken/expected-problems.txt` gained `TAG008 ink:12` and `TAG008 ink:17`: the story file is unchanged; the new rule finds two status lines already in it.

## All stories on the start screen

- The app now remembers up to 200 stories (was 8; older ones were dropped). The start screen shows the 5 newest under "Recent stories" and a "Show all N" link; the full list gets a "Find a story" box when it has more than 10. Stories dropped before this change can't be listed again; reopening one adds it back.
- **Opening the same files again (browsers without folder access)** asks first: "You already have “story” in this browser, last changed …" with **Continue that one** (the newest copy opened from a .ink file of that name, picked files ignored), **Open as a new copy** and **Cancel**. Before, every "Open files…" silently made another copy with the same name.
- **A new copy gets a name no other story has** ("story (2)", "story (3)"; case ignored).
- **Stories can be renamed on the start screen** ("Rename" in the list, and under the Continue button for the newest). Enter or leaving the box saves, Escape cancels, a blank name changes nothing. The name is the start screen's and the top bar's only: folders and files are never renamed. A renamed folder story keeps its name when it is opened again.

## Stage 12: Deploy and polish

- **Hosting: GitHub Pages**, from the `deploy` job in `.github/workflows/ci.yml`. It runs only on pushes to `main`, after the `check` job (lint, types, unit, e2e) passes, builds with `BASE_PATH=/<repository>/` (`vite.config.ts` reads it; local builds stay at `/`), and publishes `dist/` with the official Pages actions. A plain static site: no service worker, no manifest. Pages caches `index.html` for up to 10 minutes, so a reload right after a deploy can still show the previous version for a while; the code files have content hashes, so a page never mixes two versions.
- **Find (Cmd/Ctrl+F)** searches message text (variants included), reply labels, scene names and tags, ignoring case and accents. An item counts once (its text before its tags). Typing only counts matches; Enter / Shift+Enter (or ↑ ↓) select and centre the next / previous one, so the canvas doesn't jump while typing. Esc closes. Finding never edits.
- **F** fits the whole story, with the same margins as opening a story and the Fit view button.
- **Error boundary** around the editor (not the start screen): "Something went wrong. Your work is saved in Versions." with Try again, Copy details (message, stack, component stack, page, browser, time) and Back to the start screen. It also saves at once. The sources live in the store outside React, so autosave and versions keep working.
- **Empty states:** a canvas without scenes ("No scenes yet" with New scene…), no characters, no endings (with what to do next), and Play without scenes (Start disabled). Notes, story facts, versions and problems already had theirs.
- **Performance (3,000-line generated story, 188 scenes):** parse + analyse + validate + card views 18 ms; layout 35 ms in Node; open to first card 0.7 s in the browser; pan, zoom and dragging a card hold 60 fps; typing shows within a frame. Undo/redo of a text edit took ~320 ms to paint in the production build; now ~95 ms, after three changes:
  - unchanged cards and links keep their previous objects (`deepEqual`, `src/view/equal.ts`), so React skips them and React Flow doesn't re-measure them;
  - link labels use a portal that finds React Flow's label layer once, instead of `EdgeLabelRenderer`, which queries the DOM on every canvas change once per labelled link;
  - each "+" gap's menu options are cached per story state instead of recomputed on every store change.
  The benchmarks are in `tests/view/bench.test.ts` (enforced locally, reported on CI like the others).
- **Writer guide screenshots** are part of the guide, so they are committed (`docs/guide/`), unlike report screenshots. They were taken from the Anna test story.

## Stage 13: Intro

- **Numbered stage 13, not 12:** stage 12 (Deploy and polish) was already done when the intro was asked for as "Stage 12 — Intro".
- **Line breaks: Enter commits.** The game's `IntroScreen.tsx` renders the text as `<p>{screen.text}</p>` with no `white-space` rule, so a `\n` shows as a space. The editor turns typed or pasted line breaks into spaces, and Enter (like Esc or leaving the field) commits.
- **`Sources.intro` is `string | null`;** `null` means the file isn't there. Patches to a `null` intro create the file; nothing in the editor deletes it. Auto-save never writes `null`: after undoing the screen that created the file, the file stays on disk (and is reloaded on the next open). Missing characters/endings files are still created on first save; a missing intro.json isn't (INTRO003 asks for a screen instead).
- **A blank intro.json counts as missing** (INTRO003, quick fix replaces it), like blank characters/endings files.
- **Ops address screens by position, not id,** because ids can be duplicated (INTRO001) and the writer never sees them. Ids never change when screens move: moves swap entry text, separators stay.
- **New screens start with empty text** (INTRO002 until the writer types). The INTRO003 quick fix makes such a screen too, and opens the Intro panel on it.
- **Adding to an empty `"screens": []`** follows the root object's style; with no screen to copy, a multi-line file gets one screen per line (the game's own style), a one-line file stays on one line.
- **Whitespace-only text is INTRO002,** although the game's schema only rejects `""`: the game would show a blank screen. Documented next to the mirrored schema in `src/format/files.ts`.
- **An empty id is INTRO001** ("has no id", quick fix "Give it a new id"), since the game's schema requires a non-empty id.
- **INTRO003's message is always "The game needs at least one intro screen."** (missing file or no screens); the problem row shows `intro.json`, and the panel's empty state explains the intro.
- **INTRO004 lists every unknown field once** (top level and screens), on the line of the first; "Remove them" removes all of them in one undo step.
- **Problem locations got an optional `screen` index;** clicking an intro problem opens the sidebar and focuses that card (or the empty state's button).
- **Restoring a version recorded before stage 13** (no `intro` in it) keeps the current intro, so restoring never removes intro.json. Those versions read as `intro: null`, and their hash stays the same (`hashSources` only adds an intro part when there is one), so the first auto-save after upgrading doesn't record a duplicate.
- **External changes:** as for the other files, a save only checks the files it writes; the window-focus check covers intro.json too. A deleted intro.json reloads as `null`.
- **Play "the beginning"** starts the same scene the old default did (the first unlocked character's root) and shows the intro over the chat while the story runs underneath, as in the game. The intro view covers the whole panel below its header, like the ending card. Enter also advances (like Space and →). The fade uses `INTRO_FADE_MS = 600` in `contract.ts`, the game's `timings.intro.fadeOutMs`.
- **Preview** in the Intro panel opens Play at "the beginning" and always shows the intro, even with "Skip intro" ticked.
- **Deleting a screen shows a toast:** "Intro screen deleted." or, for the last one, "The game needs at least one intro screen."
- **`fixtures/broken/expected-problems.txt` gained `INTRO003 intro:1`:** the fixture has no intro.json, which the game now needs. The fixture files are unchanged.
- **`# intro` / `# intro_end` are reserved by the game for a future branching Ink intro and currently ignored by the engine. The editor treats them as ordinary tags.**
