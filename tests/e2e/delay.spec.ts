import { test, type Page } from '@playwright/test';
import { dialog, drawAndGoLive, expect, joinToScore, loseConnection, newPhone, reconnect, serve, status, tab } from './phones';
import { newTournament, openThenGoOffline } from './server';

const card = (page: Page, court: number) => page.locator('.court-card').filter({ hasText: `Court ${court}` });
const onCourt = (page: Page, court: number) => card(page, court).getAttribute('data-match');
const pairs = (page: Page, court: number) => card(page, court).locator('.name').allTextContents();
const delay = (page: Page, court: number) => page.getByRole('button', { name: `Delay the match on court ${court}` });
const button = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true });
const order = (page: Page) => page.locator('[data-match]').evaluateAll((all) => all.map((match) => (match as HTMLElement).dataset.match));

/** Defaults the team, picked by name in the dialog that's open. */
async function pickDefault(page: Page, team: string) {
  await expect(button(page, 'Default team')).toBeDisabled();
  await dialog(page).getByText(team, { exact: true }).click();
  await button(page, 'Default team').click();
}

async function defaultOnCourt(page: Page, court: number, team: string) {
  await page.getByRole('button', { name: `Default a team on court ${court}` }).click();
  await pickDefault(page, team);
}

test('a match waits for another one, and a team can default at any point, up to the final', async ({ page }) => {
  await openThenGoOffline(4295, [page]);
  await newTournament(page);
  await page.getByText('Draw', { exact: true }).click();
  await page.getByText('Seeded by list order').click();
  await page.getByRole('button', { name: 'Make the draw' }).click();
  const finish = page.locator('.progress span').nth(1);
  const planned = await finish.textContent();

  await test.step('delay the first match', async () => {
    const [waits, other] = [await onCourt(page, 1), await onCourt(page, 2)];
    await delay(page, 1).click();
    await button(page, 'Cancel').click();
    expect(await onCourt(page, 1)).toBe(waits);
    await delay(page, 1).click();
    const first = dialog(page).locator('label').first();
    await expect(first).toContainText('2:15 PM');
    await expect(dialog(page).getByText('It moves to 2:15 PM')).toBeVisible();
    const instead = await first.locator('span > span').allTextContents();
    await button(page, 'Delay match').click();
    await expect.poll(() => pairs(page, 1)).toEqual(instead);
    expect(await onCourt(page, 2)).toBe(other);
    await expect(card(page, 1)).toContainText('2:00 PM');
    await expect(page.locator('.schedule li').first().locator(`[data-match="${waits}"]`)).toBeVisible();
    await expect(finish).toHaveText(planned!);
    const now = await order(page);
    await page.reload();
    await expect(card(page, 1)).toBeVisible();
    expect(await order(page)).toEqual(now);
  });

  await test.step('delay a later match, and not one that has started', async () => {
    const later = page.locator('.schedule .match:enabled').first();
    const id = await later.getAttribute('data-match');
    await later.click();
    await page.getByRole('button', { name: 'Match options' }).click();
    await button(page, 'Delay this match').click();
    await button(page, 'Delay match').click();
    await expect(page.locator('.schedule li').first().locator(`[data-match="${id}"]`)).toHaveCount(0);
    await card(page, 1).click();
    await page.locator('[data-side=a]').click();
    await page.getByRole('button', { name: 'Match options' }).click();
    await expect(button(page, 'Delay this match')).toBeDisabled();
    await button(page, 'Close').click();
  });

  await test.step('default a team in the middle of a match', async () => {
    for (const side of ['a', 'b', 'b']) await page.locator(`[data-side=${side}]`).click();
    const [a, b] = await page.locator('.half-name').allTextContents();
    await page.getByRole('button', { name: 'Match options' }).click();
    await button(page, 'Default a team').click();
    await dialog(page).getByText(b!, { exact: true }).click();
    await expect(dialog(page)).toContainText(`${a} win 21–2. The score is 2–2 now.`);
    await dialog(page).getByText(a!, { exact: true }).click();
    await button(page, 'Default team').click();
    await expect(page.getByRole('heading', { name: `${b} won 21–2` })).toBeVisible();
    await expect(page.getByText(`${a} defaulted.`)).toBeVisible();
    // The wrong team, so it's put right.
    await page.getByRole('button', { name: 'Match options' }).click();
    await button(page, 'Default a team').click();
    await pickDefault(page, b!);
    await expect(page.getByText(`${b} defaulted.`)).toBeVisible();
    await expect(page.getByRole('heading', { name: `${a} won 21–0` })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.getByText('Finished', { exact: true }).click();
    await expect(page.locator('.finished .match')).toContainText('default');
    await page.getByText('Finished', { exact: true }).click();
  });

  await test.step('default before the start, through the rest of the groups', async () => {
    // The better seed is there every time.
    for (let played = 1; played < 12; played++) {
      await expect(page.locator('.progress span').first()).toHaveText(`${played} of 16 played`);
      const court = (await card(page, 1).count()) ? 1 : 2;
      const [x, y] = await pairs(page, court);
      const absent = x! > y! ? x! : y!;
      if (played !== 5) {
        await defaultOnCourt(page, court, absent);
        continue;
      }
      // Once from the list of finished matches, for a team that defaulted earlier.
      const id = await onCourt(page, court);
      await page.getByRole('button', { name: 'More' }).click();
      await button(page, 'Add a finished match').click();
      await dialog(page).getByLabel('Match').selectOption(id!);
      await button(page, 'Default a team instead').click();
      await pickDefault(page, absent);
    }
  });

  await test.step('nothing can go before a semifinal, so a team defaults', async () => {
    const [x, y] = await pairs(page, 1);
    await delay(page, 1).click();
    await expect(dialog(page)).toContainText('No other match can go first');
    await button(page, 'Default a team').click();
    await dialog(page).getByText(y!, { exact: true }).click();
    await expect(dialog(page)).toContainText(`${x} win 31–0.`);
    await button(page, 'Default team').click();
    await defaultOnCourt(page, 2, (await pairs(page, 2))[1]!);
    const [final, third] = [await pairs(page, 1), await pairs(page, 2)];
    expect(final[0]).toBe(x);
    expect(third[0]).toBe(y);
    await defaultOnCourt(page, 1, final[1]!);
    await defaultOnCourt(page, 2, third[1]!);
    await tab(page, 'Standings');
    await expect(page.locator('.podium').getByRole('heading')).toHaveText(final[0]!);
    await expect(page.locator('.podium').getByRole('listitem')).toHaveText([final[1]!, third[0]!, third[1]!]);
  });
});

test('live phones follow a delay and a default, and the first of two delays counts', async ({ page: ana, browser }) => {
  const server = await serve(4294);
  const [ben, eve] = [await newPhone(browser), await newPhone(browser)];
  const link = `${server.url}#/join/${await drawAndGoLive(ana, server.url)}`;
  await joinToScore(ben, link);
  await eve.goto(link);
  await expect(status(eve)).toHaveText('Live');
  // Someone who watches has no say in this.
  await expect(card(eve, 1)).toBeVisible();
  await expect(eve.locator('.not-ready')).toHaveCount(0);

  const same = async () => {
    const now = await order(ana);
    for (const page of [ben, eve]) await expect.poll(() => order(page), { timeout: 15_000 }).toEqual(now);
  };
  await delay(ana, 1).click();
  await button(ana, 'Delay match').click();
  await same();

  await loseConnection(ben);
  await delay(ben, 2).click();
  await button(ben, 'Delay match').click();
  await delay(ana, 1).click();
  await button(ana, 'Delay match').click();
  await expect.poll(() => ana.evaluate(() => { const { live, tournament } = JSON.parse(localStorage['badminton-tournament']); return JSON.stringify(live.base?.draw) === JSON.stringify(tournament.draw); })).toBe(true);
  await reconnect(ben);
  await expect(dialog(ben)).toContainText('Your delay was left out, because another phone changed the order of the matches first.');
  await button(ben, 'OK').click();
  await same();

  const [first, second] = await pairs(ben, 2);
  const id = await onCourt(ben, 2);
  await defaultOnCourt(ben, 2, first!);
  await expect(ana.locator('.progress span').first()).toHaveText('1 of 16 played');
  await ana.getByText('Finished', { exact: true }).click();
  await expect(ana.locator(`.finished [data-match="${id}"] .winner`)).toHaveText(`${second}21`);
  await expect(ana.locator(`.finished [data-match="${id}"] .defaulted`)).toHaveText('default');
  await same();
  await server.close();
});
