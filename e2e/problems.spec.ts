import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { diskRead, diskWrite, dragCard, openFixture } from './helpers';

const TWO = readFileSync('fixtures/two-characters/story.ink', 'utf8');

test('broken: every problem is listed, with the badge count and card dots', async ({ page }) => {
  await openFixture(page, 'broken');
  const rows = page.getByTestId('problem');
  await expect(rows).toHaveCount(24); // rules + compiler (fixtures/broken/expected-problems.txt)
  await expect(page.getByTestId('problems-badge')).toHaveText('⚠ 19');
  await expect(rows.filter({ hasText: 'Ink compiler:' })).toHaveCount(3);
  await expect(page.locator('[data-scene="lonely"] [data-testid=problem-dot]')).toHaveClass(
    /sev-warning/,
  );
  await expect(page.locator('[data-scene="sam_start"] [data-testid=problem-dot]')).toHaveClass(
    /sev-error/,
  );

  await page.getByTestId('problems').getByRole('button', { name: /notes/ }).click(); // hide infos
  await expect(rows).toHaveCount(19);
});

test('clicking a problem selects and centres the item', async ({ page }) => {
  await openFixture(page, 'broken');
  await page.locator('[data-testid=problem][data-rule=FLOW001]').click();
  const reply = page.locator('[data-scene="sam_start"] [data-testid=reply]', {
    hasText: 'Somewhere new',
  });
  await expect(reply).toHaveCSS('outline-style', 'solid');
  await expect(reply).toBeInViewport();
});

test('a problem inside a hidden condition tab opens that tab', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await diskWrite(
    page,
    'two-characters',
    'story.ink',
    TWO.replace("I'm back. Sorry. # from:anna", 'Who is this? # from:zed'),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const scene = page.locator('[data-scene="anna_wait"]');
  await expect(scene.getByText('Did Marek message you yet?')).toBeVisible();
  await page.locator('[data-testid=problem][data-rule=TAG002]').click();
  await expect(scene.getByText('Who is this?')).toBeVisible();
  await expect(scene.getByRole('tab', { name: 'otherwise' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('quick fix: remove an orphaned layout entry', async ({ page }) => {
  await openFixture(page, 'broken');
  const lay = page.locator('[data-testid=problem][data-rule=LAY001]');
  await lay.getByRole('button', { name: 'Remove' }).click();
  await expect(lay).toHaveCount(0);
  await expect
    .poll(() => diskRead(page, 'broken', 'story.ink'), { timeout: 5000 })
    .not.toContain('removed_scene');
});

test('a story with compile errors still saves', async ({ page }) => {
  await openFixture(page, 'broken');
  await expect(
    page.getByTestId('problem').filter({ hasText: 'Ink compiler:' }).first(),
  ).toBeVisible();
  await dragCard(page, 'lonely', 40, 20);
  await expect
    .poll(() => diskRead(page, 'broken', 'story.ink'), { timeout: 5000 })
    .toMatch(/@pos lonely /);
  await expect(page.getByTestId('save-status')).toHaveText(/^Saved/);
});

test('the problems panel collapses and remembers it', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await expect(page.getByText('No problems found.')).toBeVisible();
  await expect(page.getByTestId('problems-badge')).toHaveText('✓');
  await page.getByRole('button', { name: /Problems/ }).click();
  await expect(page.getByText('No problems found.')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('card').first()).toBeVisible();
  await expect(page.getByText('No problems found.')).toHaveCount(0);
});
