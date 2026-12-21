import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { diskRead, openFixture } from './helpers';

const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');

const START = [
  'Hello?',
  'Is anyone there?',
  "Please. I've been messaging everyone in my contacts for an hour.",
  'Oh thank god.',
  "Sorry. I'm shaking. You're the first person who's answered.",
  "I'm Anna.",
  "I'm stuck in the supermarket on Linden Street.",
  'I came in for bread this morning. Just bread. Then people started screaming outside and the manager pulled the shutters down.',
  "There were five of us in here. The others ran out the back an hour later. I didn't go.",
  "I don't know if that was smart or stupid.",
  'Thank you. I needed someone to say that.',
  'My brother Tomas is a nurse at the hospital. He sent me a photo of his terrible coffee this morning.',
  "That's the last thing I've heard from him.",
  "He's tougher than me. He has to be okay.",
  "There's one more thing.",
  'The manager is still here. His name tag says Gary.',
  'He got bitten on the arm when he was closing the shutter. He sat down by the checkouts and he just stopped breathing.',
  "That was about two hours ago. He hasn't moved since.",
  "I keep looking over to check. I can't stop looking.",
  "I'm not going anywhere near him. Don't worry.",
  'Okay.',
  "I'm really glad you're here. Please don't go anywhere, okay?",
  'I need to figure out what to do before it gets dark.',
];

const ink = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __storyGraph: { store: { getState(): { sources: { ink: string } } } };
        }
      ).__storyGraph.store.getState().sources.ink,
  );

/** Opens the Play panel. These tests are about the chat, so the intro is skipped. */
async function openPlay(page: Page) {
  await page.getByTestId('play-toggle').click();
  await expect(page.getByTestId('play-panel')).toBeVisible();
  await skipIntro(page);
}

async function skipIntro(page: Page) {
  const box = page.getByTestId('play-skip-intro');
  if (await box.count()) await box.check();
}

