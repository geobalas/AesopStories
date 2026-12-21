import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openFixture } from './helpers';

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

/** A point on the canvas with nothing on it (scanning a grid). */
async function emptyPoint(page: Page) {
  const p = await page.evaluate(() => {
    const pane = document.querySelector('.react-flow__pane')!.getBoundingClientRect();
    for (let y = pane.bottom - 40; y > pane.top + 40; y -= 30)
      for (let x = pane.left + 40; x < pane.right - 40; x += 30) {
        const el = document.elementFromPoint(x, y);
        if (el?.classList.contains('react-flow__pane')) return { x, y };
      }
    return null;
  });
  if (!p) throw new Error('no empty canvas point');
  return p;
}

/** Drags from a reply's handle to a point on the screen. */
async function dragHandle(
  page: Page,
  reply: ReturnType<Page['locator']>,
  to: { x: number; y: number },
) {
  const box = (await reply.locator('.react-flow__handle').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y - 30, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

test('drag a hub reply to empty canvas, name the scene, add a message', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  const reply = page.locator('[data-scene="hub"] [data-testid=reply]').first();
  await dragHandle(page, reply, await emptyPoint(page));

  const popover = page.getByTestId('new-scene');
  await expect(popover).toBeVisible();
  await expect(popover.locator('input')).toHaveValue('stay_there_barricade_yourself_in');
  await popover.locator('input').fill('Check the roof');
  await expect(popover).toContainText('check_the_roof');
  await popover.locator('input').press('Enter');
  await expect(popover).toBeHidden();

  await expect
    .poll(() => ink(page))
    .toContain(
      '+ [Stay there. Barricade yourself in, you have food.] -> check_the_roof\n' + '+ [You can',
    );
  const created = await ink(page);
  // Written right after the hub scene's own lines, before the next section's comments.
  expect(created).toContain('-> d_weapon\n\n=== check_the_roof ===\n-> END\n\n// ----');
  expect(created).toMatch(/\n\/\/ @pos check_the_roof -?\d+ -?\d+\n/);
  // Every other scene was pinned where it was, so nothing jumps.
  expect(created.match(/\/\/ @pos /g)).toHaveLength(29);
  // Outside the hub line, the new scene and the layout block, nothing changed.
  const body = created.slice(0, created.indexOf('// ═══ story-graph'));
  expect(
    body
      .replace('-> check_the_roof', '-> a_barricade')
      .replace('\n=== check_the_roof ===\n-> END\n', '')
      .trimEnd(),
  ).toBe(ANNA.trimEnd());

  const card = page.locator('[data-scene="check_the_roof"]');
  await expect(card).toBeVisible();
  await card.getByTestId('insert-plus').first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Message', exact: true }).click();
  await page.keyboard.type('Climbing up now.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => ink(page))
    .toContain('=== check_the_roof ===\nClimbing up now. # from:anna\n-> END\n');
});

test('drop a reply on another card to point it there; delete a selected link', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  const reply = page.locator('[data-scene="hub"] [data-testid=reply]').first();
  // Put b_escape right next to the hub, so both are on screen.
  await page.evaluate(() => {
    const st = (
      window as unknown as {
        __storyGraph: { store: { getState(): { dispatch(op: object): boolean } } };
      }
    ).__storyGraph.store.getState();
    st.dispatch({
      type: 'moveCards',
      moves: [
        { knot: 'hub', x: 0, y: 0 },
        { knot: 'b_escape', x: 360, y: 0 },
      ],
    });
  });
  await focusCard(page, 'hub');
  const scene = 'b_escape';
  const header = (await page.locator('[data-scene="b_escape"] .card-header').boundingBox())!;
  const at = { x: header.x + header.width / 2, y: header.y + header.height / 2 };
  await dragHandle(page, reply, at);
  await expect
    .poll(() => ink(page))
    .toContain(`+ [Stay there. Barricade yourself in, you have food.] -> ${scene}\n`);

  // Click the link from that reply and delete it: the reply then continues below.
  await page.keyboard.press('Escape');
  await page.locator('.react-flow__edge').first().waitFor();
  const edgeId = await page.evaluate((scene) => {
    const st = (
      window as unknown as {
        __storyGraph: {
          store: {
            getState(): {
              derived: {
                view: {
                  edges: Array<{ id: string; source: string; target: string; label?: string }>;
                };
              };
            };
          };
        };
      }
    ).__storyGraph.store.getState();
    return st.derived.view.edges.find((e) => e.source === 'hub' && e.target === scene)?.id;
  }, scene);
  const point = await page.evaluate((id) => {
    const path = document.querySelector<SVGPathElement>(
      `.react-flow__edge[data-id="${id}"] path.react-flow__edge-path`,
    )!;
    const m = path.getPointAtLength(path.getTotalLength() * 0.3);
    const p = new DOMPoint(m.x, m.y).matrixTransform(path.getScreenCTM()!);
    return { x: p.x, y: p.y };
  }, edgeId);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.react-flow__edge.selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect
    .poll(() => ink(page))
    .toContain('+ [Stay there. Barricade yourself in, you have food.]\n+ [You can');
});

test('reply inspector: label, once, condition and target', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  await page.locator('[data-scene="hub"] [data-testid=reply]').first().click();
  await page.getByTestId('reply-label').fill('Stay put.');
  await page.getByTestId('reply-label').press('Tab');
  await page.getByTestId('reply-once').check();
  await page.getByTestId('reply-condition').getByRole('button', { name: 'Advanced' }).click();
  await page.getByTestId('reply-condition-raw').fill('weapon != "none"');
  await page.getByTestId('reply-condition-raw').press('Tab');
  await page.getByTestId('reply-target').selectOption('b_escape');
  await expect.poll(() => ink(page)).toContain('\n* {weapon != "none"} [Stay put.] -> b_escape\n');
});

