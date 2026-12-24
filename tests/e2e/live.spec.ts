import { expect as baseExpect, test, type Browser, type Page } from '@playwright/test';
import { preview } from 'vite';

// A change can take one round of asking, which is 4 seconds.
const expect = baseExpect.configure({ timeout: 12_000 });

const tab = (page: Page, name: string) => page.getByRole('link', { name }).click();
const dialog = (page: Page) => page.getByRole('dialog');
const status = (page: Page) => page.locator('.live-status');
const points = (page: Page, id: string) => page.locator(`[data-match="${id}"] .points`);
const scores = (page: Page) => page.locator('.half-score');

async function serve(port: number) {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port } });
  return { url: server.resolvedUrls!.local[0]!, close: () => server.close() };
}

const newPhone = async (browser: Browser) => (await browser.newContext()).newPage();

// An offline page can still get a request out while it reloads, so the backend is blocked as well.
const BACKEND = 'http://localhost:8787/**';

async function loseConnection(page: Page) {
  await page.context().route(BACKEND, (route) => route.abort());
  await page.context().setOffline(true);
}

async function reconnect(page: Page) {
  await page.context().unroute(BACKEND);
  await page.context().setOffline(false);
}

async function drawAndGoLive(page: Page, url: string): Promise<string> {
  await page.goto(url);
  await page.getByText('Ready to use without a connection.').waitFor();
  await page.getByText('Draw', { exact: true }).click();
  await page.getByText('Seeded by list order').click();
  await page.getByRole('button', { name: 'Make the draw' }).click();
  await tab(page, 'Setup');
  await page.getByText('Live scores', { exact: true }).click();
  await page.getByRole('button', { name: 'Go live' }).click();
  const code = await page.locator('.code').first().textContent();
  await expect(status(page)).toHaveText('Live');
  await tab(page, 'Matches');
  return code!;
}

async function addFinished(page: Page, id: string, a: number, b: number) {
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Add a finished match' }).click();
  await dialog(page).getByLabel('Match').selectOption(id);
  await dialog(page).locator('.score-field input').nth(0).fill(String(a));
  await dialog(page).locator('.score-field input').nth(1).fill(String(b));
  await dialog(page).getByRole('button', { name: 'Save score' }).click();
  await expect(points(page, id)).toHaveText([String(a), String(b)]);
}