test('play anna choosing the first reply each time until a set of replies repeats', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await openPlay(page);
  await expect(page.getByTestId('play-start')).toHaveValue(':beginning');
  await page.getByTestId('play-start-button').click();

  const seen = new Set<string>();
  for (let round = 0; round < 60; round++) {
    const choices = page.getByTestId('play-choice');
    await expect(
      choices.first().or(page.getByTestId('play-ended')).or(page.getByTestId('play-ending')),
    ).toBeVisible();
    if ((await choices.count()) === 0) break;
    const key = (await choices.allTextContents()).join('|');
    if (seen.has(key)) break;
    seen.add(key);
    if (round === 0) await expect(page.locator('[data-scene="start"].card.playing')).toHaveCount(1);
    await choices.first().click();
  }
  expect(seen.size).toBeGreaterThan(5);
  // Choosing the first reply each time reaches the school.
  await expect(page.getByTestId('play-ending')).toContainText('The School on the Hill');

  const bubbles = page.getByTestId('play-bubble');
  const text = (knot: string) =>
    bubbles
      .and(page.locator(`[data-knot="${knot}"]`))
      .locator('.play-text')
      .allTextContents();
  expect(await text('start')).toEqual(START);
  expect(await text('hub')).toEqual(['So what do I do?']);
  // Replies the player tapped are shown on their side.
  await expect(page.getByTestId('play-reply').first()).toHaveText("I'm here. Are you okay?");

  // Playing doesn't touch the story or its saved state.
  expect(await ink(page)).toBe(ANNA);
  expect(await diskRead(page, 'anna', 'story.ink')).toBe(ANNA);
  await expect(page.getByTestId('save-status')).toHaveText('Saved');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('start from a scene with a story fact set, waits are skipped', async ({ page }) => {
  await openFixture(page, 'anna');
  await openPlay(page);
  await page.getByTestId('play-start').selectOption('j_event');
  await page.getByText('Story facts at the start').click();
  await page.getByTestId('play-fact-barricade_spot').fill('front');
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-choice').first()).toBeVisible();
  const log = page.getByTestId('play-log');
  await expect(log).toContainText("Anyway. I've got the shelves at the front.");
  await expect(log).not.toContainText("Anyway. I've got the storage room door.");
  await expect(page.getByTestId('play-system').first()).toContainText('Anna is busy: resting');
  await expect(page.getByTestId('play-wait').first()).toHaveText('⏱ 20m (busy) (skipped)');
  await expect(page.locator('[data-scene="j_event"].card.playing')).toHaveCount(1);
  // Rows follow each other in the chat: none overlaps the one before it.
  const overlaps = await page.getByTestId('play-log').evaluate((log) => {
    const boxes = [...log.children].map((c) => c.getBoundingClientRect());
    return boxes.slice(1).filter((b, i) => b.top < boxes[i]!.bottom - 1).length;
  });
  expect(overlaps).toBe(0);

  // Restart with the default fact: the other branch.
  await page.getByTestId('play-fact-barricade_spot').fill('none');
  await page.getByTestId('play-start-button').click();
  await expect(log).toContainText("Anyway. I've got the storage room door.");
  expect(await ink(page)).toBe(ANNA);
});

test('an ending shows as a card, and Restart plays again', async ({ page }) => {
  await openFixture(page, 'anna');
  await openPlay(page);
  await page.getByTestId('play-start').selectOption('end_school');
  await page.getByTestId('play-start-button').click();
  const card = page.getByTestId('play-ending');
  await expect(card).toContainText('The School on the Hill');
  await expect(card).toContainText("She's safe. For tonight.");
  await card.getByRole('button', { name: 'Back to the chat' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('play-log')).toContainText("Don't disappear on me, okay?");
  await page.getByRole('button', { name: 'Ending: The School on the Hill' }).click();
  await card.getByRole('button', { name: 'Restart' }).click();
  await expect(page.getByTestId('play-bubble').first()).toHaveText(/I'm going\./);
});

test('jump to scene, P toggles the panel, and closing clears the highlight', async ({ page }) => {
  await openFixture(page, 'anna');
  await page.locator('.canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('p');
  await expect(page.getByTestId('play-panel')).toBeVisible();
  await expect(page.getByTestId('inspector')).toHaveCount(0);
  await skipIntro(page);
  await page.getByTestId('play-start-button').click();
  await page.getByTestId('play-choice').first().click();
  const bubble = page.getByTestId('play-bubble').first();
  await bubble.hover();
  await bubble.getByRole('button', { name: 'Jump to scene start' }).click();
  await expect(page.locator('[data-scene="start"].card.selected')).toHaveCount(1);
  await page.getByRole('button', { name: 'Close the preview' }).click();
  await expect(page.getByTestId('play-panel')).toHaveCount(0);
  await expect(page.locator('.card.playing')).toHaveCount(0);
});

test('a story that does not compile says why instead of playing', async ({ page }) => {
  await openFixture(page, 'broken');
  await openPlay(page);
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-compile-errors')).toContainText(
    'The story can’t be played until these are fixed',
  );
});

test('two contacts get their own threads', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await openPlay(page);
  await page.getByTestId('play-start').selectOption('marek_start');
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-bubble').first()).toContainText(
    "You're the one Anna told me about.",
  );
  await expect(page.getByTestId('play-tab')).toHaveCount(0);
  // Play until Anna writes too; then there are two tabs.
  for (let i = 0; i < 20 && (await page.getByTestId('play-tab').count()) < 2; i++) {
    const choice = page.getByTestId('play-choice').first();
    await expect(choice.or(page.getByTestId('play-ending'))).toBeVisible();
    if (!(await choice.isVisible())) break;
    await choice.click();
  }
  await expect(page.getByTestId('play-tab')).toHaveText(['Marek', 'Anna']);
  await expect(page.getByTestId('play-ending')).toContainText('Together');
});

test('real time waits can be skipped', async ({ page }) => {
  await openFixture(page, 'anna');
  await openPlay(page);
  await page.getByTestId('play-start').selectOption('j_event');
  await page.getByTestId('play-speed').selectOption('real');
  await page.getByTestId('play-start-button').click();
  const skip = page.getByRole('button', { name: /Waiting 20m \(busy\)… Skip/ });
  await expect(skip).toBeVisible();
  await expect(page.getByTestId('play-choice')).toHaveCount(0);
  await skip.click();
  await expect(page.getByTestId('play-wait').first()).toHaveText('⏱ 20m (busy)');
  await expect(page.getByTestId('play-choice').first()).toBeVisible();
  await expect(page.getByTestId('play-log')).toContainText('What do I do??');
});

test('a status added below a message plays right after that message', async ({ page }) => {
  await openFixture(page, 'anna');
  const plus = page.locator('[data-scene="start"]').getByTestId('insert-plus').nth(1);
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Status: busy' }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __storyGraph: { store: { getState(): { sources: { ink: string } } } };
            }
          ).__storyGraph.store.getState().sources.ink,
      ),
    )
    .toContain('Hello? # from:anna # busy:anna:busy\nIs anyone there?');
  await openPlay(page);
  await page.getByTestId('play-start-button').click();
  await expect(page.getByTestId('play-choice').first()).toBeVisible();
  const text = await page.getByTestId('play-log').innerText();
  const hello = text.indexOf('Hello?');
  const busy = text.indexOf('Anna is busy: busy');
  const next = text.indexOf('Is anyone there?');
  expect(hello).toBeGreaterThanOrEqual(0);
  expect(busy).toBeGreaterThan(hello);
  expect(next).toBeGreaterThan(busy);
});
