import { seededRandom } from '../../src/core/random';
import { NEW_PLAY } from '../../src/core/scoring';
import {
  addPair,
  allMatches,
  changeCourts,
  changeFormat,
  drawPairs,
  newTournament,
  playMatch,
  removePair,
  statusOf,
} from '../../src/core/tournament';
import type { Play, Result, Side, Tournament } from '../../src/core/types';

export function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export const errorOf = (result: Result<unknown>) => (result.ok ? null : result.error);

/** A play with these rallies, given as "abba" or as counts. */
export const rallies = (log: string, extra: Partial<Play> = {}): Play => ({ ...NEW_PLAY, log, ...extra });

export interface Options {
  pairs?: number;
  groups?: number;
  courts?: number;
  drawMode?: 'random' | 'seeded';
  seed?: number;
}

export function drawn({ pairs = 8, groups = 2, courts = 2, drawMode = 'seeded', seed = 1 }: Options = {}): Tournament {
  let t = newTournament();
  while (t.config.pairs.length < pairs) t = must(addPair(t));
  while (t.config.pairs.length > pairs) t = must(removePair(t, t.config.pairs.at(-1)!.id));
  t = must(changeFormat(t, { groupCount: groups, drawMode }));
  return drawPairs(must(changeCourts(t, courts)), seededRandom(seed));
}

/** Types a win for one side. */
export function win(t: Tournament, id: string, side: Side, loserScore = 10): Tournament {
  const target = allMatches(t).find((match) => match.id === id)!.rules.target;
  const [a, b] = side === 'a' ? [target, loserScore] : [loserScore, target];
  return playMatch(t, id, { type: 'type final', a, b });
}

/** Side a wins every group match. */
export function groupsPlayed(options?: Options): Tournament {
  const t = drawn(options);
  return t.draw!.matches.reduce((next, match) => win(next, match.id, 'a'), t);
}

export function semisPlayed(options?: Options): Tournament {
  return win(win(groupsPlayed(options), 'sf1', 'a'), 'sf2', 'a');
}

export const match = (t: Tournament, id: string) => allMatches(t).find((m) => m.id === id)!;
export const status = (t: Tournament, id: string) => statusOf(t, match(t, id));
