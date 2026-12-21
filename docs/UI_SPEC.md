# UI spec

The audience is a writer working for hours at a time, so the UI should be calm and readable and stay out of her way. Desktop only (min 1280×720). Light and dark themes follow the OS setting.

## 1. Start screen

- **Continue "<folder>"**: the most recent story. It shows the last-edited time, and one click re-grants folder access.
- **Open story folder…** (Chromium) / **Open files…** (fallback; drag and drop also works)
- **New story…**: pick an empty folder, enter the story title and the first character's name and color. The app creates the starter files.
- **Recent stories**: the 5 newest, then "Show all N" (with a "Find a story" box past 10); each has "Rename" and "Forget". The newest (the Continue button) can be renamed too. Opening files that were opened in this browser before asks: continue that copy, or open a new copy (named "story (2)", …).
- If the browser has unsaved work newer than the files on disk: a banner "Restore unsaved work from <time>?"
- In non-Chromium browsers: a single short note explaining that saving goes to the browser, and that Download hands over the files.

## 2. Main layout

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Story title ▾  │ Saved 14:32 │ ↶ ↷ │ ▶ Play │ ⚠ 3 │ Versions │ Tidy up │ ⋯ │  top bar
├────────┬───────────────────────────────────────────────────┬─────────────┤
│Notes   │                                                   │ Inspector   │
│Chars   │              canvas (lanes of scene cards)        │ (selected   │
│Endings │                                                   │  item form) │
│Intro   │                                                   │             │
│Facts   │                                                   │             │
├────────┴───────────────────────────────────────────────────┴─────────────┤
│ Problems (collapsible)                                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

- The left sidebar, inspector and problems panel can each be collapsed, and their state is remembered.
- The canvas has zoom (wheel / pinch), pan (space+drag or middle-drag), a minimap (toggle), "Fit view", and "Find" (Cmd/Ctrl+F searches message and reply text, scene names and tags; Enter cycles through the results).

## 3. Lanes

