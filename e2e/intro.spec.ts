import { expect, test, type Page } from '@playwright/test';
import { diskRead, openFixture } from './helpers';

const line = (id: string, text: string) =>
  `    { "id": ${JSON.stringify(id)}, "text": ${JSON.stringify(text)} }`;
const S1 = 'It started this morning. Nobody had a name for it yet.';
const S3 = "You've been staring at yours for an hour, not calling anyone.";
const S4 = 'Then it buzzes.';

const cards = (page: Page) => page.getByTestId('intro-screen');

test('edit, reorder, add and undo in the Intro panel; intro.json changes only there', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  const panel = page.getByTestId('intro-panel');
  await expect(cards(page)).toHaveCount(4);
  const inkBefore = await diskRead(page, 'anna', 'story.ink');

  // Edit screen 2 (Enter commits).
  await cards(page).nth(1).getByTestId('intro-screen-text').click();
  const input = panel.getByTestId('intro-text');
  await input.fill('Noon. The streets are empty.');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(cards(page).nth(1)).toContainText('Noon. The streets are empty.');

  // Move screen 4 to the top with Alt+↑ (focus follows the card).
  await cards(page).nth(3).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+ArrowUp');
  await expect(cards(page).nth(0)).toContainText(S4);
  await expect(cards(page).nth(0)).toBeFocused();

  // Add a screen: it opens for editing; leave it, then undo once.
  await panel.getByTestId('intro-add').click();
  await expect(cards(page)).toHaveCount(5);
  await expect(panel.getByTestId('intro-text')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cards(page)).toHaveCount(4);

  await page.keyboard.press('ControlOrMeta+s');
  await expect
    .poll(() => diskRead(page, 'anna', 'intro.json'))
    .toBe(
      `{\n  "screens": [\n${[
        line('s4', S4),
        line('s1', S1),
        line('s2', 'Noon. The streets are empty.'),
        line('s3', S3),
      ].join(',\n')}\n  ]\n}\n`,
    );
  expect(await diskRead(page, 'anna', 'story.ink')).toBe(inkBefore);
});

test('play from the beginning: the intro screens, one click each, then the chat', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await page.getByTestId('play-toggle').click();
  await expect(page.getByTestId('play-start')).toHaveValue(':beginning');
  await page.getByTestId('play-start-button').click();
  const intro = page.getByTestId('play-intro');
  await expect(intro).toBeVisible();
  await expect(intro).toContainText(
    'In the game, the story starts running while the intro is shown.',
  );
  const texts = [S1, 'By noon the streets were empty.', S3, S4];
  for (const [i, text] of texts.entries()) {
    await expect(page.getByTestId('play-intro-text')).toContainText(text);
    await expect(page.getByTestId('play-intro-count')).toHaveText(`${i + 1} / 4`);
    if (i === 1) {
      // Editor extra: back, then on again.
      await page.getByTestId('play-intro-back').click();
      await expect(page.getByTestId('play-intro-count')).toHaveText('1 / 4');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('play-intro-count')).toHaveText('2 / 4');
    }
    await page.getByTestId('play-intro-screen').click();
  }
  await expect(intro).toHaveCount(0);
  await expect(page.getByTestId('play-bubble').first()).toBeVisible();
  await expect(page.getByTestId('play-choice').first()).toBeVisible();
});

test('"Skip intro" is remembered; starting from a scene never shows the intro', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await page.getByTestId('play-toggle').click();
  await page.getByTestId('play-skip-intro').check();
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-bubble').first()).toBeVisible();
  await expect(page.getByTestId('play-intro')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('card').first()).toBeVisible();
  await page.getByTestId('play-toggle').click();
  await expect(page.getByTestId('play-skip-intro')).toBeChecked();
  await page.getByTestId('play-skip-intro').uncheck();
  await page.getByTestId('play-start').selectOption('start');
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-bubble').first()).toBeVisible();
  await expect(page.getByTestId('play-intro')).toHaveCount(0);
});

test('Preview in the Intro panel plays the intro', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await page.getByTestId('intro-preview').click();
  await expect(page.getByTestId('play-intro-text')).toHaveText('Day one.');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('play-intro-text')).toHaveText('Your phone lights up.');
});

test('no intro.json: INTRO003, the empty state, and the quick fix creates the file', async ({
  page,
}) => {
  await openFixture(page, 'broken');
  await expect(page.getByTestId('intro-empty')).toContainText(
    'The game needs an intro: a few fullscreen lines the player taps through before the chat opens.',
  );
  const problem = page.locator('[data-testid="problem"][data-rule="INTRO003"]');
  await expect(problem).toContainText('The game needs at least one intro screen.');
  await problem.getByRole('button', { name: 'Add intro screen' }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator('[data-rule="INTRO002"]')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+s');
  await expect
    .poll(() => diskRead(page, 'broken', 'intro.json'))
    .toBe('{\n  "screens": [\n    { "id": "s1", "text": "" }\n  ]\n}\n');

  // Deleting the last screen explains why the game needs one.
  await cards(page).first().focus();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('intro-empty')).toBeVisible();
  await expect(page.getByText('The game needs at least one intro screen.').first()).toBeVisible();
  await expect(page.locator('[data-rule="INTRO003"]')).toHaveCount(1);
});

test('clicking an intro problem opens the panel on that screen', async ({ page }) => {
  await openFixture(page, 'anna');
  await page.evaluate(() => {
    const st = (
      window as unknown as {
        __storyGraph: { store: { getState(): { dispatch(op: object): boolean } } };
      }
    ).__storyGraph.store.getState();
    st.dispatch({ type: 'setIntroText', index: 2, text: ' ' });
  });
  await page.getByTestId('sidebar').getByTitle('Hide the sidebar').click();
  await page.locator('[data-testid="problem"][data-rule="INTRO002"] .problem-message').click();
  await expect(cards(page).nth(2)).toBeFocused();
});
