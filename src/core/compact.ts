/**
 * The scores of a tournament in as few letters as possible. They go from phone to phone as a QR
 * code, and one with fewer squares is read sooner and from further away.
 */
import { makeBackup, readBackup } from './backup';
import { pairing } from './draw';
import { OTHER_PAIRS } from './merge';
import { hasScore } from './scoring';
import { allMatches } from './tournament';
import { fail, ok, type Play, type Result, type Rules, type Tournament } from './types';

/** Version 2 is for random partners. It also tells whether both phones have the same pairs. */
const VERSION = 2;
const versionFor = ({ config }: Tournament) => (config.partners === 'random' ? 2 : 1);
const SWAPPED = 1;
const TYPED = 2;
const CHANGED_ENDS = 4;
// An app from before this one skips it, and still reads the score.
const BY_DEFAULT = 8;

/** Four bytes that stand for all of these. */
function fingerprint(bytes: number[]): number[] {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return [24, 16, 8, 0].map((shift) => (hash >>> shift) & 255);
}

const markOf = (text: string) => fingerprint([...text].map((letter) => letter.charCodeAt(0)));

/** Two bytes for the draw. The other two cover the pairs as well, which can change after a random draw. */
const drawMark = ({ draw, config }: Tournament) => [...markOf(draw!.id).slice(0, 2), ...markOf(draw!.id + pairing(config)).slice(2)];

/** At the end of a code, so one that lost or changed a letter on the way is refused. */
const checksum = (bytes: number[]) => fingerprint(bytes).slice(2);

/** The matches in an order that doesn't depend on the times or courts, which can differ per phone. */
const matchIds = (t: Tournament) => allMatches(t).map((match) => match.id).sort();

/** Eight rallies in a byte. */
function packLog(log: string): number[] {
  const bytes = Array.from({ length: Math.ceil(log.length / 8) }, () => 0);
  [...log].forEach((side, i) => side === 'b' && (bytes[i >> 3]! |= 1 << (i & 7)));
  return [log.length, ...bytes];
}

function packPlay({ log, changedEndsAfter, swapped, typed, byDefault }: Play): number[] {
  const ends = changedEndsAfter === null ? [] : [changedEndsAfter];
  const marks = (swapped ? SWAPPED : 0) | (typed ? TYPED : 0) | (ends.length ? CHANGED_ENDS : 0) | (byDefault ? BY_DEFAULT : 0);
  return [marks, ...(typed ?? [...ends, ...packLog(log)])];
}

export function packScores(t: Tournament): string {
  const { group, knockout } = t.config;
  const scored = matchIds(t).flatMap((id, i) => (hasScore(t.plays[id]) ? [i, ...packPlay(t.plays[id]!)] : []));
  const bytes = [versionFor(t), ...drawMark(t), group.target, group.changeEndsAt, knockout.target, knockout.changeEndsAt, ...scored];
  return btoa(String.fromCharCode(...bytes, ...checksum(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toBytes(text: string): number[] | null {
  try {
    return [...atob(text.replace(/-/g, '+').replace(/_/g, '/'))].map((letter) => letter.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The other phone's scores, as a copy of this phone's tournament that holds only those. */
export function unpackScores(text: string, mine: Tournament): Result<Tournament> {
  const damaged = fail<Tournament>('The code is damaged.');
  const all = toBytes(text) ?? [];
  const bytes = all.slice(0, -2);
  if (bytes.length === 0 || checksum(bytes).join() !== all.slice(-2).join()) return damaged;
  let at = 0;
  // Past the end this gives NaN, which the check at the bottom refuses.
  const next = () => bytes[at++] ?? Number.NaN;

  const version = next();
  if (version > VERSION) return fail('The other phone has a newer version of the app. Close the app here and open it again to update it.');
  if (!(version >= 1)) return damaged;
  const draw = [next(), next(), next(), next()];
  const differs = mine.draw ? drawMark(mine).findIndex((byte, i) => byte !== draw[i]) : 0;
  const random = mine.config.partners === 'random';
  if (differs !== -1 && (differs < 2 || !random)) return fail('The other phone has a different draw.');
  if (version < versionFor(mine)) return fail('The other phone has an older version of the app. Close the app there and open it again to update it.');
  if (differs !== -1) return fail(OTHER_PAIRS);

  const rules = (own: Rules): Rules => ({ ...own, target: next(), changeEndsAt: next() });
  const config = { ...mine.config, group: rules(mine.config.group), knockout: rules(mine.config.knockout) };
  const ids = matchIds(mine);
  const plays: Record<string, Play> = {};
  while (at < bytes.length) {
    const id = ids[next()];
    const marks = next();
    if (id === undefined) return damaged;
    const swapped = (marks & SWAPPED) !== 0;
    if (marks & TYPED) {
      plays[id] = { log: '', changedEndsAfter: null, swapped, typed: [next(), next()], byDefault: (marks & BY_DEFAULT) !== 0 };
      continue;
    }
    const changedEndsAfter = marks & CHANGED_ENDS ? next() : null;
    const length = next() || 0;
    const packed = Array.from({ length: Math.ceil(length / 8) }, next);
    const log = Array.from({ length }, (_, i) => (packed[i >> 3]! & (1 << (i & 7)) ? 'b' : 'a')).join('');
    plays[id] = { log, changedEndsAfter, swapped, typed: null, byDefault: false };
  }
  if (at !== bytes.length) return damaged;
  const read = readBackup(makeBackup({ ...mine, config, plays }, new Date(0)));
  return read.ok ? ok(read.value.tournament) : damaged;
}
