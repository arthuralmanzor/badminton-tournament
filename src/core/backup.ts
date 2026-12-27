import { configError } from './config';
import { namePairs, pairCount } from './draw';
import { scoreOf, finalScoreError, hasScore, NEW_PLAY } from './scoring';
import { advancing, allMatches, drawProblem, statusOf } from './tournament';
import {
  fail,
  ok,
  type Config,
  type Draw,
  type GroupMatch,
  type Pair,
  type Play,
  type Player,
  type Result,
  type Rules,
  type Tournament,
} from './types';

const APP = 'badminton-tournament';
// Version 1 had no draw id. Version 3 can have random partners. Version 4 can have an order that
// only comes from delaying a match.
const VERSION = 4;

/** True when a pair has two matches in one time slot. Only fine when it finished one before the other moved there. */
function twiceInASlot(matches: readonly GroupMatch[]): boolean {
  const playing = matches.flatMap((m) => [`${m.slot}/${m.a}`, `${m.slot}/${m.b}`]);
  return new Set(playing).size !== playing.length;
}

/** The oldest version that can hold it, so a phone with an older app can still read most of them. */
function versionFor({ config, draw }: Tournament): number {
  if (draw && (draw.reversed.length > 0 || twiceInASlot(draw.matches))) return VERSION;
  return config.partners === 'random' ? 3 : 2;
}

export interface Backup {
  savedAt: string;
  tournament: Tournament;
}

/** Anything extra is left out again when the file is read as a backup. */
export function makeBackup(tournament: Tournament, now: Date, extra: object = {}): string {
  return JSON.stringify({ app: APP, version: versionFor(tournament), savedAt: now.toISOString(), tournament, ...extra }, null, 2);
}

class Invalid extends Error {}

function check(condition: unknown, problem: string): asserts condition {
  if (!condition) throw new Invalid(problem);
}

type Fields = Record<string, unknown>;

function object(value: unknown, what: string): Fields {
  check(typeof value === 'object' && value !== null && !Array.isArray(value), `${what} is missing or damaged.`);
  return value as Fields;
}

function list(value: unknown, what: string): unknown[] {
  check(Array.isArray(value), `${what} is missing or damaged.`);
  return value;
}

function text(value: unknown, what: string): string {
  check(typeof value === 'string', `${what} is missing or damaged.`);
  return value;
}

function whole(value: unknown, what: string): number {
  check(Number.isInteger(value), `${what} is missing or damaged.`);
  return value as number;
}

function readRules(value: unknown, what: string): Rules {
  const rules = object(value, what);
  return {
    target: whole(rules.target, what),
    changeEndsAt: whole(rules.changeEndsAt, what),
    minutes: whole(rules.minutes, what),
  };
}

function readNames(value: unknown, what: 'pair' | 'player', idShape: RegExp): (Pair | Player)[] {
  return list(value, `The list of ${what}s`).map((entry) => {
    const { id, name } = object(entry, `A ${what}`);
    check(idShape.test(text(id, `A ${what} id`)), `A ${what} id is damaged.`);
    return { id: id as string, name: text(name, `A ${what} name`) };
  });
}

function readConfig(value: unknown, version: number): Config {
  const c = object(value, 'The setup');
  const partners = version < 3 ? 'fixed' : c.partners;
  check(partners === 'fixed' || partners === 'random', 'The partner setting is missing or damaged.');
  check(c.drawMode === 'random' || c.drawMode === 'seeded', 'The draw setting is missing or damaged.');
  const config: Config = {
    partners,
    players: readNames(c.players ?? [], 'player', /^n\d+$/),
    pairs: readNames(c.pairs, 'pair', /^p\d+$/),
    drawMode: c.drawMode,
    groupCount: whole(c.groupCount, 'The number of groups'),
    courts: whole(c.courts, 'The number of courts'),
    startsAt: whole(c.startsAt, 'The start time'),
    endsAt: whole(c.endsAt, 'The end time'),
    group: readRules(c.group, 'The group match rules'),
    knockout: readRules(c.knockout, 'The knockout match rules'),
    breakAfterGroups: whole(c.breakAfterGroups, 'The break after the groups'),
    breakBeforeFinal: whole(c.breakBeforeFinal, 'The break before the final'),
  };
  const error = configError(config);
  check(!error, error ?? '');
  return config;
}

const sameMembers = (x: readonly string[], y: readonly string[]) =>
  x.length === y.length && new Set(x).size === x.length && x.every((item) => y.includes(item));

