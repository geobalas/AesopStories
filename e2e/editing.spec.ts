import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');
const ink = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __storyGraph: { store: { getState(): { sources: { ink: string } } } };
        }
      ).__storyGraph.store.getState().sources.ink,
  );

async function focusCard(page: Page, scene: string) {
  await page.evaluate((s) => {
    const st = (
      window as unknown as {
        __storyGraph: { store: { getState(): { select(x: object, c: boolean): void } } };
      }
    ).__storyGraph.store.getState();
    st.select({ knot: s }, true);
  }, scene);
  await page.waitForTimeout(500);
}

test('edit a message, add a 5m wait, undo twice, redo once', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'start');
  const msg = page.locator('[data-scene="start"] [data-testid=message]').nth(1);
  await msg.locator('.text').dblclick();
  const editor = page.getByTestId('inline-editor');
  await editor.fill('Is anybody out there?');
  await editor.press('Escape');
  await expect.poll(() => ink(page)).toContain('Is anybody out there? # from:anna\n');

  await page
    .getByTestId('wait-before')
    .locator('../..')
    .getByRole('button', { name: '5m' })
    .click();
  await expect.poll(() => ink(page)).toContain('Is anybody out there? # from:anna # delay:5m\n');

  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => ink(page)).toBe(ANNA);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect
    .poll(() => ink(page))
    .toBe(ANNA.replace('Is anyone there? # from:anna\n', 'Is anybody out there? # from:anna\n'));
});

test('Enter after a message types new messages from the same sender', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'start');
  await page
    .locator('[data-scene="start"] [data-testid=message]')
    .first()
    .locator('.text')
    .dblclick();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  for (const t of ['One', 'Two', 'Three']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
  await expect
    .poll(() => ink(page))
    .toBe(
      ANNA.replace(
        'Hello? # from:anna\n',
        'Hello? # from:anna\nOne # from:anna\nTwo # from:anna\nThree # from:anna\n',
      ),
    );
});

test('keys move and delete the selected message; the insert menu adds a status', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'start');
  const card = page.locator('[data-scene="start"]');
  await card.locator('[data-testid=message]').first().click();
  await page.keyboard.press('Alt+ArrowDown');
  await expect
    .poll(() => ink(page))
    .toContain('Is anyone there? # from:anna\nHello? # from:anna\n');
  await page.keyboard.press('Delete');
  await expect.poll(() => ink(page)).not.toContain('Hello? # from:anna');
  const plus = card.getByTestId('insert-plus').first();
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Status: busy' }).click();
  await expect.poll(() => ink(page)).toContain('=== start ===\n# busy:anna:busy\nIs anyone there?');
  await expect(page.getByTestId('tags-inspector')).toBeVisible();
});

test('compact cards keep problem dots, and a clicked problem shows its item', async ({ page }) => {
  await openFixture(page, 'broken');
  await page.getByText('View', { exact: true }).click();
  await page.locator('details').getByLabel('Compact cards').check();
  await page.getByText('View', { exact: true }).click(); // close the menu
  await expect(page.locator('.card.compact').first()).toBeVisible();
  await expect(page.locator('[data-scene="sam_start"] [data-testid=problem-dot]')).toHaveClass(
    /sev-error/,
  );
  await page.locator('[data-testid=problem][data-rule=FLOW001]').click();
  const reply = page.locator('[data-scene="sam_start"] [data-testid=reply]', {
    hasText: 'Somewhere new',
  });
  await expect(reply).toHaveCSS('outline-style', 'solid');
  await expect(reply).toBeInViewport();
});
