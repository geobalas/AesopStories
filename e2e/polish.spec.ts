import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

type Hook = {
  __storyGraph: {
    store: {
      getState(): Record<string, unknown> & {
        replaceSources(s: object, label: string): void;
        sources: { ink: string };
      };
      setState(s: object): void;
    };
  };
};

const ink = (page: Page) =>
  page.evaluate(() => (window as unknown as Hook).__storyGraph.store.getState().sources.ink);

test('find: Cmd/Ctrl+F, Enter and Shift+Enter go through the results, Esc closes', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await page.locator('.canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+f');
  const box = page.getByRole('searchbox', { name: 'Find' });
  await expect(box).toBeFocused();
  await box.fill('gary');
  const count = page.getByTestId('find-count');
  await expect(count).toHaveText(/^\d+ found$/);
  const total = Number((await count.textContent())!.split(' ')[0]);
  expect(total).toBeGreaterThan(3);
  await box.press('Enter');
  await expect(count).toHaveText(`1 of ${total}`);
  const cst = await page.evaluate(
    () =>
      (
        (window as unknown as Hook).__storyGraph.store.getState().selection as {
          cstId: number;
        }
      ).cstId,
  );
  const selected = page.locator(`.card [data-cst~="${cst}"]`).first();
  await expect(selected).toContainText(/gary/i);
  await expect(selected).toHaveCSS('outline-style', 'solid');
  await expect(selected).toBeInViewport();
  await box.press('Enter');
  await expect(count).toHaveText(`2 of ${total}`);
  await box.press('Shift+Enter');
  await box.press('Shift+Enter');
  await expect(count).toHaveText(`${total} of ${total}`);

  // Scene names count too.
  await box.fill('after_barricade');
  await box.press('Enter');
  await expect(page.locator('[data-scene="after_barricade"].card.selected')).toHaveCount(1);
  await expect(page.getByTestId('find-bar')).toContainText('Scene in after_barricade');
  await box.fill('zzzz');
  await expect(count).toHaveText('No results');
  await box.press('Escape');
  await expect(page.getByTestId('find-bar')).toHaveCount(0);
  // Finding never edits the story.
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('F fits the whole story on screen', async ({ page }) => {
  await openFixture(page, 'anna');
  const viewport = page.locator('.react-flow__viewport');
  const fitted = await viewport.getAttribute('style');
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await expect(viewport).not.toHaveAttribute('style', fitted!);
  await page.locator('.canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('f');
  await expect(viewport).toHaveAttribute('style', fitted!);
});

test('an unexpected error says the work is saved, without a stack trace', async ({ page }) => {
  await openFixture(page, 'anna');
  await page.evaluate(() => {
    const { store } = (window as unknown as Hook).__storyGraph;
    const d = store.getState().derived as Record<string, unknown>;
    (window as unknown as { saved: unknown }).saved = d;
    store.setState({ derived: { ...d, view: undefined } });
  });
  const crash = page.getByTestId('crash');
  await expect(crash).toContainText('Something went wrong. Your work is saved in Versions.');
  await expect(crash).not.toContainText(/at \w+ \(|TypeError|\.tsx/);
  await expect(crash.getByRole('button', { name: 'Copy details' })).toBeVisible();
  // Once whatever broke is gone, "Try again" brings the story back.
  await page.evaluate(() => {
    const { store } = (window as unknown as Hook).__storyGraph;
    store.setState({ derived: (window as unknown as { saved: unknown }).saved });
  });
  await crash.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('card').first()).toBeVisible();
});

test('a story without scenes, characters or endings says what to do', async ({ page }) => {
  await openFixture(page, 'anna');
  await page.evaluate(() =>
    (window as unknown as Hook).__storyGraph.store
      .getState()
      .replaceSources({ ink: '', characters: '[]\n', endings: '{}\n' }, 'Empty'),
  );
  await expect(page.getByTestId('canvas-empty')).toContainText('No scenes yet');
  await expect(page.getByTestId('characters-panel')).toContainText('No characters yet.');
  await expect(page.getByText('No endings yet. Add one below')).toBeVisible();
  await page.getByTestId('play-toggle').click();
  await expect(page.getByTestId('play-empty')).toBeVisible();
  await expect(page.getByTestId('play-start-button')).toBeDisabled();
  await page.getByTestId('play-toggle').click();

  await page.getByTestId('canvas-empty').getByRole('button', { name: 'New scene…' }).click();
  const popover = page.getByTestId('new-scene');
  await popover.getByRole('textbox').fill('first');
  await popover.getByRole('textbox').press('Enter');
  await expect.poll(() => ink(page)).toContain('=== first ===');
  await expect(page.getByTestId('canvas-empty')).toHaveCount(0);
});
