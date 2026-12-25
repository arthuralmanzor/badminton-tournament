import { expect, test, type Page } from '@playwright/test';
import { newTournament, openThenGoOffline } from './server';

const tab = (page: Page, name: string) => page.getByRole('link', { name }).click();
const dialog = (page: Page) => page.getByRole('dialog');

async function fromMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: item }).click();
}

async function addFinished(page: Page, id: string, a: number, b: number) {
  await fromMenu(page, 'Add a finished match');
  await dialog(page).getByLabel('Match').selectOption(id);
  const scores = dialog(page).locator('.score-field input');
  await scores.nth(0).fill(String(a));
  await scores.nth(1).fill(String(b));
  await dialog(page).getByRole('button', { name: 'Save score' }).click();
  await expect(page.locator(`[data-match="${id}"] .points`)).toHaveText([String(a), String(b)]);
}

async function exportFile(page: Page): Promise<string> {
  await tab(page, 'Setup');
  await page.getByText('Files and backup').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup' }).click()]);
  await tab(page, 'Matches');
  // Named like the real file, which the browser saves under a random name here.
  const path = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(path);
  return path;
}

async function importScores(page: Page, file: string) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), fromMenu(page, 'Import scores')]);
  await chooser.setFiles(file);
}

async function expectImported(page: Page, text: string) {
  await expect(dialog(page)).toContainText(text);
  await dialog(page).getByRole('button', { name: 'OK' }).click();
}

test('two phones score one tournament offline and put it together', async ({ page: ana, browser }) => {
  const ben = await (await browser.newContext()).newPage();
  await openThenGoOffline(4299, [ana, ben]);
  for (const page of [ana, ben]) await newTournament(page);

  // Ana makes the draw. Ben gets it from her file.
  await ana.getByText('Draw', { exact: true }).click();
  await ana.getByText('Seeded by list order').click();
  await ana.getByRole('button', { name: 'Make the draw' }).click();
  const ids = await ana.locator('[data-match]:not(:disabled)').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.match!));
  const drawFile = await exportFile(ana);
  const [chooser] = await Promise.all([ben.waitForEvent('filechooser'), ben.getByRole('button', { name: 'Import the tournament' }).click()]);
  await chooser.setFiles(drawFile);
  await dialog(ben).getByRole('button', { name: 'Open' }).click();
  await expect(ben.locator('[data-match]:not(:disabled)')).toHaveCount(12);

  // Each scores half, and both score the first match, with a different result.
  for (const id of ids.slice(0, 6)) await addFinished(ana, id, 21, 12);
  for (const id of ids.slice(6)) await addFinished(ben, id, 21, 14);
  await addFinished(ben, ids[0]!, 19, 21);

  // Ana has to choose before anything comes in.
  const bensFile = await exportFile(ben);
  await importScores(ana, bensFile);
  await expect(dialog(ana)).toContainText('Which score is right?');
  await expect(dialog(ana).getByRole('button', { name: 'Add scores' })).toBeDisabled();
  await dialog(ana).getByRole('button', { name: 'Cancel' }).click();
  await expect(ana.getByText('6 of 16 played')).toBeVisible();

  await importScores(ana, bensFile);
  await dialog(ana).getByText('The file: 19–21').click();
  await dialog(ana).getByRole('button', { name: 'Add scores' }).click();
  await expectImported(ana, 'Took 7 scores from the file. 12 of 16 matches now have a score.');
  await expect(ana.locator(`[data-match="${ids[0]}"] .points`)).toHaveText(['19', '21']);

  await importScores(ana, bensFile);
  await expectImported(ana, 'This phone already had every score');

  // Now Ben can see the semifinals too. They play one each.
  await importScores(ben, await exportFile(ana));
  await expectImported(ben, 'Took 5 scores');
  await addFinished(ana, 'sf1', 31, 20);
  await addFinished(ben, 'sf2', 25, 31);
  await importScores(ana, await exportFile(ben));
  await expectImported(ana, 'Took 1 score from the file. 14 of 16 matches now have a score.');

  await addFinished(ana, 'final', 31, 29);
  await addFinished(ana, 'third', 31, 11);
  await ana.getByRole('button', { name: 'More' }).click();
  await expect(ana.getByRole('button', { name: 'Add a finished match' })).toBeDisabled();
  await ana.getByRole('button', { name: 'Close' }).click();
  await tab(ana, 'Standings');
  await expect(ana.locator('.podium').getByRole('listitem')).toHaveCount(3);
});
