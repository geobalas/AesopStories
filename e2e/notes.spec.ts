import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { diskRead, openFixture } from './helpers';

const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');
const H = '// ═══ story-graph · notes ═══';
const status = (page: Page) => page.getByTestId('save-status');

test('type notes: saved at the top of story.ink, one undo step, Esc closes', async ({ page }) => {
  await openFixture(page, 'anna');
  const panel = page.getByTestId('notes-panel');
  await expect(panel).toContainText('The game doesn’t see them');
  await page.getByTestId('open-notes').click();
  const text = page.getByTestId('notes-text');
  await expect(text).toBeFocused();
  await text.pressSequentially('Anna is 24.');
  await page.waitForTimeout(600); // the first part is applied while typing continues
  await text.press('Enter');
  await text.press('Enter');
  await text.pressSequentially('Act 1: the shutters come down. // not code');
  await expect
    .poll(() => diskRead(page, 'anna', 'story.ink'), { timeout: 5000 })
    .toBe(`${H}\n// Anna is 24.\n//\n// Act 1: the shutters come down. // not code\n\n${ANNA}`);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('notes-editor')).toHaveCount(0);
  await expect(page.getByTestId('notes-preview')).toContainText('Anna is 24.');
  // Notes aren't on the canvas.
  await expect(page.getByTestId('card').filter({ hasText: 'Anna is 24.' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => diskRead(page, 'anna', 'story.ink'), { timeout: 5000 }).toBe(ANNA);
  await expect(page.getByTestId('notes-preview')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.getByTestId('notes-preview')).toContainText('Act 1');
});

test('existing notes show in the sidebar, and clearing them removes the block', async ({
  page,
}) => {
  await openFixture(page, 'notes');
  const original = (await diskRead(page, 'notes', 'story.ink'))!;
  await expect(page.getByTestId('notes-preview')).toContainText('Sam is 31');
  await page.getByTestId('open-notes').click();
  await expect(page.getByTestId('notes-text')).toHaveValue(/^Sam is 31.*\n\nAct 1/);
  await page.getByTestId('notes-text').fill('');
  await page.getByTestId('notes-close').click();
  await expect
    .poll(() => diskRead(page, 'notes', 'story.ink'), { timeout: 5000 })
    .toBe(original.slice(original.indexOf('// An ordinary comment')));
});

test('notes come back after a reload (saved in this browser)', async ({ page }) => {
  await page.goto('/?storage=fallback');
  await page
    .getByTestId('open-files')
    .setInputFiles([
      'fixtures/two-characters/story.ink',
      'fixtures/two-characters/characters.json',
      'fixtures/two-characters/endings.json',
    ]);
  await expect(page.getByTestId('card')).toHaveCount(8);
  await page.getByTestId('open-notes').click();
  await page.getByTestId('notes-text').pressSequentially('Marek is Anna’s cousin.');
  await page.keyboard.press('Escape');
  await expect(status(page)).toHaveText('Saved in this browser', { timeout: 5000 });

  await page.reload();
  await page.getByRole('button', { name: /Continue “story”/ }).click();
  await expect(page.getByTestId('card')).toHaveCount(8);
  await expect(page.getByTestId('notes-preview')).toHaveText('Marek is Anna’s cousin.');
  await page.getByTestId('open-notes').click();
  await expect(page.getByTestId('notes-text')).toHaveValue('Marek is Anna’s cousin.');
});
