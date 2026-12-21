# Ink format reference

This document defines two things:

1. **The game contract** (§1–2): the tags and conventions the game engine understands. It is implemented as data in `src/format/contract.ts`.
2. **The Ink subset the parser models** (§3–5): which lines and inline constructs become structured nodes, and which become `Raw`.

§6 covers how the editor writes new Ink, and §7 lists known edge cases.

---

## 1. Files

| File | Shape | Notes |
|---|---|---|
| `story.ink` | Ink source | The engine compiles it with inkjs at build time |
| `characters.json` | `[{ "id": string, "name": string, "avatarColor": "#RRGGBB", "startsUnlocked": boolean }]` | `id` is `[a-z0-9_]+` and unique. Array order = lane order |
| `endings.json` | `{ "<ending_id>": { "title": string, "body": string } }` | `body` may contain `\n\n` paragraphs |
| `intro.json` | `{ "screens": [{ "id": string, "text": string }] }` | **Required by the game**, which validates it at startup and won't start if it fails: at least one screen, no empty text, unique non-empty ids. The game strips any other fields. `text` is shown as one paragraph (no line breaks). Ids (`s1`, `s2`, …) are never shown. The editor's rules mirror the game's `src/engine/schemas/intro.ts` |

Other files in the story folder are ignored and never modified.

## 2. Tags

Tags follow content on the same physical line, each starting with `#`:

```
Give me a few minutes. # from:anna # busy:anna:searching-aisles:5m
```

- **Tag text** is everything after `#` up to the next `#` or the end of the line, trimmed. Arguments are split on `:`. In `busy`, the third argument is the reason and the optional fourth is a duration.
- A **tag-only line** (a line that holds only tags, e.g. `# ending:school`) attaches to the next content Ink outputs. The model represents it as a `tagline` item.
- **Status tags take effect after the message on their line** (`busy`, `free`, `unlock`, `kill`, `logout`; `afterMessage` in `contract.ts`). So a status on a line of its own between two messages happens after the *second* one. The editor always writes a status on the message it follows; TAG008 flags status lines that a message follows.
- Tags on a choice line belong to the choice. The game ignores them, and the editor keeps them as they are.
- `\#` is an escaped hash and is part of the text, not a tag.

### 2.1 Tag registry (`TAG_SPECS`)

| Tag | Args | Applies to | Meaning |
|---|---|---|---|
| `from` | `contactId` | message | **Required on every message line.** Who sends it |
| `delay` | `duration` | message | Wait before delivering. The sender shows as busy during the wait |
| `typing` | `duration` | message | Overrides how long the typing indicator shows |
| `logout` | — | message | Sender goes offline. Their next message waits a longer randomised time |
| `unlock` | `contactId` | any | Adds the contact to the player's list |
| `busy` | `contactId`, `reason` | any | Busy until a later `free` |
| `busy` | `contactId`, `reason`, `duration` | any | Busy, auto-released after `duration` |
| `free` | `contactId` | any | Available again |
| `kill` | `contactId` | any | Dead (terminal) |
| `ending` | `endingId` | any | Shows a fullscreen ending. Must be a key in `endings.json` |
| `intro` / `intro_end` | — | any | Reserved for a future branching intro in Ink; ignored by the engine and by this editor's intro feature |
| `checkpoint` | `id`, `label?` | any | Debug save-state snapshot. `label` may contain colons (rest of the tag) |
| `anchor` | `id`, `label?` | any | Debug jump point. Same as above |

`reason` must not contain `:`. Writers hyphenate (`checking-storage`); it's author-facing only.

Each spec in code looks like this:

```ts
{ name: 'busy', variants: [
    { args: ['contact', 'reason'] },
    { args: ['contact', 'reason', 'duration'] } ],
  appliesTo: 'any', ui: { label: 'Busy', icon: 'clock-pause', group: 'status' } }
```

The validator, the inspector forms and the card chips are all generated from `TAG_SPECS`. To add a tag, you add one entry.

### 2.2 Durations

