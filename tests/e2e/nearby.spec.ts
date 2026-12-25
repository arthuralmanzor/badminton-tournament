import { writeFileSync } from 'node:fs';
import { chromium, devices, expect, test, type Page } from '@playwright/test';
import decodeQR from 'qr/decode.js';
import { preview } from 'vite';
import { newTournament } from './server';

const SIZE = 720;
const dialog = (page: Page) => page.getByRole('dialog');
const played = (page: Page, count: number) => expect(page.getByText(`${count} of 16 played`)).toBeVisible();

async function fromMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: item }).click();
}

async function addFinished(page: Page, id: string, a: number, b: number) {
  await dialog(page).getByLabel('Match').selectOption(id);
  await dialog(page).locator('.score-field input').nth(0).fill(String(a));
  await dialog(page).locator('.score-field input').nth(1).fill(String(b));
  await dialog(page).getByRole('button', { name: 'Save score' }).click();
}

/** Films the code on a phone's screen: a video of one picture, which a browser can use as its camera. */
async function film(page: Page, name: string): Promise<{ path: string; link: string }> {
  const grey = await page.locator('.qr').evaluate(async (svg, size) => {
    const picture = new Image();
    const copy = svg.cloneNode(true) as SVGElement;
    copy.setAttribute('width', '600');
    copy.setAttribute('height', '600');
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    picture.src = `data:image/svg+xml,${encodeURIComponent(copy.outerHTML)}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#888';
    context.fillRect(0, 0, size, size);
    // Held a little crooked, and not quite in focus.
    context.translate(size / 2, size / 2);
    context.rotate(0.12);
    context.filter = 'blur(1px)';
    context.fillStyle = '#eee';
    context.fillRect(-280, -280, 560, 560);
    context.drawImage(picture, -280, -280, 560, 560);
    const { data } = context.getImageData(0, 0, size, size);
    return Array.from({ length: size * size }, (_, i) => data[4 * i]!);
  }, SIZE);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.from(grey), Buffer.alloc((SIZE * SIZE) / 2, 128)]);
  const path = test.info().outputPath(`${name}.y4m`);
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${SIZE} H${SIZE} F10:1 Ip A1:1 C420jpeg\n`), frame, frame]));
  const data = Uint8Array.from(grey.flatMap((value) => [value, value, value, 255]));
  return { path, link: decodeQR({ width: SIZE, height: SIZE, data }) };
}

/** The phone opened again with its camera pointed at `video`. Null for a phone with no camera at all. */
async function withCamera(url: string, saved: string, video: string | null) {
  const camera = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`];
  const browser = await chromium.launch({ args: video ? camera : [] });
  const context = await browser.newContext(devices['Pixel 7']);
  context.setDefaultTimeout(5_000);
  const page = await context.newPage();
  await page.goto(url);
  await page.evaluate((value) => void (localStorage['badminton-tournament'] = value), saved);
  await page.reload();
  await context.setOffline(true);
  return page;
}

const save = (page: Page) => page.evaluate(() => localStorage['badminton-tournament'] as string);

test('two phones sync by scanning each other, with a manual way next to it', async ({ page: ana }) => {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port: 4699 } });
  const url = server.resolvedUrls!.local[0]!;
  await ana.goto(url);
  await newTournament(ana);
  await ana.getByRole('button', { name: 'Make the draw' }).click();
  const empty = await save(ana);
  const ids = await ana.locator('[data-match]:not(:disabled)').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.match!));
  for (const id of ids.slice(0, 2)) {
    await fromMenu(ana, 'Add a finished match');
    await addFinished(ana, id, 21, 12);
  }
  await fromMenu(ana, 'Sync with a nearby phone');
  const anasCode = await film(ana, 'ana');

  const ben = await withCamera(url, empty, anasCode.path);
  await fromMenu(ben, 'Add a finished match');
  await addFinished(ben, ids[2]!, 9, 21);
  await fromMenu(ben, 'Sync with a nearby phone');
  await dialog(ben).getByRole('button', { name: 'Scan the other phone' }).click();
  await expect(dialog(ben)).toContainText('Took 2 scores from the other phone. 3 of 16 matches now have a score.');
  const bensCode = await film(ben, 'ben');
  await dialog(ben).getByRole('button', { name: 'Done' }).click();
  await played(ben, 3);

  await test.step('and back, where one match has another score', async () => {
    const again = await withCamera(url, await save(ana), bensCode.path);
    await fromMenu(again, 'Add a finished match');
    await addFinished(again, ids[2]!, 21, 19);
    await fromMenu(again, 'Sync with a nearby phone');
    await dialog(again).getByRole('button', { name: 'Scan the other phone' }).click();
    await expect(dialog(again)).toContainText('Which score is right?');
    await dialog(again).getByText('The other phone: 9–21').click();
    await dialog(again).getByRole('button', { name: 'Add scores' }).click();
    await expect(dialog(again)).toContainText('Took 1 score from the other phone.');
    await dialog(again).getByRole('button', { name: 'Done' }).click();
    await expect(again.locator(`[data-match="${ids[2]}"] .points`)).toHaveText(['9', '21']);
    await again.context().browser()!.close();
  });

  await test.step('without a camera, the scores can still go in by hand', async () => {
    const cleo = await withCamera(url, empty, null);
    await fromMenu(cleo, 'Sync with a nearby phone');
    await dialog(cleo).getByRole('button', { name: 'Scan the other phone' }).click();
    await expect(dialog(cleo)).toContainText('camera');
    await dialog(cleo).getByRole('button', { name: 'Sync another way' }).click();
    for (const way of ['Share scores', 'Import scores']) await expect(dialog(cleo).getByRole('button', { name: way })).toBeEnabled();
    await dialog(cleo).getByRole('button', { name: 'Add a finished match' }).click();
    await addFinished(cleo, ids[0]!, 21, 12);
    await played(cleo, 1);
    await cleo.context().browser()!.close();
  });

  await test.step("the phone's own camera opens the scores as a link", async () => {
    const dan = await withCamera(url, empty, null);
    await dan.goto(anasCode.link);
    await dialog(dan).getByRole('button', { name: 'Add scores' }).click();
    await expect(dialog(dan)).toContainText('Took 2 scores from the other phone.');
    await dialog(dan).getByRole('button', { name: 'OK' }).click();
    await played(dan, 2);
    await dan.goto(anasCode.link.slice(0, -9));
    await dialog(dan).getByRole('button', { name: 'Add scores' }).click();
    await expect(dialog(dan)).toContainText('Nothing on this phone has changed.');
    await dan.context().browser()!.close();
  });

  await ben.context().browser()!.close();
  await server.close();
});

test('takes a link that comes right as the app loads', async ({ page }) => {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port: 4698 } });
  await page.addInitScript(() => addEventListener('load', () => (location.hash = '#/sync/AAAA'), { once: true }));
  await page.goto(server.resolvedUrls!.local[0]!);
  await expect(dialog(page)).toContainText("This tournament isn't here");
  await server.close();
});
