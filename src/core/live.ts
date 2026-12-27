import { makeBackup, readBackup } from './backup';
import { WATCH_LENGTH } from './codes';
import { continues, sameDraw, sameScore, type Choice, type Conflict } from './merge';
import { hasScore, scoreOf } from './scoring';
import { allMatches, lockedBy, matchName, scoredCount } from './tournament';
import { fail, ok, type Play, type Result, type Tournament } from './types';

/** What the phones share. `by` says which phone last changed each match, and the setup. */
export interface Shared {
  tournament: Tournament;
  by: Record<string, string>;
}

/** How a phone that joined stands against the shared copy. */
export interface Live {
  code: string;
  /** The code that lets others watch. Null until the backend has told it, and on a phone that only watches. */
  watch: string | null;
  /** What someone who watches types to keep score. Null when none is set, and on a phone that only watches. */
  pass: string | null;
  /** A passcode chosen on this phone that the backend doesn't have yet. */
  newPass: string | null;
  /** This phone, as a random id. */
  me: string;
  /** The last version this phone has seen. */
  rev: number;
  /** The tournament in that version. Null right after joining, before anything has come in. */
  base: Tournament | null;
  by: Record<string, string>;
}

export const SETUP = 'setup';

export function same(x: unknown, y: unknown): boolean {
  if (x === y) return true;
  if (typeof x !== 'object' || typeof y !== 'object' || !x || !y) return false;
  const [one, other] = [x, y] as [Record<string, unknown>, Record<string, unknown>];
  const keys = Object.keys(one);
  return keys.length === Object.keys(other).length && keys.every((key) => same(one[key], other[key]));
}

const sameSetup = (x: Tournament, y: Tournament) => same([x.config, x.draw], [y.config, y.draw]);

/** Delaying a match changes only the order, so it can go together with another phone's new name or time. */
const orderOf = ({ draw }: Tournament) => draw && [draw.matches, draw.reversed];
const withoutOrder = ({ config, draw }: Tournament) => [config, draw && [draw.id, draw.groups, draw.lots]];

/** This phone's setup on top of the shared one, or why it can't be. Null when there's nothing to add. */
function combineSetup(before: Tournament, mine: Tournament, theirs: Tournament, own: boolean): Result<Tournament> | null {
  const [setup, order] = [withoutOrder, orderOf].map((part) => {
    const [was, here, there] = [part(before), part(mine), part(theirs)];
    const changed = !same(was, here) && !same(here, there);
    return { changed, refused: changed && !own && !same(was, there) };
  }) as [{ changed: boolean; refused: boolean }, { changed: boolean; refused: boolean }];
  if (!setup.changed && !order.changed) return null;
  const { config, draw } = setup.changed ? mine : theirs;
  const { matches, reversed } = (order.changed ? mine : theirs).draw ?? {};
  const plays = sameDraw(mine, theirs) ? theirs.plays : {};
  const next = { config, draw: draw && { ...draw, matches: matches ?? draw.matches, reversed: reversed ?? draw.reversed }, plays };
  if (!setup.refused && !order.refused && isValid(next)) return ok(next);
  return fail(
    setup.changed
      ? 'Your last change in Setup was left out, because another phone changed the tournament first.'
      : 'Your delay was left out, because another phone changed the order of the matches first.',
  );
}

/** The matches, and the setup, that this phone changed since the version it last saw. */
export function changedItems(base: Tournament, mine: Tournament): string[] {
  const before = sameDraw(base, mine) ? base.plays : {};
  const ids = [...new Set([...Object.keys(before), ...Object.keys(mine.plays)])];
  return [...(sameSetup(base, mine) ? [] : [SETUP]), ...ids.filter((id) => !same(before[id], mine.plays[id]))];
}

/** Marks this phone's changes as its own, ready to send. */
export function share(live: Live & { base: Tournament }, mine: Tournament): Shared {
  const kept = sameDraw(live.base, mine) ? live.by : {};
  const changed = changedItems(live.base, mine).map((item) => [item, live.me]);
  return { tournament: mine, by: { ...kept, ...Object.fromEntries(changed) } };
}

export const writeShared = ({ tournament, by }: Shared, now: Date) => makeBackup(tournament, now, { by });

