/**
 * Compiles every `fixtures/**\/story.ink` with the inkjs compiler (in Node) and
 * prints its errors and warnings. Exits with code 1 if any fixture has errors.
 *
 *   npx tsx scripts/compile-fixtures.ts [fixturesDir]
 *
 * Only files named `story.ink` are compiled; parser-only fixtures such as
 * `syntax-torture.ink` are skipped on purpose.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// See docs/DECISIONS.md: `inkjs/full` is the entry point that includes the compiler.
import { Compiler, CompilerOptions } from 'inkjs/full';

export interface CompileResult {
  file: string;
  errors: string[];
  warnings: string[];
  authorMessages: string[];
}

export function findStoryFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findStoryFiles(full));
    else if (entry.isFile() && entry.name === 'story.ink') out.push(full);
  }
  return out.sort();
}

export function compileInk(source: string, file: string): CompileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const authorMessages: string[] = [];
  // ErrorType: 0 = Author, 1 = Warning, 2 = Error. With an error handler set,
  // the compiler reports every problem through it instead of only throwing.
  const handler = (message: string, type: number) => {
    if (type === 2) errors.push(message);
    else if (type === 1) warnings.push(message);
    else authorMessages.push(message);
  };
  // sourceFilename stays null: setting it makes the compiler try to resolve the
  // file through a FileHandler, which a single in-memory source doesn't need.
  const options = new CompilerOptions(null, [], false, handler, null);
  try {
    new Compiler(source, options).Compile();
  } catch (e) {
    // "Compilation failed." is thrown after errors were already reported.
    if (errors.length === 0) errors.push(`Compiler threw: ${(e as Error).message}`);
  }
  return { file, errors, warnings, authorMessages };
}

function main(argv: string[]): number {
  const root = resolve(argv[0] ?? 'fixtures');
  const files = findStoryFiles(root);
  if (files.length === 0) {
    console.error(`No story.ink files found under ${root}`);
    return 1;
  }
  let failed = 0;
  for (const file of files) {
    const name = relative(process.cwd(), file);
    const result = compileInk(readFileSync(file, 'utf8'), name);
    const status = result.errors.length > 0 ? 'FAIL' : 'ok  ';
    console.log(
      `${status} ${name}  (${result.errors.length} errors, ${result.warnings.length} warnings)`,
    );
    for (const m of result.errors) console.log(`    error:   ${m}`);
    for (const m of result.warnings) console.log(`    warning: ${m}`);
    for (const m of result.authorMessages) console.log(`    todo:    ${m}`);
    if (result.errors.length > 0) failed++;
  }
  console.log(`\n${files.length - failed}/${files.length} compiled without errors.`);
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
