import type { BrowserContext, Page } from '@playwright/test';
import { preview } from 'vite';

export const newTournament = (page: Page) => page.getByRole('button', { name: 'New tournament' }).click();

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
