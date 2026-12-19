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
