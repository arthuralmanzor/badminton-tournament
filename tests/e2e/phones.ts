import { expect as baseExpect, type Browser, type Page } from '@playwright/test';
import { preview } from 'vite';
import { newTournament } from './server';

// A change can take one round of asking, which is 4 seconds.
export const expect = baseExpect.configure({ timeout: 12_000 });

export const tab = (page: Page, name: string) => page.getByRole('link', { name }).click();
export const dialog = (page: Page) => page.getByRole('dialog');
export const status = (page: Page) => page.locator('.live-status');

export async function serve(port: number) {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port } });
  return { url: server.resolvedUrls!.local[0]!, close: () => server.close() };
}

export const newPhone = async (browser: Browser) => (await browser.newContext()).newPage();

/** Runs in the page before the app does, so not even the first request of a reload gets out. */
const cutOff = () => {
  const send = window.fetch;
  window.fetch = (...request) => (localStorage.getItem('no-connection') ? Promise.reject(new TypeError('Failed to fetch')) : send(...request));
};

// Playwright's own offline mode can let a request out while a page reloads.
export async function loseConnection(page: Page) {
  await page.addInitScript(cutOff);
  await page.evaluate(cutOff);
  await page.evaluate(() => localStorage.setItem('no-connection', 'yes'));
  await page.context().setOffline(true);
}

export async function reconnect(page: Page) {
  await page.evaluate(() => localStorage.removeItem('no-connection'));
  await page.context().setOffline(false);
}

export const PASSCODE = '2468';

export async function enterPasscode(page: Page, pass = PASSCODE) {
  await dialog(page).getByLabel('Passcode').fill(pass);
  await dialog(page).getByRole('button', { name: 'Keep score' }).click();
}

/** Opens the link that everyone gets, and keeps score with the passcode. */
export async function joinToScore(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Keep score' }).click();
  await enterPasscode(page);
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
}

export const scoringCode = (page: Page) => page.evaluate(() => JSON.parse(localStorage['badminton-tournament']).live.code as string);

/** Returns the code in the link for everyone. */
export async function drawAndGoLive(page: Page, url: string): Promise<string> {
  await page.goto(url);
  await page.getByText('Ready to use without a connection.').waitFor();
  await newTournament(page);
  await page.getByText('Draw', { exact: true }).click();
  await page.getByText('Seeded by list order').click();
  await page.getByRole('button', { name: 'Make the draw' }).click();
  await tab(page, 'Setup');
  await page.getByText('Live scores', { exact: true }).click();
  await page.getByRole('button', { name: 'Go live' }).click();
  await expect(dialog(page).getByLabel('Passcode')).toHaveValue(/^\d{6}$/);
  await dialog(page).getByLabel('Passcode').fill(PASSCODE);
  await dialog(page).getByRole('button', { name: 'Go live' }).click();
  const code = await page.locator('.code').first().textContent();
  expect(code).toMatch(/^.{4}-.{4}$/);
  await expect(page.locator('.code').nth(1)).toHaveText(PASSCODE);
  await expect(status(page)).toHaveText('Live');
  await tab(page, 'Matches');
  return code!;
}
