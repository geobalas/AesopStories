import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { diskRead, openFixture } from './helpers';

const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');
const ANNA_ENDINGS = readFileSync('fixtures/anna/endings.json', 'utf8');

type State = {
  sources: { ink: string; characters: string; endings: string };
  select(x: object, centre: boolean): void;
  derived: { view: { edges: Array<{ source: string; target: string; kind?: string }> } };
};
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (
      window as unknown as { __storyGraph: { store: { getState(): State } } }
    ).__storyGraph.store.getState();
    return {
      sources: s.sources,
      edges: s.derived.view.edges.map((e) => ({ source: e.source, target: e.target })),
    };
  });
const files = async (page: Page) => (await state(page)).sources;

async function focusCard(page: Page, scene: string) {
  await page.evaluate((s) => {
    (window as unknown as { __storyGraph: { store: { getState(): State } } }).__storyGraph.store
      .getState()
      .select({ knot: s }, true);
  }, scene);
  await page.waitForTimeout(500);
}

test('add a second character with a start scene, then unlock them from the hub', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await expect(page.getByTestId('lane')).toHaveCount(1);
  const panel = page.getByTestId('characters-panel');
  await panel.getByTestId('add-character-name').fill('Marek Novak');
  await expect(panel.getByTestId('add-character-id')).toHaveValue('marek_novak');
  await panel.getByTestId('add-character-id').fill('marek');
  await expect(panel.getByTestId('add-character-scene')).toBeChecked();
  await panel.getByTestId('add-character-button').click();
  await expect
    .poll(async () => (await files(page)).characters)
    .toBe(
      '[\n  { "id": "anna", "name": "Anna", "avatarColor": "#A65D57", "startsUnlocked": true },\n' +
        '  { "id": "marek", "name": "Marek Novak", "avatarColor": "#3E7C8C", "startsUnlocked": false }\n]\n',
    );
  const ink = (await files(page)).ink;
  expect(ink.startsWith(ANNA.trimEnd())).toBe(true);
  expect(ink.slice(ANNA.trimEnd().length)).toBe(
    '\n\n=== marek_start ===\nHello? # from:marek\n-> END\n\n// ═══ story-graph · editor layout · safe to delete ═══\n// @layout v1\n// @root marek marek_start\n',
  );
  await expect(page.getByTestId('lane')).toHaveCount(2);
  await expect(page.getByTestId('lane').nth(1)).toContainText('starts here → marek_start');
  // The new character opens in the sidebar.
  await expect(page.locator('[data-character="marek"]')).toHaveClass(/open/);

  // Unlock Marek from Anna's hub.
  await focusCard(page, 'hub');
  // Below Anna's message: Marek unlocks after it.
  const plus = page.locator('[data-scene="hub"]').getByTestId('insert-plus').nth(1);
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Unlock a contact' }).click();
  await expect
    .poll(async () => (await files(page)).ink)
    .toMatch(/=== hub ===\n\{&So what do I do\?[^\n]*# from:anna # unlock:marek\n\+ \[Stay/);
  await expect
    .poll(async () =>
      (await state(page)).edges.some((e) => e.source === 'hub' && e.target === 'marek_start'),
    )
    .toBe(true);
  // The story still has no errors or warnings.
  await expect(page.getByTestId('problems-badge')).toHaveText('✓');
});

test('rename an ending id: the ending tag follows', async ({ page }) => {
  await openFixture(page, 'anna');
  const ending = page.locator('[data-ending="school"]');
  await ending.locator('.fact-head').click();
  await ending.getByTestId('ending-id').fill('school_hill');
  await ending.getByTestId('ending-id').press('Enter');
  await expect
    .poll(async () => (await files(page)).endings)
    .toBe(ANNA_ENDINGS.replace('"school"', '"school_hill"'));
  const ink = (await files(page)).ink;
  expect(ink).toBe(ANNA.replace('# ending:school', '# ending:school_hill'));
  await expect(page.locator('[data-ending="school_hill"]')).toHaveClass(/open/);
  await expect(
    page.locator('[data-ending="school_hill"]').getByTestId('ending-delete'),
  ).toBeDisabled();
});

test('edit an ending title and text, add one and put it in a scene', async ({ page }) => {
  await openFixture(page, 'anna');
  const panel = page.getByTestId('endings-panel');
  await panel.getByTestId('add-ending-title').fill('The Bridge');
  await panel.getByTestId('add-ending-button').click();
  await expect
    .poll(async () => JSON.parse((await files(page)).endings).the_bridge)
    .toEqual({ title: 'The Bridge', body: '' });
  const row = page.locator('[data-ending="the_bridge"]');
  await row.getByTestId('ending-body').fill('Gone.\n\nTo be continued.');
  await row.getByTestId('ending-title').click();
  await expect
    .poll(async () => JSON.parse((await files(page)).endings).the_bridge.body)
    .toBe('Gone.\n\nTo be continued.');
  // A scene that goes on elsewhere can't end the story; a new one (ending in -> END) can.
  await focusCard(page, 'roof_down');
  await expect(row.getByTestId('ending-add-here')).toBeDisabled();
  await page.evaluate(() => {
    const st = (
      window as unknown as {
        __storyGraph: {
          store: {
            getState(): { dispatch(op: object): boolean; select(x: object, c: boolean): void };
          };
        };
      }
    ).__storyGraph.store.getState();
    st.dispatch({ type: 'createScene', name: 'the_end' });
    st.select({ knot: 'the_end' }, true);
  });
  await row.getByTestId('ending-add-here').click();
  await expect
    .poll(async () => (await files(page)).ink)
    .toContain('=== the_end ===\n# ending:the_bridge\n-> END\n');
  await expect(row.getByTestId('ending-delete')).toBeDisabled();
});

test('quick fix "Create ending" adds it and opens it in the sidebar', async ({ page }) => {
  await openFixture(page, 'broken');
  const fix = page.getByRole('button', { name: 'Create ending' });
  await fix.first().click();
  await expect
    .poll(async () => (await files(page)).endings)
    .toBe(
      '{\n  "home": { "title": "Home", "body": "Sam made it home." },\n  "lost": { "title": "Lost", "body": "" }\n}\n',
    );
  const row = page.locator('[data-ending="lost"]');
  await expect(row).toHaveClass(/open/);
  await expect(row.getByTestId('ending-title')).toHaveValue('Lost');
});

test('change a character id everywhere; delete only when unused; reorder lanes', async ({
  page,
}) => {
  await openFixture(page, 'two-characters');
  const marek = page.locator('[data-character="marek"]');
  await marek.locator('.fact-head').click();
  await expect(marek.getByTestId('character-delete')).toBeDisabled();
  await marek.getByTestId('character-id').fill('marek_k');
  await marek.getByTestId('character-id').press('Enter');
  await expect.poll(async () => (await files(page)).characters).toContain('"id": "marek_k"');
  const ink = (await files(page)).ink;
  expect(ink).not.toMatch(/(from|unlock|busy|free|kill):marek\b/);
  expect(ink).toContain('// @root marek_k marek_start');
  await expect(page.getByTestId('lane').nth(1)).toContainText('starts here → marek_start');

  const moved = page.locator('[data-character="marek_k"]');
  await moved.getByRole('button', { name: '↑' }).click();
  await expect.poll(async () => JSON.parse((await files(page)).characters)[0].id).toBe('marek_k');
  await expect(page.getByTestId('lane').first()).toContainText('Marek');

  // A character nobody uses can be deleted.
  const panel = page.getByTestId('characters-panel');
  await panel.getByTestId('add-character-name').fill('Kim');
  await panel.getByTestId('add-character-scene').uncheck();
  await panel.getByTestId('add-character-button').click();
  const kim = page.locator('[data-character="kim"]');
  await expect(kim.getByTestId('character-delete')).toBeEnabled();
  await kim.getByTestId('character-delete').click();
  await expect.poll(async () => (await files(page)).characters).not.toContain('"kim"');
  await expect
    .poll(() => diskRead(page, 'two-characters', 'characters.json'), { timeout: 5000 })
    .not.toContain('"kim"');
});

test('set a scene as the start of a character from the card menu and the inspector', async ({
  page,
}) => {
  await openFixture(page, 'two-characters');
  await focusCard(page, 'marek_stay');
  await page.locator('[data-scene="marek_stay"]').getByTestId('card-menu').click();
  await page.getByRole('menuitem', { name: 'Set as start of Marek' }).click();
  await expect.poll(async () => (await files(page)).ink).toContain('// @root marek marek_stay');
  await expect(page.getByTestId('lane').nth(1)).toContainText('starts here → marek_stay');
  // The scene inspector shows it, and unticking puts the start back.
  await page.locator('[data-scene="marek_stay"] .card-header').click();
  const starts = page.getByTestId('scene-starts');
  await expect(starts.getByLabel('Marek')).toBeChecked();
  await starts.getByLabel('Marek').uncheck();
  await expect.poll(async () => (await files(page)).ink).not.toContain('// @root marek marek_stay');
  await expect(page.getByTestId('lane').nth(1)).toContainText('starts here → marek_start');
});
