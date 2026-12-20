import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { changedLines, diskRead, openFixture } from './helpers';

const ANNA = readFileSync('fixtures/anna/story.ink', 'utf8');

type Store = {
  getState(): {
    sources: { ink: string };
    select(x: object, centre: boolean): void;
  };
};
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

/** The text of one scene, from its header to the next. */
const scene = (src: string, name: string) => {
  const start = src.indexOf(`=== ${name} ===`);
  const next = src.indexOf('\n=== ', start + 1);
  return src.slice(start, next < 0 ? undefined : next + 1);
};

test('a reply "only if weapon is none", built from rows', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  await page.locator('[data-scene="hub"] [data-testid=reply]').first().click();
  const builder = page.getByTestId('reply-condition');
  await expect(builder).toContainText('Always');
  await page.getByTestId('reply-condition-add').click();
  const row = builder.getByTestId('cond-row');
  await row.getByLabel('Story fact or scene').selectOption('weapon');
  await expect(row.getByLabel('Test', { exact: true })).toHaveValue('==');
  await expect(row.getByLabel('Value')).toHaveValue('none');
  await expect.poll(() => ink(page)).toContain('\n+ {weapon == "none"} [Stay there.');
  // Removing the only test makes the reply always available again.
  await row.getByRole('button', { name: 'Remove this test' }).click();
  await expect.poll(() => ink(page)).toBe(ANNA);
});

test('a condition the rows cannot show opens in Advanced and is kept as written', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  await page.locator('[data-scene="hub"] [data-testid=reply]').first().click();
  await page.getByTestId('reply-condition').getByRole('button', { name: 'Advanced' }).click();
  await page
    .getByTestId('reply-condition-raw')
    .fill('(has_keys or scouted_roof) and not post_barricade');
  await page.getByTestId('reply-condition-raw').press('Enter');
  await expect
    .poll(() => ink(page))
    .toContain('+ {(has_keys or scouted_roof) and not post_barricade} [Stay there.');
  await expect(
    page.getByTestId('reply-condition').getByRole('button', { name: 'Simple' }),
  ).toBeDisabled();
});

test('recreate "1st visit / later" from the UI', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'a_barricade');
  const card = page.locator('[data-scene="a_barricade"]');
  // Remove the existing block, keeping its first-visit messages.
  await card.getByTestId('cond').getByRole('tab').first().click();
  await expect(page.getByTestId('cond-inspector')).toBeVisible();
  await page.getByTestId('unwrap').click();
  await expect
    .poll(() => ink(page))
    .toContain(
      "=== a_barricade ===\nOkay. Yes. That makes sense. # from:anna\nThere's enough food",
    );
  // Put the first message back under a condition, then make it "1st visit / later".
  await card.locator('[data-testid=message]').first().click();
  await page.getByTestId('add-condition').click();
  await expect(page.getByTestId('cond-inspector')).toBeVisible();
  await page.getByTestId('to-visit').click();
  await expect
    .poll(() => ink(page))
    .toContain(
      '=== a_barricade ===\n{a_barricade == 1:\n    Okay. Yes. That makes sense. # from:anna\n- else:\n    Okay. Yes. That makes sense. # from:anna\n}\n',
    );
  // The "later" tab is selected; change its message.
  await card.getByTestId('cond').getByRole('tab', { name: /later/i }).click();
  await card.getByTestId('cond').locator('[data-testid=message]').dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Back to the barricade plan then.');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => ink(page))
    .toContain('- else:\n    Back to the barricade plan then. # from:anna\n}\n');
});

