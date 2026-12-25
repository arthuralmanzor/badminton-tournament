import { expect, test, type Page } from '@playwright/test';
import { newTournament, openThenGoOffline } from './server';

const half = (page: Page, pair: string) => page.getByRole('button', { name: `Point for ${pair},` });
const sides = (page: Page) => page.locator('.half-name').allTextContents();

interface Game {
  id: string;
  winner: string;
  loser: string;
  loserScore: number;
  target: number;
  changeEndsAt: number;
}

/** Taps a whole match, the loser's points first, and changes ends when the app asks. */
async function play(page: Page, game: Game, midway?: () => Promise<void>) {
  const { winner, loser, loserScore, target, changeEndsAt } = game;
  await page.locator(`[data-match="${game.id}"]`).click();
  const rallies = [...Array<string>(loserScore).fill(loser), ...Array<string>(target).fill(winner)];
  const score = { [winner]: 0, [loser]: 0 };
  let changed = false;
  for (const [i, pair] of rallies.entries()) {
    await half(page, pair).click();
    score[pair]!++;
    if (!changed && score[pair] === changeEndsAt) {
      const before = await sides(page);
      await expect(half(page, winner)).toBeDisabled();
      await page.getByRole('button', { name: 'Ends changed' }).click();
      expect(await sides(page)).toEqual(before.reverse());
      changed = true;
    }
    if (midway && i === rallies.length - 4) await midway();
  }
  await expect(page.getByRole('heading', { name: `${winner} won ${target}–${loserScore}` })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
}

test('plays a full 8-pair tournament offline, with a reload midway', async ({ page }) => {
  await openThenGoOffline(4199, [page]);
  expect(await page.evaluate(() => fetch('./anything').then(() => 'online', () => 'offline'))).toBe('offline');
  await page.reload();

  await newTournament(page);
  await page.getByLabel('Pair 1 name').fill('Ana & Ben');
  await page.getByText('Draw', { exact: true }).click();
  await page.getByText('Seeded by list order').click();
  await page.getByRole('button', { name: 'Make the draw' }).click();

  // The better seed wins every match. The snake puts seeds 1, 4, 5, 8 in A and 2, 3, 6, 7 in B.
  const name = (seed: number) => (seed === 1 ? 'Ana & Ben' : `Pair ${seed}`);
  const game = (id: string, x: number, y: number, target = 21, changeEndsAt = 11): Game => {
    const [winner, loser] = x < y ? [x, y] : [y, x];
    return { id, winner: name(winner), loser: name(loser), loserScore: 5 + loser, target, changeEndsAt };
  };
  const ids = await page.locator('[data-match]:not(:disabled)').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.match!));
  expect(ids).toHaveLength(12);

  for (const [i, id] of ids.entries()) {
    const [x, y] = id.replaceAll('p', '').split('-').map(Number) as [number, number];
    const reload = async () => {
      const before = { sides: await sides(page), scores: await page.locator('.half-score').allTextContents() };
      await page.reload();
      expect({ sides: await sides(page), scores: await page.locator('.half-score').allTextContents() }).toEqual(before);
    };
    await play(page, game(id, x, y), i === 6 ? reload : undefined);
  }

  await play(page, game('sf1', 1, 3, 31, 16));
  await page.getByText('Finished', { exact: true }).click();
  await page.locator(`[data-match="${ids[0]}"]`).click();
  await expect(page.getByText('Locked, because the semifinals have started.')).toBeVisible();
  await page.getByRole('button', { name: 'Match options' }).click();
  await expect(page.getByRole('button', { name: 'Clear score' })).toBeDisabled();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await play(page, game('sf2', 2, 4, 31, 16));
  await play(page, game('final', 1, 2, 31, 16));
  await play(page, game('third', 3, 4, 31, 16));

  await expect(page.getByRole('heading', { name: 'All matches played' })).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Standings' }).click();
  const podium = page.locator('.podium');
  await expect(podium.getByRole('heading')).toHaveText('Ana & Ben');
  await expect(podium.getByRole('listitem')).toHaveText(['Pair 2', 'Pair 3', 'Pair 4']);
  await expect(page.locator('tbody th')).toHaveText(['Ana & Ben', 'Pair 4', 'Pair 5', 'Pair 8', 'Pair 2', 'Pair 3', 'Pair 6', 'Pair 7']);
});