test('R adds a reply after the selected one, ready to type its label', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'hub');
  await page.locator('[data-scene="hub"] [data-testid=reply]').last().click();
  await page.keyboard.press('r');
  await expect(page.getByTestId('reply-label')).toBeFocused();
  await page.keyboard.type('Ask about the radio');
  await page.keyboard.press('Tab');
  await expect.poll(() => ink(page)).toContain('-> d_weapon\n+ [Ask about the radio]\n');
});

test('card menu: duplicate, then delete a scene that others go to', async ({ page }) => {
  await openFixture(page, 'anna');
  await focusCard(page, 'roof_down');
  await page.locator('[data-scene="roof_down"] [data-testid=card-menu]').click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(() => ink(page)).toContain('=== roof_down_copy ===');

  await focusCard(page, 'roof_down');
  await page.locator('[data-scene="roof_down"] [data-testid=card-menu]').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.locator('.menu-confirm')).toContainText('1 link goes to this scene');
  await page.getByRole('menuitem', { name: 'Delete scene and links' }).click();
  await expect.poll(() => ink(page)).not.toContain('=== roof_down ===');
  expect(await ink(page)).not.toMatch(/-> roof_down\b/);
});

test('replies that rejoin: "+" after the last reply adds a rejoin point and a message', async ({
  page,
}) => {
  await openFixture(page, 'two-characters');
  await page.evaluate(() => {
    const st = (
      window as unknown as {
        __storyGraph: { store: { getState(): { dispatch(op: object): boolean } } };
      }
    ).__storyGraph.store.getState();
    st.dispatch({ type: 'createScene', name: 'pc', after: 'start' });
  });
  await focusCard(page, 'pc');
  const card = page.locator('[data-scene="pc"]');
  // Two replies: the first takes over the scene's -> END, the second continues.
  // Clicked on the element itself: the canvas may still be moving to the new card.
  await card.getByTestId('insert-plus').first().dispatchEvent('click');
  await page.getByRole('menuitem', { name: 'Reply', exact: true }).click();
  await page.getByTestId('reply-label').fill('Yes');
  await page.getByTestId('reply-label').press('Enter');
  await card.locator('[data-testid=reply]').click();
  await page.keyboard.press('r');
  await expect(page.getByTestId('reply-label')).toBeFocused();
  await page.keyboard.type('No');
  await page.keyboard.press('Enter');
  await expect.poll(() => ink(page)).toContain('=== pc ===\n* [Yes] -> END\n* [No]\n');

  await card.getByTestId('insert-plus').last().dispatchEvent('click');
  await page.getByRole('menuitem', { name: 'Rejoin point' }).click();
  await page.keyboard.type('Okay, listen.');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect
    .poll(() => ink(page))
    .toContain('=== pc ===\n* [Yes] -> END\n* [No]\n-\nOkay, listen. # from:anna\n-> END\n');
});

test('a reply with messages is dragged from the end of its messages', async ({ page }) => {
  await openFixture(page, 'two-characters');
  await focusCard(page, 'start');
  const reply = page
    .locator('[data-scene="start"] .reply-wrap')
    .filter({ hasText: "Sure, I'll message him." });
  // The bubble has no handle; the row after the messages has it.
  await expect(reply.locator('[data-testid=reply] .react-flow__handle')).toHaveCount(0);
  const end = reply.getByTestId('reply-end');
  await expect(end.locator('.react-flow__handle')).toHaveCount(1);
  await dragHandle(page, end, await emptyPoint(page));
  await page.getByTestId('new-scene').locator('input').fill('Call Marek');
  await page.getByTestId('new-scene').locator('input').press('Enter');
  await expect
    .poll(() => ink(page))
    .toContain(
      "* [Sure, I'll message him.]\n    Thanks. He's a bit intense. # from:anna\n    ~ told_marek = true\n    -> call_marek\n",
    );
});