test('the tab you picked stays picked when a condition is added above', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'j_event');
  const card = page.locator('[data-scene="j_event"]');
  const block = card.getByTestId('cond').first();
  await block.getByRole('tab').nth(1).click();
  await expect(block.getByRole('tab').nth(1)).toHaveAttribute('aria-selected', 'true');
  await card.locator('[data-testid=message]').first().click();
  await page.getByTestId('add-condition').click();
  await expect.poll(() => ink(page)).toContain("=== j_event ===\n{has_keys:\n    Okay. I'm going");
  // The new block is first now; the one picked before is the second, still on its 2nd tab.
  await expect(card.getByTestId('cond').nth(1).getByRole('tab').nth(1)).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('insert a condition and type its messages', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'a_shelving');
  const card = page.locator('[data-scene="a_shelving"]');
  const plus = card.getByTestId('insert-plus').first();
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Condition' }).click();
  await expect(page.getByTestId('draft-editor')).toBeFocused();
  await page.keyboard.type('You again.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Still here.');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => ink(page))
    .toContain(
      '=== a_shelving ===\n{has_keys:\n    You again. # from:anna\n    Still here. # from:anna\n}\nThe front is mostly glass',
    );
  // The condition is edited in the block's inspector.
  await card.getByTestId('cond').getByRole('tab').first().click();
  const b = page.getByTestId('branch-condition-0');
  await b.getByLabel('Story fact or scene').selectOption('weapon');
  await expect.poll(() => ink(page)).toContain('{weapon == "none":\n    You again.');
});

test('set a story fact from the insert menu', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'a_shelving');
  const plus = page.locator('[data-scene="a_shelving"]').getByTestId('insert-plus').first();
  await plus.hover();
  await plus.click();
  await page.getByRole('menuitem', { name: 'Set story fact' }).click();
  await expect.poll(() => ink(page)).toContain('=== a_shelving ===\n~ has_keys = true\n');
  const form = page.getByTestId('fact-change-inspector');
  await form.getByTestId('fact-change-name').selectOption('barricade_spot');
  await expect.poll(() => ink(page)).toContain('\n~ barricade_spot = "none"\n');
  await form.getByTestId('fact-change-value').fill('front');
  await form.getByTestId('fact-change-value').press('Enter');
  await expect.poll(() => ink(page)).toContain('\n~ barricade_spot = "front"\n');
});

test('story facts sidebar: add, rename everywhere, delete only when unused', async ({ page }) => {
  await openFixture(page, 'anna');
  const panel = page.getByTestId('facts-panel');
  await expect(panel.getByTestId('fact')).toHaveCount(8);
  await panel.getByTestId('add-fact-name').fill('trusts_player');
  await panel.getByTestId('add-fact-button').click();
  await expect
    .poll(() => ink(page))
    .toContain('VAR post_barricade = false\nVAR trusts_player = false\n');
  const fact = panel.locator('[data-fact="trusts_player"]');
  await expect(fact.getByTestId('fact-delete')).toBeEnabled();
  await fact.getByTestId('fact-delete').click();
  await expect.poll(() => ink(page)).toBe(ANNA);

  const weapon = panel.locator('[data-fact="weapon"]');
  await weapon.locator('.fact-head').click();
  await expect(weapon.getByTestId('fact-delete')).toBeDisabled();
  await expect(weapon.getByText('Read in')).toBeVisible();
  await weapon.getByTestId('fact-name').fill('tool');
  await weapon.getByTestId('fact-name').press('Enter');
  await expect.poll(() => ink(page)).toContain('VAR tool = "none"');
  const after = await ink(page);
  expect(after).not.toMatch(/\bweapon\s*(==|!=|=)/);
  // Lines without expressions (message text, comments) are untouched.
  const plain = (src: string) => src.split('\n').filter((l) => !/[{~]|^VAR |^\s*- /.test(l));
  expect(plain(after)).toEqual(plain(ANNA));
});

test('edit a scene as Ink: only that scene changes, and it saves', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'j_event');
  await page.getByTestId('scene-edit-ink').click();
  const editor = page.getByTestId('raw-editor');
  await expect(editor).toBeVisible();
  await expect(editor.locator('.cm-content')).toContainText('=== j_event ===');
  await expect(editor).toContainText('The Ink compiler found no problems.');
  await editor.locator('.cm-line').nth(1).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Sleep tight. # from:anna');
  await page.keyboard.press('Enter');
  await page.keyboard.type('{broken');
  await expect(editor.getByTestId('raw-problems')).toContainText('Line 3');
  for (let i = 0; i < 8; i++) await page.keyboard.press('Backspace');
  await editor.getByTestId('raw-apply').click();
  await expect(editor).toBeHidden();
  const after = await ink(page);
  const { removed, added } = changedLines(ANNA, after);
  expect(removed).toEqual([
    "Okay. I'm going to try to rest a bit. I'll text you when I wake up, okay? # from:anna # busy:anna:resting:20m",
  ]);
  expect(added).toEqual([
    "Okay. I'm going to try to rest a bit. I'll text you when I wake up, okay? # from:anna # busy:anna:resting:20m Sleep tight. # from:anna",
  ]);
  expect(after.replace(scene(after, 'j_event'), '')).toBe(ANNA.replace(scene(ANNA, 'j_event'), ''));
  await expect.poll(() => diskRead(page, 'anna', 'story.ink'), { timeout: 5000 }).toBe(after);
});

