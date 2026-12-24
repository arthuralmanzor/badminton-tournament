import { useState } from 'preact/hooks';
import { makeCode, readCode, SCORE_LENGTH, WATCH_LENGTH } from '../core/codes';
import { changedItems, combine, onlyWatches, readShared, share, writeShared, type Live } from '../core/live';
import { sameDraw, type Choice } from '../core/merge';
import { newTournament, scoredCount } from '../core/tournament';
import { ConflictForm } from './ConflictForm';
import { ask, Modal, openDialog, tell } from './dialog';
import { go } from './route';
import { commit, current, currentLive, subscribe } from './store';
import { useUpdates } from './useUpdates';

// On a computer that runs the app itself, the backend runs there too.
const SERVER: string = location.hostname === 'localhost' ? 'http://localhost:8787' : (import.meta.env.VITE_LIVE_URL ?? '');

/** False when the app was built without the address of a backend. Everything else works the same. */
export const liveAvailable = SERVER !== '';

const EVERY = 4_000;
// Many more people watch than keep score, and the backend's free plan has a limit per day.
const EVERY_WATCHING = 10_000;
const PATIENCE = 8_000;

export type Connection =
  | 'connecting'
  | 'live'
  | 'offline'
  /** The backend no longer has this tournament. */
  | 'gone'
  /** Another phone saved something this version of the app can't read. */
  | 'outdated';

let connection: Connection = 'connecting';
const listeners = new Set<() => void>();

function setConnection(next: Connection) {
  if (next === connection) return;
  connection = next;
  listeners.forEach((listener) => listener());
}

