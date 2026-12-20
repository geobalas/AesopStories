import { expect, type Page } from '@playwright/test';

export async function openFixture(page: Page, name: string) {
  await page.goto(`/?fixture=${name}`);
  await expect(page.getByTestId('card').first()).toBeVisible();
}

/** Reads a file from the in-memory "disk" (`?storage=memory`). */
export function diskRead(page: Page, folder: string, file: string) {
  return page.evaluate(
    ([f, n]) =>
      (
        window as unknown as { __storyGraph: { disk: { read(a: string, b: string): string } } }
      ).__storyGraph.disk.read(f!, n!),
    [folder, file],
  );
}

export function diskWrite(page: Page, folder: string, file: string, text: string) {
  return page.evaluate(
    ([f, n, t]) =>
      (
        window as unknown as {
          __storyGraph: { disk: { writeExternal(a: string, b: string, c: string): void } };
        }
      ).__storyGraph.disk.writeExternal(f!, n!, t!),
    [folder, file, text],
  );
}

export function failWrites(page: Page, count: number) {
  return page.evaluate((n) => {
    (
      window as unknown as { __storyGraph: { disk: { failWrites: number } } }
    ).__storyGraph.disk.failWrites = n < 0 ? Infinity : n;
  }, count);
}

/** Drags a scene card by its header. */
export async function dragCard(page: Page, scene: string, dx: number, dy: number) {
  const header = page.locator(`[data-scene="${scene}"] .card-header`);
  const box = (await header.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 20 + dx, box.y + box.height / 2 + dy, { steps: 6 });
  await page.mouse.up();
}

export const changedLines = (a: string, b: string) => {
  const x = a.split('\n');
  const y = b.split('\n');
  return { removed: x.filter((l) => !y.includes(l)), added: y.filter((l) => !x.includes(l)) };
};
