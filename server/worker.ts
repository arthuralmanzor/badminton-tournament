/**
 * Keeps one shared copy of a tournament per code. It knows nothing about badminton: the phones
 * combine scores themselves, because they have to be able to do that without a connection.
 */

interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}

interface Env {
  DB: { prepare(sql: string): Statement };
}

interface Row {
  rev: number;
  doc: string;
}

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
/** Anyone can reach this address, so new tournaments and their size have a limit. */
const NEW_PER_DAY = 50;
const MAX_LENGTH = 100_000;

const answer = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
  });

async function create(db: Env['DB'], code: string, doc: string, now: number): Promise<Row | null> {
  await db.prepare('DELETE FROM tournaments WHERE updated < ?').bind(now - KEEP_DAYS * DAY).run();
  return db
    .prepare(
      `INSERT INTO tournaments (code, rev, doc, created, updated)
       SELECT ?1, 1, ?2, ?3, ?3 WHERE (SELECT count(*) FROM tournaments WHERE created > ?4) < ?5
       ON CONFLICT DO NOTHING RETURNING rev, doc`,
    )
    .bind(code, doc, now, now - DAY, NEW_PER_DAY)
    .first<Row>();
}

/** Saves only over the version the phone has seen, so a phone can't overwrite scores it doesn't know. */
const replace = (db: Env['DB'], code: string, rev: number, doc: string, now: number) =>
  db
    .prepare('UPDATE tournaments SET rev = rev + 1, doc = ?, updated = ? WHERE code = ? AND rev = ? RETURNING rev, doc')
    .bind(doc, now, code, rev)
    .first<Row>();

export default {
  async fetch(request: Request, { DB }: Env): Promise<Response> {
    if (request.method === 'GET') return answer(200, { running: true });
    if (request.method !== 'POST') return answer(405, { error: 'Only POST is supported.' });
    const text = await request.text();
    if (text.length > MAX_LENGTH) return answer(413, { error: 'Too large.' });

    let body: { code?: unknown; rev?: unknown; doc?: unknown } | null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const { code, rev, doc } = body ?? {};
    const valid =
      typeof code === 'string' && /^[0-9A-Z]{12}$/.test(code) &&
      typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 &&
      (doc === undefined || typeof doc === 'string');
    if (!valid) return answer(400, { error: 'Not a valid request.' });

    if (doc !== undefined) {
      const now = Date.now();
      const saved = await (rev === 0 ? create(DB, code, doc, now) : replace(DB, code, rev, doc, now));
      if (saved) return answer(200, { rev: saved.rev, saved: true });
    }
    const latest = await DB.prepare('SELECT rev, doc FROM tournaments WHERE code = ?').bind(code).first<Row>();
    if (latest) return answer(200, latest.rev === rev ? { rev, saved: false } : { ...latest, saved: false });
    return doc !== undefined && rev === 0
      ? answer(429, { error: 'Too many new tournaments today.' })
      : answer(404, { error: 'No tournament has this code.' });
  },
};
