import { expect, test, type Page } from '@playwright/test';

async function openFixture(page: Page, name: string) {
  await page.goto(`/?fixture=${name}`);
  await expect(page.getByTestId('card').first()).toBeVisible();
}

const card = (page: Page, scene: string) =>
  page.locator(`[data-testid=card][data-scene="${scene}"]`);

test('anna: one card per scene, and the hub card has five reply bubbles', async ({ page }) => {
  await openFixture(page, 'anna');
  await expect(page.getByTestId('card')).toHaveCount(28);
  await expect(card(page, 'hub').getByTestId('reply')).toHaveCount(5);
  await expect(page.getByTestId('lane')).toHaveCount(1);
});

test('condition tabs switch content', async ({ page }) => {
  await openFixture(page, 'anna');
  // Centre the card so its tabs are big enough to click.
  await page.evaluate(() =>
    (
      window as unknown as {
        __storyGraph: { store: { getState(): { select(x: object, c: boolean): void } } };
      }
    ).__storyGraph.store
      .getState()
      .select({ knot: 'a_barricade' }, true),
  );
  await page.waitForTimeout(500);
  const scene = card(page, 'a_barricade');
  await expect(scene.getByText('Okay. Yes. That makes sense.')).toBeVisible();
  await scene.getByRole('tab', { name: 'later' }).click();
  await expect(scene.getByText('Back to the barricade plan then.')).toBeVisible();
  await expect(scene.getByText('Okay. Yes. That makes sense.')).toHaveCount(0);
  await scene.getByRole('tab', { name: '1st visit' }).click();
  await expect(scene.getByText('Okay. Yes. That makes sense.')).toBeVisible();
});

test('back-edges: chips centre the target; arrows mode draws them', async ({ page }) => {
  await openFixture(page, 'anna');
  const edges = page.locator('.react-flow__edge');
  await expect(edges).toHaveCount(42);
  await card(page, 'roof_down').getByRole('button', { name: '↩ hub' }).click();
  await expect(card(page, 'hub')).toHaveClass(/flash/);
  await page.getByText('View', { exact: true }).click();
  await page.getByRole('button', { name: 'Arrows' }).click();
  await expect(edges).toHaveCount(49);
  await expect(card(page, 'roof_down').getByRole('button', { name: '↩ hub' })).toHaveCount(0);
});

test('two-characters: two lanes with their roots', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await expect(page.getByTestId('card')).toHaveCount(8);
  await expect(page.getByTestId('lane')).toHaveCount(2);
  await expect(page.getByTestId('lane').first()).toContainText('starts here → start');
  await expect(page.getByTestId('lane').nth(1)).toContainText('starts here → marek_start');
});
