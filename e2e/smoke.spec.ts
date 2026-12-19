import { expect, test } from '@playwright/test';

test('app shell loads and shows "Story Graph"', async ({ page }) => {
  await page.goto('/?storage=memory');
  await expect(page.getByRole('heading', { name: 'Story Graph' })).toBeVisible();
  await expect(page).toHaveTitle('Story Graph');
});
