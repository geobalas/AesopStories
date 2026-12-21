import { expect, test } from '@playwright/test';

test('recent stories: the newest few, then all of them with a search', async ({ page }) => {
  await page.goto('/?storage=memory');
  await page.waitForFunction(() => '__storyGraph' in window);
  await page.evaluate(async () => {
    const { session } = (
      window as unknown as {
        __storyGraph: {
          session: {
            env: { recents: { touch(e: object): Promise<unknown> } };
          };
        };
      }
    ).__storyGraph;
    for (let i = 1; i <= 14; i++) {
      await session.env.recents.touch({
        key: `old-${i}`,
        name: `Story ${i}`,
        kind: 'memory',
        lastOpened: Date.now() - (20 - i) * 86_400_000,
      });
    }
  });
  // Re-show the start screen so it reads the list again.
  await page.getByRole('button', { name: 'anna' }).click();
  await page.getByTitle('Back to the start screen').click();

  const recent = page.getByTestId('recent');
  await expect(page.getByRole('button', { name: /Continue “anna”/ })).toBeVisible();
  await expect(recent.getByRole('listitem')).toHaveCount(5);
  await expect(recent.getByRole('listitem').first()).toContainText('Story 14');
  await recent.getByRole('button', { name: 'Show all 14' }).click();
  await expect(recent.getByRole('listitem')).toHaveCount(14);
  await expect(recent.getByRole('listitem').last()).toContainText('Story 1');
  await recent.getByLabel('Find a story').fill('story 1');
  await expect(recent.getByRole('listitem')).toHaveCount(6); // 1, 10–14
  await recent.getByLabel('Find a story').fill('nothing');
  await expect(recent).toContainText('No story matches “nothing”.');
  await recent.getByRole('button', { name: 'Show fewer' }).click();
  await expect(recent.getByRole('listitem')).toHaveCount(5);
});

test('browser-only stories: opening the same files again asks; stories can be renamed', async ({
  page,
}) => {
  const files = [
    'fixtures/two-characters/story.ink',
    'fixtures/two-characters/characters.json',
    'fixtures/two-characters/endings.json',
  ];
  const back = () => page.getByTitle('Back to the start screen').click();
  const title = page.getByRole('banner').getByRole('heading', { level: 1 });
  await page.goto('/?storage=fallback');
  await page.getByTestId('open-files').setInputFiles(files);
  await expect(title).toHaveText('story');
  await back();

  // Same files again: continue that copy, or open a new one.
  await page.getByTestId('open-files').setInputFiles(files);
  const ask = page.getByRole('alertdialog', { name: 'Opened before' });
  await expect(ask).toContainText('You already have “story” in this browser');
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toHaveCount(0);
  await page.getByTestId('open-files').setInputFiles(files);
  await ask.getByRole('button', { name: 'Continue that one' }).click();
  await expect(title).toHaveText('story');
  await back();
  await expect(page.getByTestId('recent')).toHaveCount(0); // still one story
  await page.getByTestId('open-files').setInputFiles(files);
  await ask.getByRole('button', { name: 'Open as a new copy' }).click();
  await expect(title).toHaveText('story (2)');
  await back();

  // Rename the older copy from the list, and the newest from under Continue.
  const recent = page.getByTestId('recent');
  await expect(recent.getByRole('listitem')).toHaveCount(1);
  await recent.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel('Story name').fill('Night shift');
  await page.getByLabel('Story name').press('Enter');
  await expect(recent.getByRole('listitem')).toContainText('Night shift');
  await page.getByRole('button', { name: 'Rename “story (2)”' }).click();
  await page.getByLabel('Story name').fill('Escape test');
  await page.getByLabel('Story name').press('Escape');
  await expect(page.getByRole('button', { name: /Continue “story \(2\)”/ })).toBeVisible();
  await page.getByRole('button', { name: 'Rename “story (2)”' }).click();
  await page.getByLabel('Story name').fill('Day shift');
  await page.getByLabel('Story name').blur();
  await expect(page.getByRole('button', { name: /Continue “Day shift”/ })).toBeVisible();

  // The names stay after a reload, and the story opens under its new name.
  await page.reload();
  await expect(recent.getByRole('listitem')).toContainText('Night shift');
  await page.getByRole('button', { name: /Continue “Day shift”/ }).click();
  await expect(title).toHaveText('Day shift');
});
