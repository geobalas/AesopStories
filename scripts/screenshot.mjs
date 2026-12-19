/**
 * Dev tool: screenshot a fixture on the canvas.
 *
 *   npx vite --port 5181 &   # a running dev server
 *   node scripts/screenshot.mjs <fixture> <out.png> [scene] [baseUrl]
 *
 * With a scene name, the canvas is zoomed in on that card.
 */
import { chromium } from '@playwright/test';

const [, , fixture = 'anna', out = 'screenshot.png', scene, base = 'http://localhost:5181'] =
  process.argv;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.goto(`${base}/?fixture=${encodeURIComponent(fixture)}`);
await page.waitForSelector('[data-testid=card]', { timeout: 15000 });
await page.waitForTimeout(800);
if (scene) {
  for (let i = 0; i < 3; i++) {
    const box = await page.locator(`[data-scene="${scene}"]`).boundingBox();
    if (!box) break;
    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 200));
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(400);
}
await page.screenshot({ path: out });
await browser.close();
console.log(`wrote ${out}`);
