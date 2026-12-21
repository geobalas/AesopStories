import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { changedLines, diskRead, diskWrite, dragCard, failWrites, openFixture } from './helpers';

const TWO = readFileSync('fixtures/two-characters/story.ink', 'utf8');
const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');
const status = (page: import('@playwright/test').Page) => page.getByTestId('save-status');

test('open → save with no edits leaves the files byte-identical', async ({ page }) => {
  await openFixture(page, 'anna');
  await page.keyboard.press('ControlOrMeta+s');
  await page.waitForTimeout(300);
  expect(await diskRead(page, 'anna', 'story.ink')).toBe(ANNA);
  await expect(status(page)).toHaveText(/^Saved/);
});

test('moving cards: the first move appends the block, the next changes one line; undo/redo', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await dragCard(page, 'hub', 60, 40);
  await expect(status(page)).toHaveText('Unsaved changes');
  await expect(status(page)).toHaveText(/^Saved/, { timeout: 5000 });
  const first = (await diskRead(page, 'anna', 'story.ink'))!;
  expect(first.startsWith(ANNA)).toBe(true);
  expect(first.slice(ANNA.length)).toMatch(
    /^\n\/\/ ═══ story-graph · editor layout · safe to delete ═══\n\/\/ @layout v1\n/,
  );
  expect(first.match(/^\/\/ @pos /gm)).toHaveLength(28);

  await dragCard(page, 'a_storage', -40, 30);
  await expect(status(page)).toHaveText(/^Saved/, { timeout: 5000 });
  await expect.poll(() => diskRead(page, 'anna', 'story.ink')).not.toBe(first);
  const second = (await diskRead(page, 'anna', 'story.ink'))!;
  const diff = changedLines(first, second);
  expect(diff.removed).toHaveLength(1);
  expect(diff.added).toHaveLength(1);
  expect(diff.removed[0]).toMatch(/^\/\/ @pos a_storage /);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => diskRead(page, 'anna', 'story.ink'), { timeout: 5000 }).toBe(first);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => diskRead(page, 'anna', 'story.ink'), { timeout: 5000 }).toBe(second);
});

test('outside change with unsaved edits: banner, Compare, Keep mine', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await diskWrite(page, 'two-characters', 'story.ink', TWO + '// theirs\n');
  await dragCard(page, 'marek_run', 40, 20);
  const banner = page.getByTestId('conflict-banner');
  await expect(banner).toContainText('story.ink was changed outside the editor.', {
    timeout: 5000,
  });
  await expect(status(page)).toHaveText('Paused — file changed on disk');
  await banner.getByRole('button', { name: 'Compare' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('On disk (theirs)');
  await expect(dialog.locator('tr.del, tr.change, tr.add').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await banner.getByRole('button', { name: 'Keep mine' }).click();
  await expect(banner).toHaveCount(0);
  await expect(status(page)).toHaveText(/^Saved/);
  const ink = (await diskRead(page, 'two-characters', 'story.ink'))!;
  expect(ink).not.toContain('// theirs');
  expect(ink).toMatch(/\/\/ @pos marek_run /);
});

test('outside change with unsaved edits: Load theirs keeps my work in versions', async ({
  page,
}) => {
  await openFixture(page, 'two-characters');
  await diskWrite(page, 'two-characters', 'story.ink', TWO + '// theirs\n');
  await dragCard(page, 'marek_run', 40, 20);
  await page.getByTestId('conflict-banner').getByRole('button', { name: 'Load theirs' }).click();
  await expect(page.getByTestId('conflict-banner')).toHaveCount(0);
  await page.getByRole('button', { name: 'Versions' }).click();
  await expect(page.getByTestId('version').first()).toContainText('Before reload');
  expect(await diskRead(page, 'two-characters', 'story.ink')).toBe(TWO + '// theirs\n');
});

test('outside change without edits reloads on focus with a toast', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await diskWrite(
    page,
    'two-characters',
    'story.ink',
    TWO.replace('=== marek_run ===', '=== marek_flee ==='),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByTestId('toast')).toContainText('story.ink changed outside the editor');
  await expect(page.locator('[data-scene="marek_flee"]')).toBeVisible();
});

test('versions: restore an older version, then restore "before restore"', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await dragCard(page, 'marek_run', 50, 0);
  await expect(status(page)).toHaveText(/^Saved/, { timeout: 5000 });
  const v1 = (await diskRead(page, 'two-characters', 'story.ink'))!;
  await dragCard(page, 'marek_run', 50, 0);
  await expect
    .poll(() => diskRead(page, 'two-characters', 'story.ink'), { timeout: 5000 })
    .not.toBe(v1);
  await expect(status(page)).toHaveText(/^Saved/, { timeout: 5000 });
  const v2 = (await diskRead(page, 'two-characters', 'story.ink'))!;

  await page.getByRole('button', { name: 'Versions' }).click();
  const rows = page.getByTestId('version');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('scenes moved');
  await rows.nth(1).getByRole('button', { name: 'Restore' }).click();
  await expect
    .poll(() => diskRead(page, 'two-characters', 'story.ink'), { timeout: 5000 })
    .toBe(v1);
  const beforeRestore = rows.filter({ hasText: 'Before restore' });
  await expect(beforeRestore).toHaveCount(1);
  await beforeRestore.getByRole('button', { name: 'Restore' }).click();
  await expect
    .poll(() => diskRead(page, 'two-characters', 'story.ink'), { timeout: 5000 })
    .toBe(v2);

  await page.getByRole('button', { name: 'Save version…' }).click();
  await page.getByLabel('Version name').fill('Before the twist');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(rows.first()).toContainText('Before the twist');
});

