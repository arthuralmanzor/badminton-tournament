import { makeBackup, readBackup } from './backup';
import { continues, sameDraw, sameScore, type Choice, type Conflict } from './merge';
import { hasScore, scoreOf } from './scoring';
import { allMatches, lockedBy, matchName, scoredCount } from './tournament';
import { ok, type Play, type Result, type Tournament } from './types';

/** What the phones share. `by` says which phone last changed each match, and the setup. */
export interface Shared {
  tournament: Tournament;
  by: Record<string, string>;
}

/** How a phone that joined stands against the shared copy. */
export interface Live {
  code: string;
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
  const base = live.base ? readBackup(makeBackup(live.base, new Date(0))) : null;
  if (!base?.ok || !Number.isInteger(rev)) return { code, me, rev: 0, base: null, by: {} };
  return { code, me, rev: rev!, base: base.value.tournament, by: phones(by) };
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
  if (!sameSetup(before, mine) && !sameSetup(mine, theirs)) {
    const next = { ...mine, plays: sameDraw(mine, theirs) ? theirs.plays : {} };
    if ((sameSetup(before, theirs) || own(SETUP)) && isValid(next)) t = next;
    else left.push('Your last change in Setup was left out, because another phone changed the tournament first.');
  }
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

// Without I, L, O and U, so a code read out loud or written down can't be mistaken.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 12;

export const makeCode = (bytes: Uint8Array) => [...bytes.slice(0, CODE_LENGTH)].map((byte) => LETTERS[byte % 32]).join('');

export const showCode = (code: string) => code.match(/.{4}/g)!.join('-');

/** Reads a code out of a link, or as someone typed it. */
export function readCode(text: string): string | null {
  const code = text
    .replace(/^.*#\/join\//s, '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return code.length === CODE_LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : null;
}
