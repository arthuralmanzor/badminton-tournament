import { expect as baseExpect, test, type Browser, type Page } from '@playwright/test';
import { preview } from 'vite';
import { groupMatches, newTournament } from './server';

// A change can take one round of asking, which is 4 seconds.
const expect = baseExpect.configure({ timeout: 12_000 });

const tab = (page: Page, name: string) => page.getByRole('link', { name }).click();
const dialog = (page: Page) => page.getByRole('dialog');
const status = (page: Page) => page.locator('.live-status');
const points = (page: Page, id: string) => page.locator(`[data-match="${id}"] .points`);
const scores = (page: Page) => page.locator('.half-score');
const played = (page: Page) => page.locator('.progress span').first();

async function serve(port: number) {
  const server = await preview({ configFile: false, logLevel: 'silent', preview: { host: 'localhost', port } });
  return { url: server.resolvedUrls!.local[0]!, close: () => server.close() };
}

const newPhone = async (browser: Browser) => (await browser.newContext()).newPage();

/** Runs in the page before the app does, so not even the first request of a reload gets out. */
const cutOff = () => {
  const send = window.fetch;
  window.fetch = (...request) => (localStorage.getItem('no-connection') ? Promise.reject(new TypeError('Failed to fetch')) : send(...request));
};

// Playwright's own offline mode can let a request out while a page reloads.
async function loseConnection(page: Page) {
  await page.addInitScript(cutOff);
  await page.evaluate(cutOff);
  await page.evaluate(() => localStorage.setItem('no-connection', 'yes'));
  await page.context().setOffline(true);
}

async function reconnect(page: Page) {
  await page.evaluate(() => localStorage.removeItem('no-connection'));
  await page.context().setOffline(false);
}

const PASSCODE = '2468';

async function enterPasscode(page: Page, pass = PASSCODE) {
  await dialog(page).getByLabel('Passcode').fill(pass);
  await dialog(page).getByRole('button', { name: 'Keep score' }).click();
}

/** Opens the link that everyone gets, and keeps score with the passcode. */
async function joinToScore(page: Page, link: string) {
  await page.goto(link);
  await page.getByRole('button', { name: 'Keep score' }).click();
  await enterPasscode(page);
  await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
}

const scoringCode = (page: Page) => page.evaluate(() => JSON.parse(localStorage['badminton-tournament']).live.code as string);

/** Returns the code in the link for everyone. */
async function drawAndGoLive(page: Page, url: string): Promise<string> {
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
  await joinToScore(ben, `${server.url}#/join/${code}`);
  const ids = await groupMatches(ben);
  await expect(status(ben)).toHaveText('Live');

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
    await expect(played(ana)).toHaveText('1 of 16 played');
    await reconnect(ben);
    for (const page of [ana, ben]) {
      await expect(played(page)).toHaveText('3 of 16 played');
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
    for (const page of [ana, ben]) await expect(played(page)).toHaveText('12 of 16 played');
    await Promise.all([addFinished(ana, 'sf1', 31, 20), addFinished(ben, 'sf2', 25, 31)]);
    for (const page of [ana, ben]) await expect(played(page)).toHaveText('14 of 16 played');
    await Promise.all([addFinished(ana, 'final', 31, 29), addFinished(ben, 'third', 12, 31)]);
    for (const page of [ana, ben]) await expect(page.getByRole('heading', { name: 'All matches played' })).toBeVisible();
    for (const page of [ana, ben]) await tab(page, 'Standings');
    const podium = await ana.locator('.podium').innerText();
    await expect(ben.locator('.podium')).toHaveText(await ana.locator('.podium').textContent() ?? '');
    expect(podium).toContain('Winners');
  });
  await server.close();
});

test('the link only lets people watch, until they enter the passcode', async ({ page: ana, browser }) => {
  const server = await serve(4799);
  const code = await drawAndGoLive(ana, server.url);
  const link = `${server.url}#/join/${code}`;
  const first = await ana.locator('[data-match]').first().getAttribute('data-match');

  const fan = await newPhone(browser);
  await fan.goto(link);
  await expect(status(fan)).toHaveText('Live');
  await expect(fan.getByRole('button', { name: 'More' })).toHaveCount(0);
  await expect(fan.getByText('Start', { exact: true })).toHaveCount(0);

  await ana.locator(`[data-match="${first}"]`).click();
  for (const side of ['a', 'b', 'a']) await ana.locator(`[data-side=${side}]`).click();
  await fan.locator(`[data-match="${first}"]`).click();
  await expect(scores(fan)).toHaveText(['2', '1'], { timeout: 20_000 });
  for (const side of ['a', 'b']) await expect(fan.locator(`[data-side=${side}]`)).toBeDisabled();
  for (const name of ['Undo', 'Swap sides', 'Match options', 'Take over']) await expect(fan.getByRole('button', { name })).toHaveCount(0);

  await fan.reload();
  await fan.getByRole('button', { name: 'Only watching. Keep score?' }).click();
  await enterPasscode(fan, '12');
  await expect(dialog(fan)).toContainText('A passcode has 4 to 8 digits.');
  await enterPasscode(fan, '1111');
  await expect(dialog(fan)).toContainText('That passcode is wrong.');
  await loseConnection(fan);
  await enterPasscode(fan);
  await expect(dialog(fan)).toContainText("The live scores can't be reached.");
  await reconnect(fan);
  await dialog(fan).getByRole('button', { name: 'Cancel' }).click();
  await expect(fan.locator('[data-side=a]')).toBeDisabled();
  await fan.getByRole('button', { name: 'Only watching. Keep score?' }).click();
  await enterPasscode(fan);
  await fan.getByText('Another phone is scoring. Take over?').click();
  await fan.locator('[data-side=a]').click();
  await expect(scores(ana)).toHaveText(['3', '1']);

  // A phone that keeps score stays one when it opens the link, and can change the passcode.
  await ana.goto(link);
  await expect(status(ana)).toHaveText('Live');
  await expect(dialog(ana)).toHaveCount(0);
  await expect(ana.getByRole('button', { name: 'More' })).toBeVisible();
  await tab(ana, 'Setup');
  await ana.getByText('Live scores', { exact: true }).click();
  await ana.getByRole('button', { name: 'Change the passcode' }).click();
  await dialog(ana).getByLabel('New passcode').fill('13579');
  await dialog(ana).getByRole('button', { name: 'Change' }).click();
  await expect(ana.locator('.code').nth(1)).toHaveText('13579');
  await fan.getByRole('button', { name: 'Back to matches' }).click();
  await tab(fan, 'Setup');
  await fan.getByText('Live scores', { exact: true }).click();
  await expect(fan.locator('.code').nth(1)).toHaveText('13579');

  const other = await newPhone(browser);
  await other.goto(link);
  // Joining ends on Matches, so a tap before that would be undone.
  await expect(status(other)).toHaveText('Live');
  await tab(other, 'Setup');
  await expect(other.getByRole('heading', { name: 'Watching only' })).toBeVisible();
  await other.getByRole('button', { name: 'Keep score' }).click();
  await enterPasscode(other);
  await expect(dialog(other)).toContainText('That passcode is wrong.');
  await dialog(other).getByRole('button', { name: 'Cancel' }).click();
  await other.getByRole('button', { name: 'Stop watching' }).click();
  await expect(other.getByRole('button', { name: 'Join a tournament' })).toBeVisible();
  await other.reload();
  await expect(other.getByRole('button', { name: 'New tournament' })).toBeVisible();
  await server.close();
});

