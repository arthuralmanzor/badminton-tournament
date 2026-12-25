import { expect, test, type APIRequestContext } from '@playwright/test';
import { makeCode } from '../../src/core/codes';

const URL = 'http://localhost:8787/';
const newCode = () => makeCode(crypto.getRandomValues(new Uint8Array(12)));

async function send(request: APIRequestContext, body: unknown) {
  const response = await request.post(URL, { headers: { 'Content-Type': 'text/plain' }, data: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: response.status(), body: await response.json(), headers: response.headers() };
}

test('a phone can only save over the version it has seen', async ({ request }) => {
  const code = newCode();
  expect(await send(request, { code, rev: 0, doc: 'one' })).toMatchObject({ status: 200, body: { rev: 1, saved: true } });
  const { watch } = (await send(request, { code, rev: 0 })).body;
  expect((await send(request, { code, rev: 1, doc: 'two' })).body).toEqual({ rev: 2, saved: true, watch, pass: null });
  expect((await send(request, { code, rev: 1, doc: 'late' })).body).toEqual({ rev: 2, doc: 'two', saved: false, watch, pass: null });
  expect((await send(request, { code, rev: 0, doc: 'again' })).body).toEqual({ rev: 2, doc: 'two', saved: false, watch, pass: null });
  expect((await send(request, { code, rev: 0 })).body).toEqual({ rev: 2, doc: 'two', saved: false, watch, pass: null });
  expect((await send(request, { code, rev: 2 })).body).toEqual({ rev: 2, saved: false, watch, pass: null });
});

test('of many phones saving at once, exactly one gets through', async ({ request }) => {
  const code = newCode();
  await send(request, { code, rev: 0, doc: 'start' });
  const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => send(request, { code, rev: 1, doc: `phone ${i}` })));
  expect(answers.filter(({ body }) => body.saved)).toHaveLength(1);
  const { body } = await send(request, { code, rev: 0 });
  expect(body.rev).toBe(2);
  expect(answers.findIndex((answer) => answer.body.saved)).toBe(Number(body.doc.split(' ')[1]));
});

test('the code for watching reads the tournament, and can never change it', async ({ request }) => {
  const code = newCode();
  const { watch } = (await send(request, { code, rev: 0, doc: 'one' })).body;
  expect(watch).toMatch(/^[0-9A-Z]{8}$/);
  expect((await send(request, { code: watch, rev: 0 })).body).toEqual({ rev: 1, doc: 'one', saved: false });
  expect((await send(request, { code: watch, rev: 1 })).body).toEqual({ rev: 1, saved: false });
  for (const rev of [0, 1]) expect((await send(request, { code: watch, rev, doc: 'fake' })).status).toBe(403);
  await send(request, { code, rev: 1, doc: 'two' });
  expect((await send(request, { code: watch, rev: 1 })).body).toEqual({ rev: 2, doc: 'two', saved: false });
  expect((await send(request, { code: '00000000', rev: 0 })).status).toBe(404);
});

test('the passcode gives the code for keeping score, and guessing it has a limit', async ({ request }) => {
  const code = newCode();
  const made = (await send(request, { code, rev: 0, doc: 'one', pass: '2468' })).body;
  expect(made).toMatchObject({ rev: 1, saved: true, pass: '2468' });
  const { watch } = made;
  const enter = async (pass: string) => send(request, { code: watch, rev: 0, pass });
  expect((await send(request, { code: watch, rev: 0 })).body).toEqual({ rev: 1, doc: 'one', saved: false });
  expect(await enter('2468')).toMatchObject({ status: 200, body: { code, pass: '2468' } });
  expect(await enter('1111')).toMatchObject({ status: 403, body: { error: 'Wrong passcode.' } });
  expect((await send(request, { code: '00000000', rev: 0, pass: '2468' })).status).toBe(404);

  // The right one starts the count again. Many guesses at the same moment count one by one.
  await enter('2468');
  const guesses = await Promise.all(Array.from({ length: 15 }, (_, i) => enter(String(3000 + i))));
  expect(guesses.filter(({ status }) => status === 403)).toHaveLength(10);
  expect(guesses.filter(({ status }) => status === 429)).toHaveLength(5);
  expect((await enter('2468')).status).toBe(429);

  // Who keeps score goes on, and a new passcode opens it again.
  expect((await send(request, { code, rev: 1, doc: 'two' })).body).toMatchObject({ rev: 2, saved: true });
  expect((await send(request, { code, rev: 2, pass: '1357' })).body).toEqual({ rev: 2, saved: false, watch, pass: '1357' });
  expect((await enter('2468')).status).toBe(403);
  expect((await enter('1357')).body).toEqual({ code, pass: '1357' });
});

test('a tournament without a passcode lets nobody in, until one is set', async ({ request }) => {
  const code = newCode();
  const { watch } = (await send(request, { code, rev: 0, doc: 'one' })).body;
  expect((await send(request, { code: watch, rev: 0, pass: '0000' })).status).toBe(409);
  await send(request, { code, rev: 1, pass: '0000' });
  expect((await send(request, { code: watch, rev: 0, pass: '0000' })).body).toEqual({ code, pass: '0000' });
});

test('refuses what it should', async ({ request }) => {
  const code = newCode();
  expect((await send(request, { code, rev: 0 })).status).toBe(404);
  expect((await send(request, { code, rev: 7, doc: 'lost' })).status).toBe(404);
  for (const bad of ['', 'null', '[]', '{', { code: 'short', rev: 0 }, { code, rev: -1 }, { code, rev: 0, doc: 5 }, { code: `${code}' OR 1=1`, rev: 0 }, { code, rev: 0, pass: 1234 }, { code, rev: 0, pass: 'word' }, { code, rev: 0, pass: '123' }]) {
    expect((await send(request, bad)).status, JSON.stringify(bad)).toBe(400);
  }
  expect((await send(request, { code, rev: 0, doc: 'x'.repeat(100_001) })).status).toBe(413);
  expect((await request.put(URL, { data: '' })).status()).toBe(405);
  expect((await send(request, { code, rev: 0 })).headers['access-control-allow-origin']).toBe('*');
});
