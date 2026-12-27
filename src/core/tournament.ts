import { checkedConfig, defaultConfig, LIMITS, withTarget } from './config';
import { drawPartners, makeDraw, namePairs } from './draw';
import type { Random } from './random';
import { scheduleGroups, timetable, type Timetable } from './schedule';
import {
  addPoint,
  changeEnds,
  defaultSide,
  hasScore,
  NEW_PLAY,
  scoreOf,
  swapSides,
  typeFinal,
  undoPoint,
  winnerOf,
} from './scoring';
import { rankGroup, type Table } from './standings';
import { fail, ok, type Config, type Pair, type Partners, type Play, type Player, type Result, type Rules, type Side, type Stage, type Tournament } from './types';

export interface Entrant {
  /** Null until the earlier stage decides it. */
  pair: string | null;
  /** What to show while the pair isn't known: "1st Group A". */
  place: string;
}

export interface Match {
  id: string;
  stage: Stage;
  title: string;
  court: number;
  startsAt: number;
  a: Entrant;
  b: Entrant;
  rules: Rules;
}

export interface GroupTable extends Table {
  name: string;
  played: number;
  total: number;
  complete: boolean;
}

export interface Podium {
  first: string;
  second: string;
  third: string;
  fourth: string;
}

export const newTournament = (): Tournament => ({ config: defaultConfig(), draw: null, plays: {} });

export const groupName = (t: Tournament, index: number) =>
  t.config.groupCount === 1 ? 'Group' : `Group ${'AB'[index]}`;

export const pairName = (t: Tournament, id: string) =>
  t.config.pairs.find((pair) => pair.id === id)?.name ?? id;

/** "Ana & Ben v Chloe & Dan", or the places while the pairs aren't known. */
export const matchName = (t: Tournament, { a, b }: Pick<Match, 'a' | 'b'>) =>
  [a, b].map(({ pair, place }) => (pair ? pairName(t, pair) : place)).join(' v ');

export const scoredCount = (t: Tournament) => Object.values(t.plays).filter(hasScore).length;

/** Pairs that go through from each group. The knockouts always start with four. */
export const advancing = (config: Config) => 4 / config.groupCount;

export function dayPlan(t: Tournament): Timetable | null {
  return t.draw && timetable(t.config, 1 + Math.max(...t.draw.matches.map((match) => match.slot)), t.draw.reversed);
}

export function groupTables(t: Tournament): GroupTable[] {
  if (!t.draw) return [];
  const { groups, matches, lots } = t.draw;
  return groups.map((pairs, index) => {
    const own = matches.filter((match) => match.group === index);
    const done = own.filter((match) => winnerOf(t.plays[match.id], t.config.group));
    const results = done.map((match) => {
      const score = scoreOf(t.plays[match.id]);
      return { a: match.a, b: match.b, scoreA: score.a, scoreB: score.b };
    });
    return {
      ...rankGroup(pairs, results, lots),
      name: groupName(t, index),
      played: done.length,
      total: own.length,
      complete: done.length === own.length,
    };
  });
}

const ORDINALS = ['1st', '2nd', '3rd', '4th'];

function semiEntrants(t: Tournament): [Entrant, Entrant, Entrant, Entrant] {
  const tables = groupTables(t);
  const complete = tables.every((table) => table.complete);
  const entrant = (group: number, rank: number): Entrant => ({
    pair: complete ? tables[group]!.rows[rank]!.pair : null,
    place: `${ORDINALS[rank]} ${groupName(t, group)}`,
  });
  return t.config.groupCount === 1
    ? [entrant(0, 0), entrant(0, 3), entrant(0, 1), entrant(0, 2)]
    : [entrant(0, 0), entrant(1, 1), entrant(1, 0), entrant(0, 1)];
}

