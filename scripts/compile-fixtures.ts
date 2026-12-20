/**
 * Compiles every `fixtures/**\/story.ink` with the inkjs compiler (in Node) and
 * prints its errors and warnings. Exits with code 1 if any fixture has errors.
 *
 *   npx tsx scripts/compile-fixtures.ts [fixturesDir]
 *
 * Only files named `story.ink` are compiled; parser-only fixtures such as
 * `syntax-torture.ink`, and folders with an `expected-problems.txt` (broken on
 * purpose), are skipped.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileInk as compile } from '../src/compiler/compile';

/** Marks a fixture folder that is meant to have problems. */
export const EXPECTED_PROBLEMS = 'expected-problems.txt';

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
  // Fixtures with an expected-problems list are broken on purpose (validation tests).
  return out.filter((f) => !existsSync(join(dirname(f), EXPECTED_PROBLEMS))).sort();
}

export function compileInk(source: string, file: string): CompileResult {
  const { messages } = compile(source);
  const pick = (sev: string) => messages.filter((m) => m.severity === sev).map((m) => m.raw);
  return { file, errors: pick('error'), warnings: pick('warning'), authorMessages: pick('todo') };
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
