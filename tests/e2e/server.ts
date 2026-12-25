import { expect, type BrowserContext, type Page } from '@playwright/test';
import { preview } from 'vite';

export const newTournament = (page: Page) => page.getByRole('button', { name: 'New tournament' }).click();

/** The group matches of 8 pairs, in the order of the list. */
export async function groupMatches(page: Page): Promise<string[]> {
  const cards = page.locator('[data-match]:not(:disabled)');
  // Reading them doesn't wait for the list to be there.
  await expect(cards).toHaveCount(12);
  return cards.evaluateAll((all) => all.map((card) => (card as HTMLElement).dataset.match!));
}

/** Serves the build until every page has what it needs, then takes the server and the network away. */
export async function openThenGoOffline(port: number, pages: Page[]) {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port } });
  for (const page of pages) {
    await page.goto(server.resolvedUrls!.local[0]!);
    await page.getByText('Ready to use without a connection.').waitFor();
  }
  await Promise.all(pages.map((page): Promise<void> => (page.context() as BrowserContext).setOffline(true)));
  await server.close();
}
