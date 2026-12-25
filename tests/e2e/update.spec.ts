import { expect, test, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preview } from 'vite';
import { newTournament } from './server';

test('a new version shows as soon as the app is opened, and never while someone uses it', async ({ page: busy }) => {
  const folder = mkdtempSync(join(tmpdir(), 'badminton-site-'));
  cpSync('dist', folder, { recursive: true });
  const edit = (file: string, from: RegExp, to: string) => writeFileSync(join(folder, file), readFileSync(join(folder, file), 'utf8').replace(from, to));
  const publish = (version: string) => {
    edit('index.html', /<title>.*<\/title>/, `<title>${version}</title>`);
    edit('sw.js', /'badminton-\w+'/, `'badminton-${version}'`);
  };
  const ready = (page: Page) => page.getByText('Ready to use without a connection.').waitFor();
  publish('one');
  const server = await preview({ configFile: false, logLevel: 'silent', build: { outDir: folder }, preview: { host: 'localhost', port: 4899 } });
  const url = server.resolvedUrls!.local[0]!;

  await busy.goto(url);
  await ready(busy);
  await newTournament(busy);
  await busy.getByLabel('Pair 1 name').fill('Ana & B');

  // The first tab stays open, which is what kept the old version on the phone before.
  publish('two');
  const opened = await busy.context().newPage();
  await opened.goto(url);
  await expect(opened).toHaveTitle('two');
  await expect(busy).toHaveTitle('one');
  await expect(busy.getByLabel('Pair 1 name')).toHaveValue('Ana & B');
  await busy.getByLabel('Pair 1 name').blur();
  await busy.reload();
  await expect(busy).toHaveTitle('two');
  await expect(busy.getByLabel('Pair 1 name')).toHaveValue('Ana & B');

  // A link to join has to survive the change.
  publish('three');
  await opened.goto('about:blank');
  await opened.goto(`${url}#/join/0000-0000`);
  await expect(opened).toHaveTitle('three');
  await expect(opened.getByRole('dialog')).toContainText('No tournament has this code');

  await opened.context().setOffline(true);
  await server.close();
  await opened.reload();
  await expect(opened).toHaveTitle('three');
  rmSync(folder, { recursive: true });
});