/** Every match of the day in playing order, with the pairs known so far. */
export function allMatches(t: Tournament): Match[] {
  const plan = dayPlan(t);
  if (!t.draw || !plan) return [];
  const { group, knockout, startsAt } = t.config;
  const groupMatches = t.draw.matches.map((match): Match => ({
    id: match.id,
    stage: 'group',
    title: groupName(t, match.group),
    court: match.court,
    startsAt: startsAt + match.slot * group.minutes,
    a: { pair: match.a, place: '' },
    b: { pair: match.b, place: '' },
    rules: group,
  }));

  const [a1, b1, a2, b2] = semiEntrants(t);
  const semis: [Match, Match] = [
    { id: 'sf1', stage: 'semi', title: 'Semifinal 1', ...plan.semis[0], a: a1, b: b1, rules: knockout },
    { id: 'sf2', stage: 'semi', title: 'Semifinal 2', ...plan.semis[1], a: a2, b: b2, rules: knockout },
  ];
  const winners = semis.map((semi) => winnerOf(t.plays[semi.id], knockout));
  const known = winners.every((winner) => winner !== null);
  const from = (index: 0 | 1, won: boolean): Entrant => {
    const side = winners[index] === 'a' ? (won ? 'a' : 'b') : won ? 'b' : 'a';
    return {
      pair: known ? semis[index][side].pair : null,
      place: `${won ? 'Winner' : 'Loser'} semifinal ${index + 1}`,
    };
  };
  const final: Match = { id: 'final', stage: 'final', title: 'Final', ...plan.final, a: from(0, true), b: from(1, true), rules: knockout };
  const third: Match = { id: 'third', stage: 'final', title: '3rd place', ...plan.third, a: from(0, false), b: from(1, false), rules: knockout };
  const inOrder = (...stage: Match[]) => stage.sort((x, y) => x.startsAt - y.startsAt);
  return [...groupMatches, ...inOrder(...semis), ...inOrder(final, third)];
}

export function podium(t: Tournament): Podium | null {
  const matches = allMatches(t);
  const outcome = (id: string) => {
    const match = matches.find((m) => m.id === id);
    const winner = match && winnerOf(t.plays[id], match.rules);
    if (!match || !winner) return null;
    return { winner: match[winner].pair!, loser: match[winner === 'a' ? 'b' : 'a'].pair! };
  };
  const final = outcome('final');
  const third = outcome('third');
  if (!final || !third) return null;
  return { first: final.winner, second: final.loser, third: third.winner, fourth: third.loser };
}

export type MatchStatus = 'waiting' | 'ready' | 'live' | 'done';

export function statusOf(t: Tournament, match: Match): MatchStatus {
  if (!match.a.pair || !match.b.pair) return 'waiting';
  const play = t.plays[match.id];
  if (winnerOf(play, match.rules)) return 'done';
  return hasScore(play) ? 'live' : 'ready';
}

/** Matches a final score can be typed in for: both pairs known, no result yet, and not locked. */
export const unfinished = (t: Tournament) =>
  allMatches(t).filter((match) => ['ready', 'live'].includes(statusOf(t, match)) && !lockedBy(t, match.stage));

/** A pair that has to finish on another court first. */
export interface Busy {
  pair: string;
  court: number;
}

export interface Board {
  /** What each court is playing, or its next match when nothing is under way there. */
  now: { match: Match; busy: Busy | null }[];
  later: Match[];
  done: Match[];
}

/** The matches as the day stands: each court moves on as soon as its own match is finished. */
export function boardOf(t: Tournament): Board {
  const matches = allMatches(t);
  const done = matches.filter((match) => statusOf(t, match) === 'done');
  const open = matches.filter((match) => !done.includes(match));
  const now = Array.from({ length: t.config.courts }, (_, i) => i + 1).flatMap((court) => {
    const here = open.filter((match) => match.court === court);
    const live = here.filter((match) => statusOf(t, match) === 'live');
    return live.length > 0 ? live : here.slice(0, 1).filter((match) => statusOf(t, match) === 'ready');
  });
  const pairs = (match: Match) => [match.a.pair, match.b.pair];
  const busy = (match: Match): Busy | null => {
    if (statusOf(t, match) === 'live') return null;
    const ahead = now.filter((other) => other !== match && (statusOf(t, other) === 'live' || other.startsAt < match.startsAt));
    for (const other of ahead) {
      const pair = pairs(match).find((id) => pairs(other).includes(id));
      if (pair) return { pair, court: other.court };
    }
    return null;
  };
  return {
    now: now.map((match) => ({ match, busy: busy(match) })),
    later: open.filter((match) => !now.includes(match)),
    done,
  };
}

/** What locked a stage's scores, or null while they can still change. */
export function lockedBy(t: Tournament, stage: Stage): 'semifinals' | 'finals' | null {
  const started = (...ids: string[]) => ids.some((id) => hasScore(t.plays[id]));
  if (stage !== 'final' && started('final', 'third')) return 'finals';
  if (stage === 'group' && started('sf1', 'sf2')) return 'semifinals';
  return null;
}

export type MatchAction =
  | { type: 'point'; side: Side }
  | { type: 'undo' }
  | { type: 'change ends' }
  | { type: 'swap' }
  | { type: 'type final'; a: number; b: number }
  /** For the side that can't play, or can't go on. */
  | { type: 'default'; side: Side }
  | { type: 'clear' };