`^(\d+)(ms|s|m|h)$`, for example `30s`, `10m`, `8h`, `500ms`. Zero is allowed, and nothing else (no decimals, spaces or compound values like `1h30m`). Shown in the UI as `30s`, `10m`, `1h`, and so on.

### 2.3 How waits appear on cards

- `delay:d` on a message gives a wait row **above** that message: "⏱ d".
- `busy:c:r:d` on a message gives a wait row **below** that message: "⏸ d · r". This is the "Okay, give me a minute" pattern, where the wait happens after she says it.
- An untimed `busy:c:r` gives "⏸ busy · r (until freed)", and `free:c` gives "▶ free".
- `logout` gives "⏻ offline" below the message.
- If the first message of a scene has a `delay`, the wait is also drawn as a label on the scene's incoming arrows.

---

## 3. Line classification (lexer)

The source is split into physical lines, and each line keeps its terminator. Each line gets exactly one kind, chosen by the first rule that matches its trimmed text. (Block comment state is tracked across lines.)

| # | Kind | Pattern (on trimmed line) |
|---|---|---|
| 1 | `blockComment` | inside `/* … */` (start, middle, end lines) |
| 2 | `blank` | empty |
| 3 | `comment` | starts with `//` (the layout block is detected afterwards, see §5) |
| 4 | `todo` | starts with `TODO:` |
| 5 | `include` | `INCLUDE …` |
| 6 | `var` | `VAR name = value` |
| 7 | `const` | `CONST name = value` |
| 8 | `list` | `LIST …` → kept as raw (not modelled) |
| 9 | `external` | `EXTERNAL …` → raw |
| 10 | `function` | `== function …` / `=== function …` → starts a raw function block that runs until the next knot header |
| 11 | `knot` | `^={2,}\s*(\w+)\s*(\(.*\))?\s*=*\s*$`. Knots with parameters are parsed but marked `hasParams` (body is modelled; the header can't be edited by forms) |
| 12 | `stitch` | `^=\s*(\w+)` |
| 13 | `choice` | `^([*+]\s*)+` (depth = number of `*`/`+` markers) |
| 14 | `gather` | `^(-\s*)+` where the dashes are **not** inside an open `{` block and the line isn't `->…` (depth = number of `-`) |
| 15 | `condBranch` | inside an open multi-line `{` block: `^-\s*(else\s*:|.+:)` |
| 16 | `logic` | starts with `~` |
| 17 | `divert` | starts with `->` (also `->->`, which is a tunnel return and becomes raw) |
| 18 | `thread` | starts with `<-` → raw |
| 19 | `condOpen` | a line whose `{` is not closed on the same line (`{cond:`, `{`, `{x:` …) |
| 20 | `condClose` | the line is `}` (trimmed) while a block is open |
| 21 | `tagOnly` | starts with `#` |
| 22 | `content` | anything else |

**Indentation** has no meaning in Ink. It's recorded only so the editor can write new lines to match.

**Brace tracking:** the lexer counts `{`/`}` outside of string literals and ignores escaped `\{`. A block opened by `condOpen` stays open until the balancing `condClose`. Content lines inside are lexed normally. Choices and gathers inside a conditional block are allowed and nest inside the branch.

**Choice line anatomy:**

```
+ (label) {cond} {cond2} [Label text] trailing text -> target # tag
```

Order is markers → optional `(label)` → zero or more `{conditions}` → text. Text may hold `[bracketed]` parts. The modelled form is **text that is entirely bracketed** (`[…]`), optionally followed by an inline divert and/or tags. Mixed forms (`Hello [there] friend`) are kept with `labelStyle: 'mixed'` and shown verbatim. Inline divert and tags may follow.

**Content line anatomy:**

```
text-with-inline-constructs <> -> divert # tag # tag
```

## 4. CST nodes

| Node | From | Children / fields |
|---|---|---|
| `Document` | file | top-level nodes |
| `Trivia` | blank, comment, blockComment, todo | — |
| `VarDecl` / `ConstDecl` | var / const | name, valueSpan |
| `Include` | include | path |
| `Knot` | knot header + all lines until next knot/function/EOF | header span, name span, body nodes, stitches |
| `Stitch` | stitch header + lines until next stitch/knot | name span, body |
| `ContentLine` | content | `inline: InlineNode[]`, `tags: TagNode[]`, `divert?: DivertNode` |
| `TagLine` | tagOnly | `tags` |
| `Choice` | choice + its body lines (by weave depth) | markers span, sticky, depth, labelName?, conditions[], labelSpan, divert?, tags, body nodes |
| `Gather` | gather | depth, labelName?, optional inline content on the same line (`- Okay. # from:anna` is valid) |
| `LogicLine` | logic | `assign?: {name, op, exprSpan}` for `~ x = …` / `+=` / `-=` / `++` / `--`, else raw code |
| `DivertLine` | divert | target (`knot`, `knot.stitch`, `END`, `DONE`, label) |
| `CondBlock` | condOpen … condClose | `headerCond?` (for `{cond:` form), branches |
| `CondBranch` | condBranch or implicit first branch | condition span (or `else`), body nodes |
| `LayoutBlock` | trailing comment block with the layout header | entries |
| `NotesBlock` | leading comment block with the notes header (§5) | `notes` (decoded text); a leaf |
| `Raw` | anything not modelled, including function blocks, LIST, EXTERNAL, threads, tunnels, malformed lines | text only |

**Weave nesting rule:** while parsing a knot, stitch or branch body, keep a stack of open choices. A choice of depth *d* closes every open choice with depth ≥ *d*. A gather of depth *d* closes every open choice with depth ≥ *d*, and then becomes a sibling at depth *d* − 1's level. Trivia between items belongs to the innermost open container. This keeps spans contiguous.

**The implicit first branch:** in `{cond:\n …\n- else:\n …\n}`, the lines before the first `- …:` form branch 0 with the header condition. In the multi-branch form `{\n- a: …\n- b: …\n}`, the header has no condition and branches start at the first `- …:` line.

### 4.1 Inline nodes (inside ContentLine / Gather / choice text)

| Inline node | Syntax |
|---|---|
| `Text` | plain run |
| `Glue` | `<>` |
| `Interp` | `{name}` where `name` is an identifier or `knot.stitch` |
| `Sequence` | `{a|b|c}` (stopping) · `{&a|b}` (cycle) · `{~a|b}` (shuffle) · `{!a|b}` (once) |
| `InlineCond` | `{expr: a}` or `{expr: a|b}` |
| `InlineDivert` | `-> target` (only as trailing divert on content lines) |
| `InlineRaw` | anything inside `{}` that doesn't match the forms above (nested braces are allowed and kept verbatim) |
| `Tag` | `# …` (after content) |

Sequences and inline conditionals may nest. Parse them recursively, but the UI edits only one level (deeper levels stay `InlineRaw` in the inspector).

A content line made **only** of an inline conditional divert, like `{post_barricade: -> j_event}`, is a **conditional divert** for graph purposes (dashed edge labelled `post_barricade`).

## 5. Layout block

Detection: walk back from the end of the file, skipping blank lines. If the trailing run of comment lines starts with exactly

```
// ═══ story-graph · editor layout · safe to delete ═══
```

then that run (from the header to the last comment line) is the `LayoutBlock`. Entries inside it:

```
// @layout v1
// @root <contactId> <knot>
// @pos <knot> <x:int> <y:int>
// @<anything-else> …        (kept verbatim, ignored)
```

Writing rules are in CLAUDE.md §7.3.

### Notes block

Story notes (free text the writer keeps next to the dialogues) live in a comment block at the **top** of the file:

```
// ═══ story-graph · notes ═══
// Anna is 24, works nights at the supermarket.
//
// Act 1: the outbreak starts while she's on shift.
```

- Detection: the first non-blank line of the file (after a BOM) is exactly the header above. The `NotesBlock` runs from the header to the line before the first line that isn't a `//` comment, or before the layout block if that comes directly after. Anywhere else, the same text is ordinary comment trivia.
- Reading: each line after the header loses its leading whitespace, exactly one `//`, and one following space if there is one. Lines are joined with `\n`.
- Writing: the header, then `// <line>` per note line (`//` for an empty one), each ending with the file's line ending; any line break in the notes becomes the file's line ending. The block is created after a BOM, followed by one blank line (none in an otherwise empty file). Empty notes remove the block and the blank line after it. Editing replaces only the block's span, keeping a missing final newline missing.
- Notes are not part of the story model's graph, layout or validation. Ink treats them as comments.

## 6. Writing new Ink (formatting conventions)

The editor detects these from the file, with defaults in brackets:

- Indent unit: the most common leading-whitespace step inside choice bodies and conditional blocks (4 spaces).
- Line ending: the most common terminator (LF). Final newline is preserved as found.
- Tag separator: ` # ` between content and the first tag and between tags.

Templates (with `I` = indent of the container):

| Thing | Generated text |
|---|---|
| Message | `I<text> # from:<id>` |
| Message + delay | `I<text> # from:<id> # delay:<d>` (tag order: `from` first, then the order in TAG_SPECS) |
| Reply (no body) | `I+ [<label>] -> <target>` (`*` when "Disappears after use" is on. A new reply copies the marker of its sibling replies; with no siblings it's `*`) |
| Conditional reply | `I+ {<cond>} [<label>] -> <target>` |
| Reply with inline reply | `I+ [<label>]` followed by `I    <text> # from:<id>` then `I    -> <target>` |
| Divert | `I-> <target>` |
| Conditional divert | `I{<cond>: -> <target>}` |
| Set variable | `I~ <name> = <value>` |
| Ending | `I# ending:<id>` then `I-> END` |
| New scene | blank line, `=== <name> ===`, then body lines, inserted after the source scene (or at the end of the file if there's no source scene, but always before the layout block) |
| Visit variants | `I{<knot> == 1:` / `I    …` / `I- else:` / `I    …` / `I}` |
| If block | `I{<cond>:` / `I    …` / `I}` |
| Multi-branch | `I{` / `I- <c1>:` / `I    …` / `I- else:` / `I    …` / `I}` |

**Text escaping:** when writing message or label text, escape the characters Ink treats specially: `#` → `\#`, `{`/`}` → `\{`/`\}`, `[`/`]` inside choice labels → `\[`/`\]`, a leading `*`, `+`, `-`, `=`, `~` → prefixed with `\`, `//` → `/\/`, `->` → `-\>`, and `<>` → `<\>`. The inspector shows unescaped text. Round-tripping the escapes is unit-tested.

**Names:** new scene names are slugs: lowercase, `[a-z0-9_]`, must start with a letter, unique (add `_2`, `_3`…). The inspector shows "Scene name" with live slug preview.

**Conditions written by forms** use Ink syntax: `name`, `not name`, `name == "value"`, `name != "value"`, `name > 3`, `knot == 1` (visit count), combined with `and` / `or`. The condition builder produces these, and the "Advanced" field takes any expression text verbatim.

## 7. Edge cases to handle (each needs a test)

- A choice whose divert is on the next line at deeper indentation rather than inline.
- A gather with content on the same line (`- I'm stuck here. # from:anna`).
- A gather with a label (`- (regroup)`) and diverts to labels (`-> regroup`, `-> knot.regroup`).
- `{c_body == 1: …- else: …}` where a branch has zero lines.
- Nested conditional blocks inside choice bodies, and choices inside conditional branches.
- Inline `{has_backpack: A|B} # from:anna`: the tags belong to the whole line.
- A tag-only line between choices.
- Comments at the end of content lines (`Hello # from:anna // note`). In Ink, `//` starts a comment even after tags, so the comment is trivia attached to the line and isn't part of the last tag.
- Knot headers with trailing `===` or none (`== knot`), and extra spaces.
- `-> END` and `-> DONE` inside conditionals.
- A file without a top-level divert, and a file with content before the first knot.
- An empty file. A file containing only the layout block.
- Unicode (emoji, accents, RTL) in text. Offsets are UTF-16 code units, consistent with JS strings.
- CRLF files where the editor inserts lines (must use CRLF).
- Very long lines (10k chars) and very many knots (2,000) for the performance tests.
