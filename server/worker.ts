import { isCode, isPasscode, makeCode, SCORE_LENGTH, WATCH_LENGTH } from '../src/core/codes';

/**
 * Keeps one shared copy of a tournament per code. It knows nothing about badminton: the phones
 * combine scores themselves, because they have to be able to do that without a connection. A
 * tournament also has a shorter code, which can only read it, and a passcode that turns it into the
 * longer one.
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
  watch: string;
  pass: string | null;
}

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
/** Anyone can reach this address, so new tournaments and their size have a limit. */
const NEW_PER_DAY = 50;
const MAX_LENGTH = 100_000;
/** A passcode is short, so guessing has a limit per tournament. */
const TRIES = 10;
const TRIES_WINDOW = 10 * 60 * 1000;

const answer = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' },
  });

async function create(db: Env['DB'], code: string, doc: string, pass: string | undefined, now: number): Promise<Row | null> {
  await db.prepare('DELETE FROM tournaments WHERE updated < ?').bind(now - KEEP_DAYS * DAY).run();
  return db
    .prepare(
      `INSERT INTO tournaments (code, rev, doc, created, updated, watch, pass)
       SELECT ?1, 1, ?2, ?3, ?3, ?6, nullif(?7, '') WHERE (SELECT count(*) FROM tournaments WHERE created > ?4) < ?5
       ON CONFLICT DO NOTHING RETURNING rev, doc, watch, pass`,
    )
    .bind(code, doc, now, now - DAY, NEW_PER_DAY, makeCode(crypto.getRandomValues(new Uint8Array(WATCH_LENGTH))), pass ?? '')
    .first<Row>();
}

/** Saves only over the version the phone has seen, so a phone can't overwrite scores it doesn't know. */
const replace = (db: Env['DB'], code: string, rev: number, doc: string, now: number) =>
  db
    .prepare('UPDATE tournaments SET rev = rev + 1, doc = ?, updated = ? WHERE code = ? AND rev = ? RETURNING rev, doc, watch, pass')
    .bind(doc, now, code, rev)
    .first<Row>();

const find = (db: Env['DB'], column: 'code' | 'watch', code: string) =>
  db.prepare(`SELECT rev, doc, watch, pass FROM tournaments WHERE ${column} = ?`).bind(code).first<Row>();

const setPasscode = (db: Env['DB'], code: string, pass: string) =>
  db.prepare('UPDATE tournaments SET pass = ?, tries = 0 WHERE code = ?').bind(pass, code).run();

/** Gives the code for keeping score to a phone that watches, in return for the passcode. */
async function unlock(db: Env['DB'], watch: string, pass: string, now: number): Promise<Response> {
  // Counted before it is compared, so many tries at once can't get past the limit.
  const row = await db
    .prepare(
      `UPDATE tournaments SET
         tries = CASE WHEN tries_from > ?2 THEN tries + 1 ELSE 1 END,
         tries_from = CASE WHEN tries_from > ?2 THEN tries_from ELSE ?3 END
       WHERE watch = ?1 AND pass IS NOT NULL AND (tries < ?4 OR tries_from <= ?2) RETURNING code, pass`,
    )
    .bind(watch, now - TRIES_WINDOW, now, TRIES)
    .first<{ code: string; pass: string }>();
  if (!row) {
    const found = await find(db, 'watch', watch);
    if (!found) return answer(404, { error: 'No tournament has this code.' });
    return found.pass === null ? answer(409, { error: 'No passcode is set.' }) : answer(429, { error: 'Too many wrong tries.' });
  }
  if (row.pass !== pass) return answer(403, { error: 'Wrong passcode.' });
  await db.prepare('UPDATE tournaments SET tries = 0 WHERE watch = ?').bind(watch).run();
  return answer(200, { code: row.code, pass });
}

export default {
  async fetch(request: Request, { DB }: Env): Promise<Response> {
    if (request.method === 'GET') return answer(200, { running: true });
    if (request.method !== 'POST') return answer(405, { error: 'Only POST is supported.' });
    const text = await request.text();
    if (text.length > MAX_LENGTH) return answer(413, { error: 'Too large.' });

    let body: { code?: unknown; rev?: unknown; doc?: unknown; pass?: unknown } | null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const { code, rev, doc, pass } = body ?? {};
    const valid =
      typeof code === 'string' && (isCode(code, SCORE_LENGTH) || isCode(code, WATCH_LENGTH)) &&
      typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 &&
      (doc === undefined || typeof doc === 'string') &&
      (pass === undefined || (typeof pass === 'string' && isPasscode(pass)));
    if (!valid) return answer(400, { error: 'Not a valid request.' });

    const watching = code.length === WATCH_LENGTH;
    if (watching && doc !== undefined) return answer(403, { error: 'This code is only for watching.' });

    const now = Date.now();
    if (watching && pass !== undefined) return unlock(DB, code, pass, now);

    if (pass !== undefined) await setPasscode(DB, code, pass);
    if (doc !== undefined) {
      const saved = await (rev === 0 ? create(DB, code, doc, pass, now) : replace(DB, code, rev, doc, now));
      if (saved) return answer(200, { rev: saved.rev, saved: true, watch: saved.watch, pass: saved.pass });
    }
    const latest = await find(DB, watching ? 'watch' : 'code', code);
    if (latest) {
      const news = latest.rev === rev ? {} : { doc: latest.doc };
      return answer(200, { rev: latest.rev, saved: false, ...news, ...(watching ? {} : { watch: latest.watch, pass: latest.pass }) });
    }
    return doc !== undefined && rev === 0
      ? answer(429, { error: 'Too many new tournaments today.' })
      : answer(404, { error: 'No tournament has this code.' });
  },
};