test('joining asks before it replaces scores, and leaving keeps them', async ({ page: ana, browser }) => {
  const server = await serve(4599);
  const code = await drawAndGoLive(ana, server.url);
  await expect(ana.locator('[data-match]:not(:disabled)')).toHaveCount(12);
  const [first, second, third] = await ana.locator('[data-match]').evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.match!)) as [string, string, string];
  await addFinished(ana, first, 21, 10);

  const cleo = await newPhone(browser);
  await cleo.goto(server.url);
  await cleo.getByText('Ready to use without a connection.').waitFor();
  const join = async (text: string) => {
    await cleo.getByRole('button', { name: 'Join a tournament' }).click();
    await dialog(cleo).getByLabel('Link or code').fill(text);
    await dialog(cleo).getByRole('button', { name: 'Join' }).click();
  };
  const dismiss = () => dialog(cleo).getByRole('button', { name: 'OK' }).click();
  await join('ABCD');
  await expect(dialog(cleo)).toContainText("That code isn't complete");
  await dismiss();
  await join('0000-0000');
  await expect(dialog(cleo)).toContainText('No tournament has this code');
  await dismiss();
  await loseConnection(cleo);
  await join(code);
  await expect(dialog(cleo)).toContainText('Joining needs a connection.');
  await dismiss();
  await reconnect(cleo);

  await newTournament(cleo);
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
  await expect(points(cleo, first)).toHaveText(['21', '10']);
  await expect(status(cleo)).toHaveText('Live');
  await cleo.getByRole('button', { name: 'Keep score' }).click();
  await enterPasscode(cleo);

  await tab(cleo, 'Setup');
  await cleo.getByText('Live scores', { exact: true }).click();
  await cleo.getByRole('button', { name: 'Leave live scores' }).click();
  await expect(status(cleo)).toHaveCount(0);
  await tab(cleo, 'Matches');
  await expect(points(cleo, first)).toHaveText(['21', '10']);
  await cleo.getByText('Finished', { exact: true }).click();
  await cleo.locator(`[data-match="${first}"]`).click();
  await expect(cleo.getByText('Scored on another phone.')).toHaveCount(0);

  // Back in with the same matches, the scores from the time without the others go to them.
  await cleo.goto(server.url);
  await addFinished(cleo, second, 21, 5);
  await addFinished(ana, third, 6, 21);
  await cleo.goto(link);
  await expect(dialog(cleo)).toContainText('This phone already has these matches.');
  await dialog(cleo).getByRole('button', { name: 'Only watch' }).click();
  await expect(dialog(cleo)).toContainText('It replaces everything on this phone, with 2 scores.');
  await dialog(cleo).getByRole('button', { name: 'Cancel' }).click();
  await cleo.goto(link);
  await enterPasscode(cleo);
  for (const page of [ana, cleo]) await expect(played(page)).toHaveText('3 of 16 played');

  // The backend forgot this tournament.
  await ana.evaluate(() => {
    const saved = JSON.parse(localStorage['badminton-tournament']);
    saved.live.code = 'ZZZZZZZZZZZZ';
    localStorage['badminton-tournament'] = JSON.stringify(saved);
  });
  await ana.reload();
  await expect(status(ana)).toHaveText('Not live');
  await expect(points(ana, first)).toHaveText(['21', '10']);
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
  await drawAndGoLive(ana, server.url);
  // Links from before there was a passcode have this code in them, and still work.
  const code = await scoringCode(ana);
  const first = await ana.locator('[data-match]').first().getAttribute('data-match');
  await ana.goto('about:blank');

  const ben = await newPhone(browser);
  await ben.goto(`${server.url}#/join/${code}`);
  await expect(status(ben)).toHaveText('Live');
  await addFinished(ben, first!, 21, 10);
  const ask = async () => {
    const response = await ben.request.post('http://localhost:8787/', { data: JSON.stringify({ code, rev: 0 }), headers: { 'Content-Type': 'text/plain' } });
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
