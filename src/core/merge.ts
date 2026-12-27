import { pairing } from './draw';
import { hasScore, scoreOf } from './scoring';
import { allMatches, lockedBy, pointsLocked, type Match } from './tournament';
import { fail, ok, type Config, type Play, type Result, type Rules, type Tournament } from './types';

export type Choice = 'mine' | 'theirs';

export interface Conflict {
  match: Match;
  mine: Play;
  theirs: Play;
}

export interface Merge {
  tournament: Tournament;
  /** Matches whose score came from the other phone. */
  taken: Match[];
  /** Matches the phones scored differently and nobody has chosen between. They keep this phone's score. */
  conflicts: Conflict[];
  /** Matches that differ but stay as they are, because this phone has started a later stage. */
  locked: Match[];
  /** Knockout matches that were played by other pairs on the other phone. */
  otherPairs: Match[];
}

/** Only copies of one draw can be merged. Pairs are p1, p2... in every tournament. */
export const sameDraw = (x: Tournament, y: Tournament) => x.draw !== null && x.draw.id === y.draw?.id;

export function sameScore(x: Play, y: Play): boolean {
  const [one, other] = [scoreOf(x), scoreOf(y)];
  return one.a === other.a && one.b === other.b;
}

/** True when `later` is the same game as `earlier` with more points played. */
export const continues = (earlier: Play, later: Play) =>
  !earlier.typed && !later.typed && later.log.length > earlier.log.length && later.log.startsWith(earlier.log);

const describe = (rules: Rules) => `to ${rules.target} with ends changed at ${rules.changeEndsAt}`;

/** A score belongs to a pair's place in the draw, so both phones need the same two players there. */
export const OTHER_PAIRS = 'The players are paired differently on the other phone. Under Pairs in Setup, make the pairs the same on both.';

/** This phone's settings, with the other phone's points for a stage that only has scores there. */
function mergedConfig(mine: Tournament, theirs: Tournament): Result<Config> {
  const config = { ...mine.config };
  for (const which of ['group', 'knockout'] as const) {
    const [here, there] = [mine.config[which], theirs.config[which]];
    if (!pointsLocked(theirs, which) || describe(here) === describe(there)) continue;
    if (pointsLocked(mine, which)) {
      const stage = which === 'group' ? 'Group' : 'Knockout';
      return fail(`${stage} matches are played ${describe(here)} on this phone, but ${describe(there)} on the other one.`);
    }
    config[which] = { ...here, target: there.target, changeEndsAt: there.changeEndsAt };
  }
  return ok(config);
}

/** Adds the other phone's scores to this one. A score is never removed, only filled in or chosen. */
export function mergeScores(mine: Tournament, theirs: Tournament, choices: Record<string, Choice> = {}): Result<Merge> {
  if (!sameDraw(mine, theirs)) return fail('They come from a different draw.');
  if (pairing(mine.config) !== pairing(theirs.config)) return fail(OTHER_PAIRS);
  const config = mergedConfig(mine, theirs);
  if (!config.ok) return config;

  const merge: Merge = { tournament: { ...mine, config: config.value }, taken: [], conflicts: [], locked: [], otherPairs: [] };
  // In playing order, so the group results that decide the semifinals are in place before those are compared.
  for (const there of allMatches(theirs)) {
    const { id } = there;
    const other = theirs.plays[id];
    if (!other || !hasScore(other)) continue;
    const match = allMatches(merge.tournament).find((m) => m.id === id)!;
    const own = merge.tournament.plays[id];
    if (match.a.pair !== there.a.pair || match.b.pair !== there.b.pair) {
      merge.otherPairs.push(there);
      continue;
    }
    if (own && hasScore(own)) {
      if (sameScore(own, other) || continues(other, own)) continue;
      if (lockedBy(merge.tournament, match.stage)) {
        merge.locked.push(match);
        continue;
      }
      if (!continues(own, other)) {
        if (!choices[id]) merge.conflicts.push({ match, mine: own, theirs: other });
        if (choices[id] !== 'theirs') continue;
      }
    }
    merge.tournament = { ...merge.tournament, plays: { ...merge.tournament.plays, [id]: other } };
    merge.taken.push(match);
  }
  return ok(merge);
}