test('two phones keep score live, also through a lost connection', async ({ page: ana, browser }) => {
  const server = await serve(4499);
  const ben = await newPhone(browser);
  const code = await drawAndGoLive(ana, server.url);
  await ben.goto(`${server.url}#/join/${code}`);
  await expect(ben.locator('[data-match]:not(:disabled)')).toHaveCount(12);
  await expect(status(ben)).toHaveText('Live');
  const ids = await ben.locator('[data-match]:not(:disabled)').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.match!));

  await test.step('a match shows live on the other phone, which can only watch', async () => {
    await ana.locator(`[data-match="${ids[0]}"]`).click();
    for (const side of ['a', 'a', 'b']) await ana.locator(`[data-side=${side}]`).click();
    await expect(points(ben, ids[0]!)).toHaveText(['2', '1']);
    await ben.locator(`[data-match="${ids[0]}"]`).click();
    await expect(ben.getByText('Another phone is scoring.')).toBeVisible();
    await expect(ben.locator('[data-side=a]')).toBeDisabled();
    await expect(ben.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await ana.locator('[data-side=a]').click();
    await expect(scores(ben)).toHaveText(['3', '1']);
  });

  await test.step('the other phone takes over', async () => {
    await ben.getByText('Another phone is scoring.').click();
    await ben.locator('[data-side=b]').click();
    await expect(scores(ana)).toHaveText(['3', '2']);
    await expect(ana.locator('[data-side=a]')).toBeDisabled();
    await expect(ben.locator('[data-side=a]')).toBeEnabled();
    for (const page of [ana, ben]) await page.getByRole('button', { name: 'Back to matches' }).click();
  });

  await test.step('both go on while one has no connection, and it all comes together', async () => {
    await loseConnection(ben);
    await addFinished(ben, ids[1]!, 21, 12);
    await expect(status(ben)).toHaveText('Offline');
    await ben.reload();
    await addFinished(ben, ids[2]!, 21, 14);
    await addFinished(ana, ids[3]!, 9, 21);
    await expect(ana.getByText('1 of 16 played')).toBeVisible();
    await reconnect(ben);
    for (const page of [ana, ben]) {
      await expect(page.getByText('3 of 16 played')).toBeVisible();
      await expect(status(page)).toHaveText('Live');
    }
  });

  await test.step('the same match scored on both phones asks once, and the answer goes to both', async () => {
    await loseConnection(ben);
    await addFinished(ben, ids[4]!, 21, 15);
    await addFinished(ana, ids[4]!, 18, 21);
    // Lets Ana's score go out before Ben is back.
    await expect(status(ana)).toHaveText('Live');
    await ana.waitForTimeout(500);
    await reconnect(ben);
    await expect(dialog(ben)).toContainText('Which score is right?');
    await dialog(ben).getByText('This phone: 21–15').click();
    await dialog(ben).getByRole('button', { name: 'Use this score' }).click();
    await expect(points(ana, ids[4]!)).toHaveText(['21', '15']);
    await expect(dialog(ana)).toHaveCount(0);
  });

  await test.step('a name being typed survives a score coming in, and then reaches the other phone', async () => {
    await tab(ana, 'Setup');
    await ana.getByText('Pairs', { exact: true }).click();
    const name = ana.getByLabel('Pair 1 name');
    await name.fill('Ana & B');
    await ana.evaluate(() => {
      const { live } = JSON.parse(localStorage['badminton-tournament']);
      (window as { seen?: number }).seen = live.rev;
    });
    await addFinished(ben, ids[5]!, 21, 3);
    await ana.waitForFunction(() => JSON.parse(localStorage['badminton-tournament']).live.rev > (window as { seen?: number }).seen!, undefined, { timeout: 12_000 });
    await expect(name).toHaveValue('Ana & B');
    await name.pressSequentially('en');
    await name.blur();
    await tab(ana, 'Matches');
    await expect(ben.getByText('Ana & Ben').first()).toBeVisible();
  });

  await test.step('the day finishes with the same winners on both phones', async () => {
    await ana.locator(`[data-match="${ids[0]}"]`).click();
    await ana.getByText('Another phone is scoring.').click();
    await ana.getByRole('button', { name: 'Match options' }).click();
    await ana.getByRole('button', { name: 'Enter final score' }).click();
    await dialog(ana).locator('.score-field input').nth(0).fill('21');
    await dialog(ana).locator('.score-field input').nth(1).fill('11');
    await dialog(ana).getByRole('button', { name: 'Replace score' }).click();
    await ana.getByRole('button', { name: 'Done' }).click();
    const [forAna, forBen] = [ids.slice(6, 9), ids.slice(9)];
    await Promise.all([
      (async () => { for (const id of forAna) await addFinished(ana, id, 21, 10); })(),
      (async () => { for (const id of forBen) await addFinished(ben, id, 21, 10); })(),
    ]);
    for (const page of [ana, ben]) await expect(page.getByText('12 of 16 played')).toBeVisible();
    await Promise.all([addFinished(ana, 'sf1', 31, 20), addFinished(ben, 'sf2', 25, 31)]);
    for (const page of [ana, ben]) await expect(page.getByText('14 of 16 played')).toBeVisible();
    await Promise.all([addFinished(ana, 'final', 31, 29), addFinished(ben, 'third', 12, 31)]);
    for (const page of [ana, ben]) await expect(page.getByRole('heading', { name: 'All matches played' })).toBeVisible();
    for (const page of [ana, ben]) await tab(page, 'Standings');
    const podium = await ana.locator('.podium').innerText();
    await expect(ben.locator('.podium')).toHaveText(await ana.locator('.podium').textContent() ?? '');
    expect(podium).toContain('Winners');
  });
  await server.close();
});

