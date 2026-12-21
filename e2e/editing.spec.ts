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
  // A status happens after a message: none at the top of the scene.
  const top = card.getByTestId('insert-plus').first();
  await top.hover();
  await top.click();
  await expect(page.getByRole('menuitem', { name: 'Status: busy' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('.canvas').click({ position: { x: 5, y: 5 } });
  // Below a message, it goes on that message's line.
  const plus = card.getByTestId('insert-plus').nth(1);
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Status: busy' }).click();
  await expect
    .poll(() => ink(page))
    .toContain('=== start ===\nIs anyone there? # from:anna # busy:anna:busy\nPlease.');
  // The message's "After this message" can give it a duration and a reason.
  await page.getByTestId('after-mode').selectOption('timed');
  await expect.poll(() => ink(page)).toContain('# from:anna # busy:anna:busy:5m\n');
  await page.getByTestId('busy-reason').fill('checking');
  await page.getByTestId('busy-reason').blur();
  await expect.poll(() => ink(page)).toContain('# from:anna # busy:anna:checking:5m\n');
  await page.getByTestId('after-mode').selectOption('untimed');
  await expect.poll(() => ink(page)).toContain('# from:anna # busy:anna:checking\nPlease.');
});

test('no "+" after a line that ends the story', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'end_school');
  const card = page.locator('[data-scene="end_school"]');
  await expect(card.locator('.insert-gap').last()).toHaveClass(/disabled/);
  await expect(card.locator('.insert-gap:not(.disabled)')).not.toHaveCount(0);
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

test('an open insert menu sits above the other "+" buttons, which stay hidden', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'start');
  const plus = page.locator('[data-scene="start"] .insert-gap:not(.disabled) .insert-plus');
  await plus.first().click({ force: true });
  const items = page.locator('.insert-menu button');
  for (let j = 0; j < (await items.count()); j++) {
    await items.nth(j).hover();
    const onTop = await items.nth(j).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    });
    expect(onTop).toBe(true);
  }
  await expect(page.locator('.insert-gap:not(.open) .insert-plus').nth(1)).toHaveCSS(
    'pointer-events',
    'none',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('.insert-gap:not(.open) .insert-plus')].filter(
            (b) => getComputedStyle(b).opacity !== '0',
          ).length,
      ),
    )
    .toBe(0);
});