function played(play: Play, action: MatchAction, rules: Rules): Play {
  switch (action.type) {
    case 'point':
      return addPoint(play, action.side, rules);
    case 'undo':
      return undoPoint(play);
    case 'change ends':
      return changeEnds(play, rules);
    case 'swap':
      return swapSides(play);
    case 'type final': {
      const typed = typeFinal(action.a, action.b, rules);
      return typed.ok ? typed.value : play;
    }
    case 'default':
      return defaultSide(play, action.side, rules);
    case 'clear':
      return NEW_PLAY;
  }
}

/** Applies one scoring action. A match that is locked or still waiting for its pairs stays as it is. */
export function playMatch(t: Tournament, id: string, action: MatchAction): Tournament {
  const match = allMatches(t).find((m) => m.id === id);
  if (!match || statusOf(t, match) === 'waiting' || lockedBy(t, match.stage)) return t;
  const before = t.plays[id] ?? NEW_PLAY;
  const after = played(before, action, match.rules);
  if (after === before) return t;
  const { [id]: _, ...others } = t.plays;
  return { ...t, plays: hasScore(after) || after.swapped ? { ...others, [id]: after } : others };
}

/** Why there can't be a draw yet, or null when there can. */
export const drawProblem = ({ partners, players }: Config) =>
  partners === 'random' && players.length % 2 === 1
    ? `With ${players.length} players, one has no partner. Add or remove a player.`
    : null;

/** Draws the partners first if they're random, then the groups. */
export function drawPairs(t: Tournament, random: Random): Tournament {
  if (drawProblem(t.config)) return t;
  const config = drawPartners(t.config, random);
  return { config, draw: makeDraw(config, random), plays: {} };
}

export const removeDraw = (t: Tournament): Tournament => ({ ...t, draw: null, plays: {} });

export const clearScores = (t: Tournament): Tournament => ({ ...t, plays: {} });

function withConfig(t: Tournament, config: Config): Result<Tournament> {
  const checked = checkedConfig(config);
  return checked.ok ? ok({ ...t, config }) : checked;
}

const DRAWN = 'Remove the draw before changing this.';

/** Settings that never touch the draw or a score, so they can change at any time. */
export const changeTimes = (
  t: Tournament,
  times: Partial<Pick<Config, 'startsAt' | 'endsAt' | 'breakAfterGroups' | 'breakBeforeFinal'>>,
) => withConfig(t, { ...t.config, ...times });

/** A new number of courts keeps the groups and the scores, and plans the group matches again. */
export function changeCourts(t: Tournament, courts: number): Result<Tournament> {
  const changed = withConfig(t, { ...t.config, courts });
  if (!changed.ok || !t.draw) return changed;
  const matches = scheduleGroups(t.draw.groups, courts);
  return ok({ ...changed.value, draw: { ...t.draw, matches } });
}

export const changeFormat = (t: Tournament, format: Partial<Pick<Config, 'groupCount' | 'drawMode'>>) =>
  t.draw ? fail(DRAWN) : withConfig(t, { ...t.config, ...format });

/** The points can't change under a score already given, or it could stop being a valid result. */
export function pointsLocked(t: Tournament, rules: 'group' | 'knockout'): boolean {
  const knockout = ['sf1', 'sf2', 'final', 'third'];
  return Object.entries(t.plays).some(([id, play]) => hasScore(play) && knockout.includes(id) === (rules === 'knockout'));
}

export function changeRules(t: Tournament, which: 'group' | 'knockout', change: Partial<Rules>): Result<Tournament> {
  const { target, ...rest } = change;
  if ((target !== undefined || rest.changeEndsAt !== undefined) && pointsLocked(t, which)) {
    return fail('Clear these scores before changing the points.');
  }
  const rules = target === undefined ? t.config[which] : withTarget(t.config[which], target);
  return withConfig(t, { ...t.config, [which]: { ...rules, ...rest } });
}

const renamed = (list: (Pair | Player)[], id: string, name: string) =>
  list.map((entry) => (entry.id === id ? { ...entry, name: name.trim() } : entry));

/** The list with one more, like "Pair 9", under the first free id. */
function withNext(list: (Pair | Player)[], letter: 'p' | 'n', what: 'Pair' | 'Player'): (Pair | Player)[] {
  const firstFree = (taken: (candidate: number) => boolean) => {
    let n = 1;
    while (taken(n)) n++;
    return n;
  };
  const id = firstFree((n) => list.some((entry) => entry.id === `${letter}${n}`));
  const number = firstFree((n) => n <= list.length || list.some((entry) => entry.name.toLowerCase() === `${what} ${n}`.toLowerCase()));
  return [...list, { id: `${letter}${id}`, name: `${what} ${number}` }];
}