test('someone with the code for watching sees every score and can change nothing', async ({ page: ana, browser }) => {
  const server = await serve(4799);
  await drawAndGoLive(ana, server.url);
  await tab(ana, 'Setup');
  await ana.getByText('Live scores', { exact: true }).click();
  const watch = await ana.locator('.code').nth(1).textContent();
  expect(watch).toMatch(/^.{4}-.{4}$/);
  await tab(ana, 'Matches');
  const first = await ana.locator('[data-match]').first().getAttribute('data-match');

  const fan = await newPhone(browser);
  await fan.goto(`${server.url}#/join/${watch}`);
  await expect(status(fan)).toHaveText('Live');
  await expect(fan.getByRole('button', { name: 'More' })).toHaveCount(0);
  await expect(fan.getByText('Start', { exact: true })).toHaveCount(0);

  await ana.locator(`[data-match="${first}"]`).click();
  for (const side of ['a', 'b', 'a']) await ana.locator(`[data-side=${side}]`).click();
  await fan.locator(`[data-match="${first}"]`).click();
  await expect(scores(fan)).toHaveText(['2', '1'], { timeout: 20_000 });
  await expect(fan.getByText('Watching only')).toBeVisible();
  for (const side of ['a', 'b']) await expect(fan.locator(`[data-side=${side}]`)).toBeDisabled();
  for (const name of ['Undo', 'Swap sides', 'Match options', 'Take over']) await expect(fan.getByRole('button', { name })).toHaveCount(0);
  await fan.getByRole('button', { name: 'Back to matches' }).click();

  await tab(fan, 'Setup');
  await expect(fan.locator('input')).toHaveCount(1);
  await fan.reload();
  await expect(fan.getByRole('heading', { name: 'Watching only' })).toBeVisible();

  // A phone that keeps score stays one when it opens the link for watching.
  await ana.goto(`${server.url}#/join/${watch}`);
  await expect(status(ana)).toHaveText('Live');
  await expect(dialog(ana)).toHaveCount(0);
  await expect(ana.getByRole('button', { name: 'More' })).toBeVisible();

  // With the other code, the one who watched can keep score.
  const code = await ana.evaluate(() => JSON.parse(localStorage['badminton-tournament']).live.code);
  await fan.getByRole('button', { name: 'Join to keep score' }).click();
  await dialog(fan).getByLabel('Link or code').fill(code);
  await dialog(fan).getByRole('button', { name: 'Join' }).click();
  await expect(fan.getByRole('button', { name: 'More' })).toBeVisible();
  await expect(points(fan, first!)).toHaveText(['2', '1']);
  await server.close();
});

