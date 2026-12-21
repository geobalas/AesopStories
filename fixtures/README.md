# Fixtures

Test inputs. **Never edit these to make a test pass.** If you need a new case, add a new fixture.

| Fixture | Compiles? | Purpose |
|---|---|---|
| `anna/` | yes | Real single-character story (~300 lines): hub loop, visit variants, conditional diverts, cycles, timed busy, endings. No layout block, so opening and saving must not add one. `intro.json` (stage 13): the game's four intro screens (`s1`–`s4`), 2-space, one screen per line. |
| `two-characters/` | yes | Two lanes. Roots via `@root` (anna) and `<id>_start` (marek). Unlock edge, cross-lane divert (`marek_hide → anna_relief`), every message tag (`delay`, `typing`, `logout`, untimed `busy` + `free`, `kill`, `checkpoint` with colons), and an existing layout block. `intro.json` (stage 13): two screens, so the fixture validates with zero errors. |
| `syntax-torture.ink` | **no** | Parser stress test: INCLUDE, CONST, LIST, EXTERNAL, block comments, TODO, tabs, odd spacing in tags, escapes, glue, nested sequences, labelled and nested choices, gathers with content and labels, stitches, multi-branch blocks with an empty `else`, threads, tunnels, functions, knot params, a broken knot with unbalanced braces, Unicode, a non-layout trailing comment, and a layout block with an orphan `@pos` and an unknown `@` line. Must round-trip byte-for-byte and never throw. |
| `notes/` | yes | Stage 10. Starts with a story notes block (with an empty note line, a line starting with `//`, `*/ { # -> END` and Unicode), followed by an ordinary comment, a VAR and one scene. |
| `broken/` | no | Created in stage 5. Triggers every validation rule, and comes with an `expected-problems.txt`. It has no `intro.json`, so it also raises INTRO003 (the other intro rules are covered by stories generated in the tests). |

The tests also derive variants from every fixture: CRLF line endings, a UTF-8 BOM, no final newline, and tabs instead of spaces.