Each character gets a horizontal band with a header: avatar dot in their color, name, and "starts here → <root scene>". Bands are stacked in `characters.json` order, with an "Unassigned" band last (only shown when it isn't empty). Cards can be dragged anywhere. A card's lane comes from its content (CLAUDE.md §7.2), not from where it's dropped, so a card dropped into another band keeps its color edge and sits where it was put.

## 4. Scene card anatomy

Fixed width 280 px. From top to bottom:

1. **Header:** scene name (monospace), a root flag if it's a lane root, a "↻ n variants" badge when the opening line is a cycle, and a ⋯ menu (Rename, Duplicate, Edit as Ink, Delete, Set as start of <character>).
2. **Incoming wait** (only when the first message has a delay): shown on the incoming edges, not in the card.
3. **Body:** items in source order:
   - **Message bubble:** left-aligned, tinted with the sender's color at 18% opacity, plus a 3 px left border in the full color. A small sender name appears when the sender differs from the previous bubble. Tag chips for non-wait tags (unlock, kill, ending, checkpoint…) sit under the bubble.
   - **Wait rows** (see INK_FORMAT §2.3): a thin centred row with an icon and the duration.
   - **Reply bubble:** right-aligned, accent-colored, with a source handle on the right edge. Choices that "disappear after use" (`*`) show a small "1×" marker. A condition chip ("if weapon is none") sits above the bubble. If the reply has an inline reply body, it expands into a small fork lane under the bubble that holds those messages.
   - **Weave fork:** consecutive replies whose bodies rejoin at a gather render as side-by-side mini-lanes (two or three columns, otherwise stacked) that meet at a "rejoin" line.
   - **Condition block:** a bordered group with a tab strip. Tabs are the branch conditions ("if body is in loading bay" / "otherwise"). Visit variants show as "1st visit" / "later". The selected tab is a view setting per block and is remembered.
   - **Story fact change:** a small purple chip "set weapon → cleaver".
   - **Divert row:** "→ scene" (solid edge) or "⇢ scene if …" (dashed edge). It has a handle. A back-edge shows as a "↩ scene" chip that is clickable (it jumps to the scene).
   - **End row:** a red chip "■ Ending: <ending title>".
   - **Raw block:** a grey monospace block showing the Ink text, read-only on the card, with "Edit as Ink" in the inspector.
4. **Hover "+" affordance:** hovering between any two items shows a thin "+" line. Clicking it opens an insert menu: Message, Reply, Wait, Condition, Set story fact, Go to scene, Ending, Status (busy/free/unlock/kill). A status goes on the message directly above the "+" (the game applies it after that message); where there is no message directly above, the status items are disabled.

Cards with problems get a small severity dot in the header. Hovering the dot lists the problems.

## 5. Edges

- Solid grey for an unconditional route, dashed amber for a conditional one (with the label at the midpoint, truncated to 24 characters, full text on hover).
- Dashed in the target character's color for a cross-lane edge or an unlock edge.
- The selected item's edges are highlighted, and other edges dim to 30%.
- **Rewiring:** drag from a reply's or divert's handle:
  - drop on a card → set the target;
  - drop on empty canvas → a "New scene" popover opens with the name field focused (auto-slug from the reply text). Enter creates the scene at the drop point and wires it;
  - drop on nothing / press Esc → cancel.
- Selecting an edge and pressing Delete clears that divert. This is undoable, and the reply remains.

## 6. Inspector

Shows a form for the selected thing. Edits apply as you type (debounced 300 ms; one undo step per field focus).

- **Message:** sender (dropdown with color dots and "+ New character"), text (auto-growing textarea; Enter creates a new message below with the same sender, Shift+Enter is not allowed because messages are single lines, Backspace on empty deletes the message and focuses the previous one), **Wait before** (duration field + presets 10s/1m/5m/10m/1h), **Typing time** (optional), **After this message**: none / busy for <duration> (reason field) / busy until freed (reason) / goes offline, **Also**: unlock contact, free contact, kill contact, checkpoint, anchor. Unknown tags are listed as editable raw text.
- **Story fact change** (`~` line): which fact, and its new value. For number facts, also **Change**: "Set to a value" (`~ x = 3`), "Increase by" (`~ x += 2`) or "Decrease by" (`~ x -= 2`); cards read "set x → 3", "increase x by 2", "decrease x by 2".
- **Reply:** label text, "Disappears after use" toggle, **Shown only if** (condition builder: story fact + operator + value rows joined by and/or, plus "Advanced" raw expression and visit-count conditions "has seen scene X"), **Goes to** (scene picker with search, "Ends the story", or "Ends: <ending>" for each ending), **Inline reply** (list of messages shown before going on).
- **Scene:** name (rename updates all references; shows "used by N replies/diverts"), lane root toggle per character, "Edit as Ink" button.
- **Condition block:** branches list (reorder, add, remove, edit condition), "Convert to 1st visit / later".
- **Story fact (set):** fact picker, value field (typed by the fact's default: true/false toggle, number, or text).
- **Raw Ink editor:** CodeMirror with Ink highlighting over the whole scene's text. Shows parse diagnostics live and compile errors after 500 ms. **Apply** replaces the scene text and **Cancel** reverts. If the result changes the scene name, the editor warns that references won't be updated automatically.
- **Nothing selected:** story summary (scenes, messages, words, characters, endings, intro screens, problem counts) and view settings (back-edges as chips/arrows, show logic chips, compact cards).

## 7. Left sidebar

**Notes** (stage 10) sit at the top of the sidebar: the first few lines of the story notes and an *Open notes* button, which opens a large plain-text editor over the canvas (Esc closes it). Notes are saved as comments at the top of `story.ink` (docs/PLAN.md, stage 10).

- **Characters:** list with color dot, name, id, "starts unlocked" toggle, message count. Add / edit (id auto-slug from name, editable until referenced, then "Change id…" updates references) / drag to reorder lanes / delete (blocked while referenced, with a list of uses). Choose a color from a palette of 12 plus a custom hex.
- **Endings:** list with title. The editor has fields for id, title and body (multi-line; paragraphs separated by blank lines). "Used by" shows the scenes that reference it, and "Add ending here" inserts it into the selected scene.
- **Intro** (stage 13): the fullscreen lines the game shows, one per tap, before the chat opens (`intro.json`). An ordered list of numbered screen cards (1, 2, 3…) showing the text; ids are never shown. Click a card to edit its text in an auto-growing textarea; Enter, Esc or leaving the field commits (there are no line breaks: the game shows each screen as one paragraph). Typing is one undo step per focus. Reorder by dragging, or with Alt+↑/↓ while a card is focused. A "+" between cards and "+ Add screen" at the end add a screen, which opens for editing. The card's ⋯ menu adds a screen above/below, moves it, or deletes it; Delete/Backspace on a focused card (not editing) deletes it too (undoable; deleting the last screen shows the toast "The game needs at least one intro screen."). Missing file or no screens: "The game needs an intro: a few fullscreen lines the player taps through before the chat opens." with an **Add intro screen** button (creates `intro.json` if it's missing). An unreadable file shows why and disables intro editing. **Preview** plays the intro in the Play panel. Clicking an intro problem opens this panel on that screen.
- **Story facts (VARs):** name, default value, type badge. "Read in" / "Changed in" lists link to the items. Add / rename / delete (delete blocked while referenced).

## 8. Problems panel

A list grouped by severity, each row showing an icon, message, scene and line, and quick-fix buttons. Clicking a row selects and centres the item (for `intro.json` problems: opens the Intro panel on that screen). There are filters per severity, and the top-bar badge shows the error+warning count. Compile errors from inkjs show "Ink compiler:" before the message.

## 9. Play panel (preview)

A phone-sized chat preview docked on the right, which replaces the inspector while open.

- **Start from:** "the beginning" (default: the intro screens, then the first unlocked character's root), a character's root, or "this scene" (the selected scene). Only "the beginning" shows the intro. A **Skip intro** checkbox (remembered) starts the beginning without it. Story facts can be pre-set in a small table before starting.
- **Intro view** (as in the game): each screen fills the panel with centred serif text on the chat background; click/tap, Space, Enter or → goes on; there's no way back in the game, and after the last screen the view fades out over 600 ms into the chat. Editor-only extras: a ← button (and the ← key) to go back, a "2 / 4" count, and the footer note "In the game, the story starts running while the intro is shown." (the story is started at the same moment, as in the game).
- Plays with inkjs: messages appear as bubbles per sender (one thread per contact, with tabs when there are several). Waits are shown as "⏱ 5m (skipped)" rows; a "Real time ×1 / ×60 / instant" toggle defaults to instant. Busy, offline, kill and unlock appear as system rows. Reply options show as buttons.
- The currently playing scene is highlighted on the canvas. "Jump to scene" is available on every bubble.
- Endings show the ending's title and body as a full-panel card, with a "Restart" button.
- Runtime errors appear inline in red with the Ink message.

## 10. Versions panel

A drawer listing snapshots grouped by day. Each row shows the time, the reason icon (auto / manual / before restore / before reload), a change summary, and a "Restore" action. "Compare with current" opens a side-by-side text diff of `story.ink` (and of the JSON files if they changed). "Save version…" asks for a name.

## 11. Keyboard shortcuts

| Keys | Action |
|---|---|
| Cmd/Ctrl+S | Save now |
| Cmd/Ctrl+Z / Shift+Cmd/Ctrl+Z | Undo / redo |
| Cmd/Ctrl+F | Find |
| Enter (item selected) | Edit text |
| Esc | Stop editing / clear selection |
| Delete / Backspace (item selected, not editing) | Delete item (undoable); on a focused intro card, delete that screen |
| Alt+↑ / Alt+↓ | Move item up/down (or the focused intro card) |
| Space / → / ← (intro view in Play) | Next / previous intro screen |
| M / R / W | Insert message / reply / wait after the selection |
| N | New scene at the viewport centre |
| P | Toggle play panel |
| F | Fit view |

## 12. Wording and tone

- Use plain words everywhere (CLAUDE.md §7.4), sentence case, and no exclamation marks.
- Error messages say what's wrong and what to do: "This reply goes to “c_bodyy”, which doesn't exist. Create it, or pick another scene."
- Never show stack traces. Unexpected errors show "Something went wrong. Your work is saved in Versions." with a "Copy details" button.
