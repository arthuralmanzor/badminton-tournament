import { expect, test, type Page } from '@playwright/test';
import { newTournament, openThenGoOffline } from './server';

const PLAYERS = ['Ana', 'Ben', 'Chloe', 'Dan', 'Eva', 'Finn', 'Gia', 'Hugo'];

/** Every pair in the standings, as its two players. */
async function pairs(page: Page) {
  await page.getByRole('link', { name: 'Standings' }).click();
  await expect(page.locator('tbody th')).toHaveCount(4);
  return (await page.locator('tbody th').allTextContents()).map((name) => name.split(' & '));
}

test('draws random partners, and gives the players back when the draw is removed', async ({ page }) => {
  await openThenGoOffline(4298, [page]);
  await newTournament(page);
  await page.getByLabel('Pair 1 name').fill('Ana & Ben');
  await page.getByLabel('Pair 1 name').blur();
  await page.getByText('Random', { exact: true }).first().click();
  await expect(page.getByLabel('Player 1 name')).toHaveValue('Ana');
  await expect(page.getByLabel('Player 2 name')).toHaveValue('Ben');
  // Enter goes on to the next name.
  await page.getByLabel('Player 1 name').focus();
  for (const name of PLAYERS) {
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
  }
  await expect(page.getByLabel('Player 9 name')).toBeFocused();

  // From 16 players to 9, where one has no partner, and then to 8.
  const draw = page.getByRole('button', { name: 'Make the draw' });
  for (let number = 16; number > 9; number--) await page.getByRole('button', { name: `Remove Player ${number}` }).click();
  await expect(draw).toBeDisabled();
  await expect(page.getByText('With 9 players, one has no partner.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove Player 9' }).click();
  await expect(page.getByRole('button', { name: 'Remove Ana' })).toBeDisabled();
  await draw.click();
  await expect(page.getByText('0 of 6 played')).toBeVisible();

  const drawn = await pairs(page);
  expect(drawn.flat().sort()).toEqual(PLAYERS);
  await page.reload();
  expect(await pairs(page)).toEqual(drawn);

  // Someone comes in for a player who can't make it.
  await page.getByRole('link', { name: 'Setup' }).click();
  await page.getByText('Pairs', { exact: true }).click();
  const first = page.getByLabel('Pair 1, first player');
  const gone = await first.inputValue();
  await first.fill('Iris');
  await first.blur();
  expect(await pairs(page)).toEqual(drawn.map((pair) => pair.map((name) => (name === gone ? 'Iris' : name))));

  await page.getByRole('link', { name: 'Setup' }).click();
  await page.getByText('Draw', { exact: true }).click();
  await page.getByRole('button', { name: 'Draw again' }).click();
  await expect(page.getByRole('dialog')).toContainText('draws the partners and the groups again');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Remove draw' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove draw' }).click();
  const fields = page.getByLabel(/^Player \d+ name$/);
  await expect(fields).toHaveCount(8);
  const names = await fields.evaluateAll((all) => all.map((field) => (field as HTMLInputElement).value));
  expect(names.sort()).toEqual([...PLAYERS.filter((name) => name !== gone), 'Iris'].sort());
});

test('changes the pairs by hand after the draw, and keeps the scores', async ({ page }) => {
  await openThenGoOffline(4296, [page]);
  await newTournament(page);
  await page.getByText('Random', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Make the draw' }).click();
  // One point in the first match, so its pairs have a score.
  const card = page.locator('.court-card').first();
  const names = async () => (await card.locator('.name').allTextContents()).map((name) => name.split(' & ') as [string, string]);
  await expect(card).toBeVisible();
  const [[ana, ben], [chloe, dan]] = (await names()) as [[string, string], [string, string]];
  await card.click();
  await page.locator('[data-side=a]').click();
  await page.getByRole('button', { name: 'Back to matches' }).click();

  await page.getByRole('link', { name: 'Setup' }).click();
  await page.getByText('Pairs', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  const player = (name: string) => dialog.getByRole('button', { name, exact: true });
  const save = dialog.getByRole('button', { name: 'Save pairs' });
  const open = page.getByRole('button', { name: 'Change pairs' });

  await open.click();
  await expect(save).toBeDisabled();
  await player(ana).click();
  await expect(dialog.getByText(`Now tap who swaps with ${ana}.`)).toBeVisible();
  // A partner has nothing to swap, so that picks the partner instead.
  await player(ben).click();
  await expect(player(ben)).toHaveAttribute('aria-pressed', 'true');
  await player(chloe).click();
  await expect(dialog.getByText('Those stay, and count for the new partners.')).toBeVisible();
  // Swapping them back leaves nothing to save.
  await player(ben).click();
  await player(chloe).click();
  await expect(save).toBeDisabled();
  await player(ben).click();
  await player(chloe).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Matches' }).click();
  await expect.poll(names).toEqual([[ana, ben], [chloe, dan]]);

  await page.getByRole('link', { name: 'Setup' }).click();
  await page.getByText('Pairs', { exact: true }).click();
  await open.click();
  await player(ben).click();
  await player(chloe).click();
  await save.click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page.getByRole('link', { name: 'Matches' }).click();
  await expect.poll(names).toEqual([[ana, chloe], [ben, dan]]);
  await expect(card.locator('.points')).toHaveText(['1', '0']);
});

test('a click selects the whole value, and Tab goes through the names', async ({ page }) => {
  await openThenGoOffline(4297, [page]);
  await newTournament(page);
  await page.getByText('Random', { exact: true }).first().click();
  const player = (number: number) => page.getByLabel(`Player ${number} name`);
  const selected = () => page.evaluate(() => getSelection()!.toString());

  await player(3).click();
  expect(await selected()).toBe('Player 3');
  await player(3).click();
  expect(await selected()).toBe('');
  await player(1).click();
  for (const name of ['Ana', 'Ben', 'Chloe']) {
    await page.keyboard.type(name);
    await page.keyboard.press('Tab');
  }
  await expect(player(4)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('Cleo');
  await page.keyboard.press('Tab');
  for (const [number, name] of [[1, 'Ana'], [2, 'Ben'], [3, 'Cleo'], [4, 'Player 4']] as const) await expect(player(number)).toHaveValue(name);

  // From the last name to the button, and with it to a new name.
  await player(16).click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Add a player' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(player(17)).toBeFocused();
  await page.keyboard.type('Quinn');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Remove Quinn' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(player(17)).toHaveCount(0);

  await page.getByText('Group matches', { exact: true }).click();
  await page.getByLabel('Points to win').first().click();
  expect(await selected()).toBe('21');
});