export const renamePair = (t: Tournament, id: string, name: string): Result<Tournament> =>
  withConfig(t, { ...t.config, pairs: renamed(t.config.pairs, id, name) });

/** Renames the player's pair along with the player once the partners are drawn. */
export function renamePlayer(t: Tournament, id: string, name: string): Result<Tournament> {
  const players = renamed(t.config.players, id, name);
  const pairs = t.draw && t.config.partners === 'random' ? namePairs(t.config.pairs, players) : t.config.pairs;
  return withConfig(t, { ...t.config, players, pairs });
}

/**
 * Pairs the players up by hand after a random draw, two ids at a time in the order of the pairs.
 * The groups, the schedule and the results belong to a pair's place, so they all stay.
 */
export function changePairs(t: Tournament, order: string[]): Result<Tournament> {
  const { partners, players, pairs } = t.config;
  const next = order.flatMap((id) => players.find((player) => player.id === id) ?? []);
  if (!t.draw || partners !== 'random' || order.length !== players.length || new Set(next).size !== players.length) {
    return fail('The players or the draw have changed.');
  }
  return withConfig(t, { ...t.config, players: next, pairs: namePairs(pairs, next) });
}

/** The pairs that have a score already, also in a match that isn't finished. */
export const pairsWithScores = (t: Tournament) =>
  new Set(allMatches(t).flatMap(({ id, a, b }) => (hasScore(t.plays[id]) ? [a.pair!, b.pair!] : [])));

/** "Ana & Ben" becomes two players. A pair that has no two names in it becomes "Player 3" and "Player 4". */
function playersFrom(pairs: Pair[]): Player[] {
  const names = pairs.flatMap(({ name }) => {
    const parts = name.split(/\s*(?:[&+/,]|\band\b)\s*/i);
    return parts.length === 2 ? parts : ['', ''];
  });
  const known = names.map((name) => name.toLowerCase());
  return names.reduce<Player[]>((players, name, i) => {
    const usable = name !== '' && name.length <= LIMITS.playerNameLength && known.indexOf(name.toLowerCase()) === i;
    const next = withNext(players, 'n', 'Player');
    return usable ? renamed(next, next.at(-1)!.id, name) : next;
  }, []);
}

/** Players and pairs both stay, so changing it back and forth loses nothing. */
export function changePartners(t: Tournament, partners: Partners): Result<Tournament> {
  if (t.draw) return fail(DRAWN);
  const { players, pairs } = t.config;
  return withConfig(t, { ...t.config, partners, players: partners === 'random' && players.length === 0 ? playersFrom(pairs) : players });
}

export const addPlayer = (t: Tournament): Result<Tournament> =>
  t.draw ? fail(DRAWN) : withConfig(t, { ...t.config, players: withNext(t.config.players, 'n', 'Player') });

export const removePlayer = (t: Tournament, id: string): Result<Tournament> =>
  t.draw ? fail(DRAWN) : withConfig(t, { ...t.config, players: t.config.players.filter((player) => player.id !== id) });

export const addPair = (t: Tournament): Result<Tournament> =>
  t.draw ? fail(DRAWN) : withConfig(t, { ...t.config, pairs: withNext(t.config.pairs, 'p', 'Pair') });

export function removePair(t: Tournament, id: string): Result<Tournament> {
  if (t.draw) return fail(DRAWN);
  return withConfig(t, { ...t.config, pairs: t.config.pairs.filter((pair) => pair.id !== id) });
}

export function movePairUp(t: Tournament, id: string): Result<Tournament> {
  if (t.draw) return fail(DRAWN);
  const pairs = [...t.config.pairs];
  const index = pairs.findIndex((pair) => pair.id === id);
  if (index > 0) [pairs[index - 1], pairs[index]] = [pairs[index]!, pairs[index - 1]!];
  return withConfig(t, { ...t.config, pairs });
}

export const canAddPair = (t: Tournament) => t.config.pairs.length < LIMITS.pairs[1];
export const canRemovePair = (t: Tournament) => t.config.pairs.length > LIMITS.pairs[0];
export const canAddPlayer = (t: Tournament) => t.config.players.length < LIMITS.players[1];
export const canRemovePlayer = (t: Tournament) => t.config.players.length > LIMITS.players[0];
