import { expect, test, type Page } from '@playwright/test';
import { newTournament, openThenGoOffline } from './server';

const scores = (page: Page) => page.locator('.half-score').allTextContents();

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).first().boundingBox();
  return found!;
}

test('turns the court to landscape on a phone held upright, and back', async ({ page }) => {
  await openThenGoOffline(4399, [page]);
  await newTournament(page);
  await page.getByRole('button', { name: 'Make the draw' }).click();
  await page.locator('[data-match]').first().click();
  const { width, height } = page.viewportSize()!;
  const turn = page.getByRole('button', { name: 'Turn the court' });

  await expect(page.locator('.score')).toHaveClass(/tall/);
  expect((await box(page, '.score > header')).width).toBe(width);

  // Turned, the bar runs down the right edge, which is the top once the phone is on its side.
  await turn.click();
  await expect(page.locator('.score')).toHaveClass(/wide/);
  const bar = await box(page, '.score > header');
  expect(bar.height).toBeCloseTo(height, 0);
  expect(bar.x + bar.width).toBeCloseTo(width, 0);

  // The left side of the court is at the top of the upright screen. Real taps still land on it.
  await page.touchscreen.tap(width / 2, height * 0.25);
  await page.touchscreen.tap(width / 2, height * 0.25);
  await page.touchscreen.tap(width / 2, height * 0.75);
  await expect(page.locator('.half-score')).toHaveText(['2', '1']);

  // Menus turn with the court.
  await page.getByRole('button', { name: 'Match options' }).click();
  await page.waitForTimeout(300);
  const menu = await box(page, 'dialog');
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(width);
  expect(menu.y).toBeGreaterThanOrEqual(0);
  expect(menu.y + menu.height).toBeLessThanOrEqual(height);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Swap sides' }).click();
  expect(await scores(page)).toEqual(['1', '2']);

  await page.reload();
  await expect(page.locator('.score')).toHaveClass(/wide/);

  // A phone that turns its own screen needs no help, so nothing is turned twice.
  await page.setViewportSize({ width: height, height: width });
  await expect(page.locator('html')).not.toHaveAttribute('data-turned');
  expect((await box(page, '.score > header')).width).toBe(height);
  await page.setViewportSize({ width, height });

  await turn.click();
  await expect(page.locator('.score')).toHaveClass(/tall/);
  await expect(page.locator('html')).not.toHaveAttribute('data-turned');
  expect(await scores(page)).toEqual(['1', '2']);
});