function readDraw(value: unknown, config: Config, version: number): Draw {
  const d = object(value, 'The draw');
  const ids = config.pairs.map((pair) => pair.id);
  const groups = list(d.groups, 'The groups').map((group) => list(group, 'A group').map((id) => text(id, 'A group')));
  check(groups.length === config.groupCount, "The number of groups doesn't match the setup.");
  check(sameMembers(groups.flat(), ids), "The groups don't hold every pair once.");
  check(groups.every((group) => group.length >= advancing(config)), 'A group is too small.');
  const lots = list(d.lots, 'The random draw order').map((id) => text(id, 'The random draw order'));
  check(sameMembers(lots, ids), "The random draw order doesn't hold every pair once.");

  // Built from the draw itself, so two phones with the same old copy still agree on it.
  const id = version === 1 ? `v1-${[...groups, lots].map((ids) => ids.join('')).join('-')}` : text(d.id, 'The draw id');
  check(id !== '', 'The draw id is missing or damaged.');

  const matches = list(d.matches, 'The schedule').map((entry): GroupMatch => {
    const m = object(entry, 'A scheduled match');
    const match = {
      id: text(m.id, 'A match id'),
      group: whole(m.group, 'A match group'),
      a: text(m.a, 'A match pair'),
      b: text(m.b, 'A match pair'),
      slot: whole(m.slot, 'A match time'),
      court: whole(m.court, 'A match court'),
    };
    const members = groups[match.group];
    check(members?.includes(match.a) && members.includes(match.b) && match.a !== match.b, 'A match has pairs from outside its group.');
    check(match.id === `${match.a}-${match.b}`, 'A match id is damaged.');
    check(match.court >= 1 && match.court <= config.courts, "A match is on a court that doesn't exist.");
    return match;
  });

  const meetings = matches.map((m) => [m.a, m.b].sort().join('-'));
  const expected = groups.reduce((sum, group) => sum + (group.length * (group.length - 1)) / 2, 0);
  check(meetings.length === expected && new Set(meetings).size === expected, "The schedule doesn't have every group match once.");
  const slots = new Set(matches.map((m) => m.slot));
  check(matches.every((m) => m.slot >= 0 && m.slot < slots.size), 'The schedule has a gap in it.');
  const courts = matches.map((m) => `${m.slot}/${m.court}`);
  check(new Set(courts).size === courts.length, 'Two matches share a court at the same time.');
  check(version >= 4 || !twiceInASlot(matches), 'A pair is on two courts at the same time.');

  const reversed = (['semi', 'final'] as const).filter((stage) => list(d.reversed ?? [], 'The order of the knockouts').includes(stage));
  return { id, groups, matches, lots, reversed };
}

/** Rallies played when the leader first got to a score, or null if nobody did. */
function ralliesToReach(log: string, points: number): number | null {
  for (let length = 1; length <= log.length; length++) {
    const { a, b } = scoreOf({ ...NEW_PLAY, log: log.slice(0, length) });
    if (Math.max(a, b) === points) return length;
  }
  return null;
}

function readPlay(value: unknown, rules: Rules): Play {
  const p = object(value, 'A score');
  const log = text(p.log, 'A score');
  check(/^[ab]*$/.test(log), 'A score is damaged.');
  const byDefault = p.byDefault ?? false;
  check(typeof p.swapped === 'boolean' && typeof byDefault === 'boolean' && (!byDefault || p.typed !== null), 'A score is damaged.');
  if (p.typed !== null) {
    const typed = list(p.typed, 'A score').map((n) => whole(n, 'A score'));
    check(typed.length === 2 && log === '' && p.changedEndsAfter === null, 'A score is damaged.');
    const [a, b] = typed as [number, number];
    check(!finalScoreError(a, b, rules), `A final score of ${a}-${b} doesn't fit a game to ${rules.target}.`);
    return { log, changedEndsAfter: null, swapped: p.swapped, typed: [a, b], byDefault };
  }
  const end = ralliesToReach(log, rules.target);
  check(end === null || end === log.length, `A score goes on after a pair reached ${rules.target}.`);
  const due = ralliesToReach(log, rules.changeEndsAt);
  const changedEndsAfter = p.changedEndsAfter === null ? null : whole(p.changedEndsAfter, 'A score');
  const waiting = changedEndsAfter === null && (due === null || due === log.length);
  check(waiting || changedEndsAfter === due, 'A change of ends is in the wrong place.');
  return { log, changedEndsAfter, swapped: p.swapped, typed: null, byDefault };
}

function readTournament(value: unknown, version: number): Tournament {
  const t = object(value, 'The tournament');
  const config = readConfig(t.config, version);
  const plays = object(t.plays, 'The list of scores');
  if (t.draw === null) {
    check(Object.keys(plays).length === 0, 'There are scores but no draw.');
    return { config, draw: null, plays: {} };
  }
  const named = config.partners === 'fixed' || namePairs(config.pairs, config.players).every(({ name }, i) => name === config.pairs[i]!.name);
  check(named && pairCount(config) === config.pairs.length && !drawProblem(config), "The pairs don't match the players.");
  const result: Tournament = { config, draw: readDraw(t.draw, config, version), plays: {} };
  // Group matches come first, so each stage is checked with the results it depends on in place.
  for (const { id, rules } of allMatches(result)) {
    if (Object.hasOwn(plays, id)) result.plays[id] = readPlay(plays[id], rules);
  }
  check(Object.keys(result.plays).length === Object.keys(plays).length, "There's a score for a match that isn't in the schedule.");
  for (const match of allMatches(result)) {
    const early = hasScore(result.plays[match.id]) && statusOf(result, match) === 'waiting';
    check(!early, `${match.title} has a score before its pairs are decided.`);
  }
  return result;
}

function attempt<T>(read: () => T): Result<T> {
  try {
    return ok(read());
  } catch (error) {
    if (error instanceof Invalid) return fail(error.message);
    throw error;
  }
}

/** Reads a backup file in full before anything on the phone is replaced. */
export function readBackup(contents: string): Result<Backup> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    return fail("This file isn't a tournament backup.");
  }
  return attempt(() => {
    check(typeof parsed === 'object' && parsed !== null && (parsed as Fields).app === APP, "This file isn't a tournament backup.");
    const file = parsed as Fields;
    const version = whole(file.version, 'The backup version');
    check(version <= VERSION, 'This backup comes from a newer version of the app.');
    check(version >= 1, 'The backup version is damaged.');
    const savedAt = text(file.savedAt, 'The backup date');
    check(!Number.isNaN(Date.parse(savedAt)), 'The backup date is damaged.');
    return { savedAt, tournament: readTournament(file.tournament, version) };
  });
}

/**
 * Reads a tournament that was saved inside a file, next to the main one. It has no version of its
 * own, and an older app may have written it, before there were partners to choose.
 */
export const readInner = (value: unknown): Result<Tournament> =>
  attempt(() => {
    const { config } = object(value, 'The tournament');
    return readTournament(value, 'partners' in object(config, 'The setup') ? VERSION : 2);
  });