export function readShared(doc: string): Result<Shared> {
  const backup = readBackup(doc);
  if (!backup.ok) return backup;
  return ok({ tournament: backup.value.tournament, by: phones((JSON.parse(doc) as { by?: unknown }).by) });
}

const phones = (by: unknown) =>
  Object.fromEntries(Object.entries(by ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));

/** Reads what was saved next to the scores. Anything odd means starting over from the shared copy. */
export function readLive(saved: string): Live | null {
  const { live } = JSON.parse(saved) as { live?: Partial<Live> | null };
  if (typeof live?.code !== 'string' || typeof live.me !== 'string') return null;
  const { code, me, rev, by } = live;
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const codes = { code, watch: text(live.watch), pass: text(live.pass), newPass: text(live.newPass) };
  const base = live.base ? readBackup(makeBackup(live.base, new Date(0))) : null;
  if (!base?.ok || !Number.isInteger(rev)) return { ...codes, me, rev: 0, base: null, by: {} };
  return { ...codes, me, rev: rev!, base: base.value.tournament, by: phones(by) };
}

const isValid = (t: Tournament) => readBackup(makeBackup(t, new Date(0))).ok;

export interface Combined {
  tournament: Tournament;
  /** Matches scored differently on two phones, for someone to choose between. */
  conflicts: Conflict[];
  /** What this phone had that couldn't be kept, in words. */
  left: string[];
}

function withPlay(t: Tournament, id: string, play: Play | undefined): Tournament {
  const { [id]: _, ...others } = t.plays;
  return { ...t, plays: play ? { ...others, [id]: play } : others };
}

/**
 * Puts this phone's unsent changes on top of the shared copy. `own` says that the shared copy of an
 * item came from this phone, which happens when the answer to a save got lost on the way back.
 */
export function combine(
  base: Tournament | null,
  mine: Tournament,
  theirs: Tournament,
  own: (item: string) => boolean,
  choices: Record<string, Choice> = {},
): Combined {
  if (!base && !sameDraw(mine, theirs)) return { tournament: theirs, conflicts: [], left: [] };
  const before = base ?? { ...mine, plays: {} };
  const conflicts: Conflict[] = [];
  const left: string[] = [];

  let t = theirs;
  const setup = combineSetup(before, mine, theirs, own(SETUP));
  if (setup?.ok) t = setup.value;
  else if (setup) left.push(setup.error);
  if (mine.draw && !sameDraw(mine, t)) {
    if (scoredCount(mine) > 0) left.push('The draw was changed on another phone, so the scores from the old draw are gone.');
    return { tournament: t, conflicts, left };
  }

  // In playing order, so the results that decide the semifinals are in place before those are compared.
  const pairsHere = new Map(allMatches(mine).map((match) => [match.id, [match.a.pair, match.b.pair]]));
  for (const { id } of allMatches(t)) {
    const [was, here, there] = [before.plays[id], mine.plays[id], t.plays[id]];
    if (same(was, here) || same(here, there)) continue;
    const bothChanged = !same(was, there) && !own(id);
    if (bothChanged && !hasScore(here)) continue;
    if (bothChanged && here && there && (sameScore(here, there) || continues(here, there))) continue;

    const match = allMatches(t).find((m) => m.id === id)!;
    const next = withPlay(t, id, here);
    if (lockedBy(t, match.stage) || !same(pairsHere.get(id), [match.a.pair, match.b.pair]) || !isValid(next)) {
      const { a, b } = scoreOf(here);
      left.push(`${matchName(mine, allMatches(mine).find((m) => m.id === id)!)}, ${a}–${b} on this phone, was left out, because another phone changed the matches around it first.`);
      continue;
    }
    if (bothChanged && here && there && hasScore(there) && !continues(there, here)) {
      if (!choices[id]) conflicts.push({ match, mine: here, theirs: there });
      if (choices[id] !== 'mine') continue;
    }
    t = next;
  }
  return { tournament: t, conflicts, left };
}

/** True while another phone was the last to score a match, so two phones don't both count the same rally. */
export function scoredElsewhere({ base, by, me }: Live, t: Tournament, id: string): boolean {
  return hasScore(t.plays[id]) && by[id] !== undefined && by[id] !== me && same(base?.plays[id], t.plays[id]);
}

/** True for a phone that joined with the code for watching. It never changes anything. */
export const onlyWatches = (live: Live | null) => live?.code.length === WATCH_LENGTH;