test('joining asks before it replaces scores, and leaving keeps them', async ({ page: ana, browser }) => {
  const server = await serve(4599);
  const code = await drawAndGoLive(ana, server.url);
  const first = await ana.locator('[data-match]').first().getAttribute('data-match');
  await addFinished(ana, first!, 21, 10);

  const cleo = await newPhone(browser);
  await cleo.goto(server.url);
  await cleo.getByText('Ready to use without a connection.').waitFor();
  const join = async (text: string) => {
    await cleo.getByRole('button', { name: 'Join live scores' }).click();
    await dialog(cleo).getByLabel('Link or code').fill(text);
    await dialog(cleo).getByRole('button', { name: 'Join' }).click();
  };
  const dismiss = () => dialog(cleo).getByRole('button', { name: 'OK' }).click();
  await join('ABCD');
  await expect(dialog(cleo)).toContainText("That code isn't complete");
  await dismiss();
  await join('0000-0000-0000');
  await expect(dialog(cleo)).toContainText('No tournament has this code');
  await dismiss();
  await loseConnection(cleo);
  await join(code);
  await expect(dialog(cleo)).toContainText('Joining needs a connection.');
  await dismiss();
  await reconnect(cleo);

  await cleo.getByRole('button', { name: 'Make the draw' }).click();
  const own = await cleo.locator('[data-match]').first().getAttribute('data-match');
  await addFinished(cleo, own!, 21, 2);
  const link = `${server.url}#/join/${code.toLowerCase()}`;
  await cleo.goto(link);
  await expect(dialog(cleo)).toContainText('It replaces everything on this phone, with 1 score.');
  await dialog(cleo).getByRole('button', { name: 'Cancel' }).click();
  await expect(points(cleo, own!)).toHaveText(['21', '2']);
  await expect(status(cleo)).toHaveCount(0);
  await cleo.goto(link);
  await dialog(cleo).getByRole('button', { name: 'Join' }).click();
  await expect(points(cleo, first!)).toHaveText(['21', '10']);
  await expect(status(cleo)).toHaveText('Live');

  await tab(cleo, 'Setup');
  await cleo.getByText('Live scores', { exact: true }).click();
  await cleo.getByRole('button', { name: 'Leave live scores' }).click();
  await expect(status(cleo)).toHaveCount(0);
  await tab(cleo, 'Matches');
  await expect(points(cleo, first!)).toHaveText(['21', '10']);
  await cleo.getByText('Finished', { exact: true }).click();
  await cleo.locator(`[data-match="${first}"]`).click();
  await expect(cleo.getByText('Scored on another phone.')).toHaveCount(0);

  // The backend forgot this tournament.
  await ana.evaluate(() => {
    const saved = JSON.parse(localStorage['badminton-tournament']);
    saved.live.code = 'ZZZZZZZZZZZZ';
    localStorage['badminton-tournament'] = JSON.stringify(saved);
  });
  await ana.reload();
  await expect(status(ana)).toHaveText('Not live');
  await expect(points(ana, first!)).toHaveText(['21', '10']);
  await server.close();
});

// Without a wait, the answer is there before the screen listens for changes.
const answerAtOnce = (page: Page, answers: { status: number; body?: string }[]) =>
  page.addInitScript((list) => {
    window.fetch = async () => {
      const { status, body } = list.length > 1 ? list.shift()! : list[0]!;
      return new Response(body ?? null, { status });
    };
  }, answers);

test('shows an answer that comes before the screen is ready', async ({ page: ana, browser }) => {
  const server = await serve(4600);
  const code = await drawAndGoLive(ana, server.url);
  const first = await ana.locator('[data-match]').first().getAttribute('data-match');
  await ana.goto('about:blank');

  const ben = await newPhone(browser);
  await ben.goto(`${server.url}#/join/${code}`);
  await expect(status(ben)).toHaveText('Live');
  await addFinished(ben, first!, 21, 10);
  const ask = async () => {
    const response = await ben.request.post('http://localhost:8787/', { data: JSON.stringify({ code: code.replaceAll('-', ''), rev: 0 }), headers: { 'Content-Type': 'text/plain' } });
    return response.text();
  };
  await expect.poll(ask).toContain('21');
  const newest = await ask();

  // Only the first answer has the scores, so a later one can't put them on the screen.
  await answerAtOnce(ana, [{ status: 200, body: newest }, { status: 200, body: JSON.stringify({ rev: JSON.parse(newest).rev, saved: false }) }]);
  await ana.goto(server.url);
  await expect(points(ana, first!)).toHaveText(['21', '10']);
  await expect(status(ana)).toHaveText('Live');

  await answerAtOnce(ben, [{ status: 404 }]);
  await ben.reload();
  await expect(status(ben)).toHaveText('Not live');
  await server.close();
});
