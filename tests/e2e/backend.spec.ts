import { expect, test, type APIRequestContext } from '@playwright/test';

const URL = 'http://localhost:8787/';
const letters = () => Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
const newCode = () => letters() + letters();

async function send(request: APIRequestContext, body: unknown) {
  const response = await request.post(URL, { headers: { 'Content-Type': 'text/plain' }, data: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: response.status(), body: await response.json(), headers: response.headers() };
}

test('a phone can only save over the version it has seen', async ({ request }) => {
  const code = newCode();
  expect(await send(request, { code, rev: 0, doc: 'one' })).toMatchObject({ status: 200, body: { rev: 1, saved: true } });
  expect((await send(request, { code, rev: 1, doc: 'two' })).body).toEqual({ rev: 2, saved: true });
  expect((await send(request, { code, rev: 1, doc: 'late' })).body).toEqual({ rev: 2, doc: 'two', saved: false });
  expect((await send(request, { code, rev: 0, doc: 'again' })).body).toEqual({ rev: 2, doc: 'two', saved: false });
  expect((await send(request, { code, rev: 0 })).body).toEqual({ rev: 2, doc: 'two', saved: false });
  expect((await send(request, { code, rev: 2 })).body).toEqual({ rev: 2, saved: false });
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

test('refuses what it should', async ({ request }) => {
  const code = newCode();
  expect((await send(request, { code, rev: 0 })).status).toBe(404);
  expect((await send(request, { code, rev: 7, doc: 'lost' })).status).toBe(404);
  for (const bad of ['', 'null', '[]', '{', { code: 'short', rev: 0 }, { code, rev: -1 }, { code, rev: 0, doc: 5 }, { code: `${code}' OR 1=1`, rev: 0 }]) {
    expect((await send(request, bad)).status, JSON.stringify(bad)).toBe(400);
  }
  expect((await send(request, { code, rev: 0, doc: 'x'.repeat(100_001) })).status).toBe(413);
  expect((await request.put(URL, { data: '' })).status()).toBe(405);
  expect((await send(request, { code, rev: 0 })).headers['access-control-allow-origin']).toBe('*');
});
