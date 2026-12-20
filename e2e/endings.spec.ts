import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

interface Store {
  getState(): {
    sources: { ink: string };
    dispatch(op: object): boolean;
    select(sel: object, centre?: boolean): void;
  };
}
const ink = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __storyGraph: { store: Store } }).__storyGraph.store.getState()
        .sources.ink,
  );

async function focusCard(page: Page, scene: string) {
  await page.evaluate((s) => {
    (window as unknown as { __storyGraph: { store: Store } }).__storyGraph.store
      .getState()
      .select({ knot: s }, true);
  }, scene);
  await page.waitForTimeout(500);
}

/** Adds a scene `pc` whose one reply ends the story without an ending. */
async function addScene(page: Page) {
  await page.evaluate(() => {
    const st = (
      window as unknown as { __storyGraph: { store: Store } }
    ).__storyGraph.store.getState();
    st.dispatch({ type: 'createScene', name: 'pc', after: 'start' });
  });
  await page.evaluate(() => {
    const st = (
      window as unknown as { __storyGraph: { store: Store } }
    ).__storyGraph.store.getState();
    st.dispatch({
      type: 'replaceSceneText',
      name: 'pc',
      text: '=== pc ===\nWho is this? # from:anna\n* [I will not say.]\n    I see. # from:anna\n    -> END\n',
    });
  });
}

const menuItems = (page: Page) => page.locator('.insert-menu [role=menuitem]');

test('the "+" below a reply that ends the story offers its ending', async ({ page }) => {
  await openFixture(page, 'anna');
  await addScene(page);
  await focusCard(page, 'pc');
  const card = page.locator('[data-scene="pc"]');
  const plus = card.getByTestId('insert-plus').last();
  await plus.click({ force: true });
  await expect(menuItems(page)).toHaveText(['Reply', 'Rejoin point', 'Ending…']);
  await page.getByRole('menuitem', { name: 'Ending…' }).click();
  await page.getByTestId('ending-list').getByRole('menuitem', { name: 'The Hospital' }).click();
  await expect
    .poll(() => ink(page))
    .toContain('* [I will not say.]\n    I see. # from:anna\n    # ending:hospital\n    -> END\n');
  await expect(card.locator('.item.end')).toHaveText('■ Ending: The Hospital');
  // Named now: the menu no longer offers it.
  await card.getByTestId('insert-plus').last().click({ force: true });
  await expect(menuItems(page)).toHaveText(['Reply', 'Rejoin point']);
});

test('"Goes to" offers the endings, and going elsewhere drops the ending', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  await page.locator('[data-scene="hub"] [data-testid=reply]').first().click();
  const target = page.getByTestId('reply-target');
  await target.selectOption({ label: 'Ends: The Roof' });
  await expect
    .poll(() => ink(page))
    .toContain(
      '+ [Stay there. Barricade yourself in, you have food.]\n    # ending:roof_trapped\n    -> END\n',
    );
  await expect(page.getByTestId('reply-inspector')).toBeVisible();
  await expect(target.locator('option:checked')).toHaveText('Ends: The Roof');

  await target.selectOption({ label: 'Ends: The Hospital' });
  await expect
    .poll(() => ink(page))
    .toContain('you have food.]\n    # ending:hospital\n    -> END\n');

  await target.selectOption('a_barricade');
  await expect
    .poll(() => ink(page))
    .toContain('+ [Stay there. Barricade yourself in, you have food.]\n    -> a_barricade\n');
  expect(await ink(page)).not.toContain('you have food.]\n    # ending');
});