function subscribeConnection(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useConnection(): Connection {
  useUpdates(subscribeConnection);
  return connection;
}

interface Answer {
  rev: number;
  saved: boolean;
  /** Only there when the phone's version isn't the latest. */
  doc?: string;
  /** The code for watching, for phones that keep score. */
  watch?: string;
}

/** Null when there's no tournament with this code. Fails when the backend can't be reached. */
async function call(code: string, rev: number, doc?: string): Promise<Answer | null> {
  // Sent as plain text, because a browser asks permission first for anything else, at twice the wait.
  const response = await fetch(SERVER, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ code, rev, doc }),
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The backend answered ${response.status}.`);
  return response.json();
}

/** Brings a newer shared copy in under this phone's unsent changes. */
async function takeIn(rev: number, doc: string) {
  const shared = readShared(doc);
  if (!shared.ok) return setConnection('outdated');
  if (onlyWatches(currentLive())) {
    commit(shared.value.tournament, { ...currentLive()!, rev, base: shared.value.tournament, by: shared.value.by });
    return setConnection('live');
  }
  let choices: Record<string, Choice> = {};
  for (;;) {
    // Read again every time, because a point can be scored while a question is open.
    const live = currentLive();
    if (!live) return;
    const { tournament, by } = shared.value;
    const result = combine(live.base, current(), tournament, (item) => by[item] === live.me, choices);
    if (result.conflicts.length === 0) {
      commit(result.tournament, { ...live, rev, base: tournament, by });
      if (result.left.length > 0) void tell('Changed on another phone', result.left.join(' '));
      return setConnection('live');
    }
    choices = {
      ...choices,
      ...(await openDialog<Record<string, Choice>>((done) => (
        <ConflictForm
          conflicts={result.conflicts}
          other="The other phone"
          note="Your choice goes to every phone."
          confirm="Use this score"
          onDone={done}
        />
      ))),
    };
  }
}

const unsent = ({ base }: Live) => base !== null && changedItems(base, current()).length > 0;

/** One exchange with the backend. True when there is more to send right away. */
async function exchange(): Promise<boolean> {
  const live = currentLive();
  if (!live) return false;
  const { code, rev, base } = live;
  const sent = current();
  const shared = base && unsent(live) ? share({ ...live, base }, sent) : null;
  const answer = await call(code, rev, shared ? writeShared(shared, new Date()) : undefined);
  if (currentLive()?.code !== code) return currentLive() !== null;
  if (!answer) {
    setConnection('gone');
    return false;
  }
  if (answer.watch && answer.watch !== live.watch) commit(current(), { ...currentLive()!, watch: answer.watch });
  if (shared && answer.saved) {
    commit(current(), { ...currentLive()!, rev: answer.rev, base: sent, by: shared.by });
    setConnection('live');
  } else if (answer.doc !== undefined) {
    await takeIn(answer.rev, answer.doc);
  } else {
    setConnection('live');
  }
  const now = currentLive();
  return now !== null && connection === 'live' && unsent(now);
}

const stopped = () => connection === 'gone' || connection === 'outdated';

let running = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function sync() {
  if (running || !currentLive() || stopped()) return;
  running = true;
  clearTimeout(timer);
  try {
    while (await exchange());
  } catch {
    setConnection('offline');
  }
  running = false;
  if (currentLive() && !stopped() && document.visibilityState === 'visible') {
    timer = setTimeout(sync, onlyWatches(currentLive()) ? EVERY_WATCHING : EVERY);
  }
}

function start(live: Pick<Live, 'code' | 'rev' | 'base'>, tournament = current()) {
  connection = 'connecting';
  commit(tournament, { ...live, watch: null, me: random(SCORE_LENGTH), by: {} });
  void sync();
}

const random = (length: number) => makeCode(crypto.getRandomValues(new Uint8Array(length)));

/** Shares this phone's tournament under a new code. Without a connection it goes out later. */
export const goLive = () => start({ code: random(SCORE_LENGTH), rev: 0, base: newTournament() });

/** Stops on this phone only. The scores stay here, and the others go on. */
export const leaveLive = () => commit(current(), null);

export async function joinLive(text: string): Promise<void> {
  if (!liveAvailable) return;
  const code = readCode(text);
  if (!code) return void (await tell("That code isn't complete", 'A code has 12 letters and numbers, like 7KQ2-M4XD-9TBA. A code for watching has 8.'));
  const before = currentLive();
  // A phone that keeps score already sees everything the code for watching shows.
  if (before?.code === code || before?.watch === code) return go('matches');
  let answer: Answer | null;
  try {
    answer = await call(code, 0);
  } catch {
    return void (await tell("The live scores can't be reached", 'Joining needs a connection. Try again once this phone has one. Nothing on it has changed.'));
  }
  if (answer?.doc === undefined) return void (await tell('No tournament has this code', 'Ask for the link again. Nothing on this phone has changed.'));
  const shared = readShared(answer.doc);
  if (!shared.ok) return void (await tell("This tournament can't be opened", `${shared.error} Close the app and open it again to update it.`));

  const here = current();
  const watch = code.length === WATCH_LENGTH;
  const theirs = shared.value.tournament;
  // What a phone only watched isn't its own, so there's nothing to lose.
  const own = !onlyWatches(before);
  if (own && here.draw && (watch || !sameDraw(here, theirs))) {
    const count = scoredCount(here);
    const yes = await ask({
      title: watch ? 'Only watch from now on?' : 'Join this tournament?',
      body: [
        `It replaces everything on this phone${count > 0 ? `, with ${count === 1 ? '1 score' : `${count} scores`}. Export a backup first if you may need them` : ''}.`,
        watch && "This phone then can't change scores.",
      ].filter(Boolean).join(' '),
      confirm: watch ? 'Watch' : 'Join',
      danger: count > 0,
    });
    if (!yes) return;
  }
  start({ code, rev: 0, base: null }, own && !watch ? current() : theirs);
  go('matches');
}

export async function askToJoin() {
  const text = await openDialog<string | null>((done) => <JoinForm onDone={done} />);
  if (text) await joinLive(text);
}

function JoinForm({ onDone }: { onDone: (text: string | null) => void }) {
  const [text, setText] = useState('');
  return (
    <Modal label="Join live scores" onCancel={() => onDone(null)}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onDone(text);
        }}
      >
        <h2>Join live scores</h2>
        <label class="join-field">
          <span>Link or code from the other phone</span>
          <input
            autoComplete="off"
            autoCapitalize="characters"
            spellcheck={false}
            value={text}
            onInput={(event) => setText(event.currentTarget.value)}
          />
        </label>
        <div class="modal-actions">
          <button type="button" class="button" onClick={() => onDone(null)}>Cancel</button>
          <button type="submit" class="button primary" disabled={text.trim() === ''}>Join</button>
        </div>
      </form>
    </Modal>
  );
}

export async function shareLink(code: string, title: string) {
  const url = `${location.origin}${location.pathname}#/join/${code}`;
  try {
    if (navigator.share) return await navigator.share({ title, url });
    await navigator.clipboard.writeText(url);
    await tell('Link copied', 'Paste it in a message to the people it is for.');
  } catch (error) {
    // AbortError means the share sheet was closed without picking anything.
    if ((error as Error).name !== 'AbortError') await tell('Send this link', url);
  }
}

if (liveAvailable) {
  // Sends every change as it happens, and looks for changes from other phones in between.
  subscribe(() => {
    const live = currentLive();
    if (live && unsent(live)) void sync();
  });
  window.addEventListener('online', () => void sync());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sync();
  });
  void sync();
}