test('write failure: retrying status, then unsaved work is offered after a reload', async ({
  page,
}) => {
  await openFixture(page, 'two-characters');
  await failWrites(page, -1);
  await dragCard(page, 'marek_run', 50, 0);
  await expect(status(page)).toHaveText('Not saved — retrying', { timeout: 5000 });
  await page.reload(); // the memory disk starts fresh, the browser versions remain
  await expect(page.getByTestId('restore-banner')).toContainText('Restore unsaved work from');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect
    .poll(() => diskRead(page, 'two-characters', 'story.ink'), { timeout: 5000 })
    .toMatch(/@pos marek_run/);
});

test('tidy up rewrites positions and can be undone', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await page.getByRole('button', { name: 'Tidy up' }).click();
  await expect
    .poll(
      async () =>
        (await diskRead(page, 'two-characters', 'story.ink'))!.match(/^\/\/ @pos /gm)?.length,
      {
        timeout: 5000,
      },
    )
    .toBe(8);
  const ink = (await diskRead(page, 'two-characters', 'story.ink'))!;
  expect(ink).not.toContain('// @pos start 0 40');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect
    .poll(() => diskRead(page, 'two-characters', 'story.ink'), { timeout: 5000 })
    .toBe(TWO);
});

test('new story creates the starter files', async ({ page }) => {
  await page.goto('/?storage=memory');
  await page.getByRole('button', { name: 'New story…' }).click();
  await page.getByLabel('Story title').fill('Night Shift');
  await page.getByLabel("First character's name").fill('Sam');
  await page.getByRole('button', { name: 'Create story' }).click();
  await expect(page.locator('[data-scene="sam_start"]')).toBeVisible();
  expect(await diskRead(page, 'Night Shift', 'characters.json')).toContain('"id": "sam"');
  expect(await diskRead(page, 'Night Shift', 'intro.json')).toBe(
    '{\n  "screens": [\n    { "id": "s1", "text": "Write the first intro line here." }\n  ]\n}\n',
  );
  await expect(page.locator('[data-testid="problem"][data-rule="INTRO005"]')).toHaveCount(1);
  await page
    .getByRole('button', { name: 'Back to the start screen' })
    .or(page.getByTitle('Back to the start screen'))
    .click();
  await expect(page.getByRole('button', { name: /Continue “Night Shift”/ })).toBeVisible();
});

test('fallback: open files, saved in this browser, download', async ({ page }) => {
  await page.goto('/?storage=fallback');
  await page
    .getByTestId('open-files')
    .setInputFiles([
      'fixtures/two-characters/story.ink',
      'fixtures/two-characters/characters.json',
      'fixtures/two-characters/endings.json',
    ]);
  await expect(page.getByTestId('card')).toHaveCount(8);
  await expect(status(page)).toHaveText('Saved in this browser');
  await dragCard(page, 'marek_run', 40, 0);
  await expect(status(page)).toHaveText('Unsaved changes');
  await expect(status(page)).toHaveText('Saved in this browser', { timeout: 5000 });
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Download' }).click();
  await expect
    .poll(() => downloads.sort())
    .toEqual(['characters.json', 'endings.json', 'story.ink']);

  await page.reload();
  await page.getByRole('button', { name: /Continue “story”/ }).click();
  await expect(page.getByTestId('card')).toHaveCount(8);
});

test('folder adapter reads, writes and stats real files (origin private file system)', async ({
  page,
}) => {
  await page.goto('/?storage=memory');
  const result = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(`t${Date.now()}`, { create: true });
    const fh = await dir.getFileHandle('Chapter.ink', { create: true });
    const w = await fh.createWritable();
    await w.write('=== a ===\n');
    await w.close();
    // Served by the Vite dev server; the paths are strings so TypeScript doesn't resolve them.
    const fsPath = '/src/storage/fsAccess.ts';
    const readPath = '/src/storage/read.ts';
    const fs = (await import(
      /* @vite-ignore */ fsPath
    )) as typeof import('../src/storage/fsAccess');
    const { readStory } = (await import(
      /* @vite-ignore */ readPath
    )) as typeof import('../src/storage/read');
    const folder = await fs.FsFolder.open(
      dir as unknown as import('../src/storage/fsAccess').DirHandle,
      'k',
    );
    const read = await readStory(folder);
    const t = await folder.write('characters', '[]\n');
    const back = await folder.readFile('characters');
    await folder.write('intro', '{"screens":[]}\n');
    return {
      files: folder.files,
      ink: read.sources.ink,
      missing: read.meta.characters,
      intro: read.sources.intro,
      introBack: (await folder.readFile('intro'))?.text,
      stat: (await folder.stat('characters')) === t,
      back: back?.text,
      names: (await fs.listFileNames(folder.handle)).sort(),
    };
  });
  expect(result).toEqual({
    files: {
      ink: 'Chapter.ink',
      characters: 'characters.json',
      endings: 'endings.json',
      intro: 'intro.json',
    },
    ink: '=== a ===\n',
    missing: null,
    intro: null,
    introBack: '{"screens":[]}\n',
    stat: true,
    back: '[]\n',
    names: ['Chapter.ink', 'characters.json', 'intro.json'],
  });
});