test('the raw editor warns when the scene name changes, and Cancel changes nothing', async ({
  page,
}) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'j_event');
  await page
    .locator('[data-scene="j_event"]')
    .getByRole('button', { name: 'Scene actions for j_event' })
    .click();
  await page.getByRole('menuitem', { name: 'Edit as Ink…' }).click();
  const editor = page.getByTestId('raw-editor');
  await editor.locator('.cm-line').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('2');
  await expect(editor.getByTestId('raw-rename-warning')).toContainText('j_event2');
  await editor.getByTestId('raw-cancel').click();
  await expect(editor).toBeHidden();
  expect(await ink(page)).toBe(ANNA);
});

test('a number fact can be increased, decreased or set', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await focusCard(page, 'marek_stay');
  await page.evaluate(() => {
    const st = (
      window as unknown as {
        __storyGraph: {
          store: {
            getState(): {
              derived: {
                analysis: { story: { knots: { name: string; body: { cstId: number }[] }[] } };
              };
              select(sel: object): void;
            };
          };
        };
      }
    ).__storyGraph.store.getState();
    const knot = st.derived.analysis.story.knots.find((k) => k.name === 'marek_stay')!;
    st.select({ knot: 'marek_stay', cstId: knot.body[0]!.cstId });
  });
  const form = page.getByTestId('fact-change-inspector');
  await expect(form.getByRole('heading')).toHaveText('Change story fact');
  await expect(form.getByTestId('fact-change-mode')).toHaveValue('add');
  await expect(form.getByTestId('fact-change-value')).toHaveValue('1');
  await expect(page.locator('[data-scene="marek_stay"]')).toContainText(
    'increase marek_trusts by 1',
  );

  await form.getByTestId('fact-change-value').fill('3');
  await form.getByTestId('fact-change-value').press('Enter');
  await expect.poll(() => ink(page)).toContain('\n~ marek_trusts += 3\n');

  await form.getByTestId('fact-change-mode').selectOption('subtract');
  await expect.poll(() => ink(page)).toContain('\n~ marek_trusts -= 3\n');
  await expect(page.locator('[data-scene="marek_stay"]')).toContainText(
    'decrease marek_trusts by 3',
  );

  await form.getByTestId('fact-change-mode').selectOption('set');
  await expect.poll(() => ink(page)).toContain('\n~ marek_trusts = 3\n');
  await expect(form.getByText('Becomes')).toBeVisible();
  await form.getByTestId('fact-change-value').fill('0');
  await form.getByTestId('fact-change-value').press('Enter');
  await expect.poll(() => ink(page)).toContain('\n~ marek_trusts = 0\n');
});
