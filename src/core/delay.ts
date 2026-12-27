import { allMatches, boardOf, statusOf, type Match } from './tournament';
import type { GroupMatch, Tournament } from './types';

/** One way to let a match wait: another match takes its place, and it goes to a later one. */
export interface Delay {
  /** The match that goes on instead, with the time it was planned for. */
  instead: Match;
  /** The pairs of that match that have only just played. */
  tired: string[];
  /** The other matches that get a new time or court, as they will be. The one that waits comes first. */
  moved: Match[];
  tournament: Tournament;
}

const pairsOf = (match: Match) => [match.a.pair!, match.b.pair!];

/** How often a pair has two matches in one time slot, among those that still have to be finished. */
function clashes(t: Tournament, open: ReadonlySet<string>): number {
  const playing = t.draw!.matches.filter((m) => open.has(m.id)).flatMap((m) => [`${m.slot}/${m.a}`, `${m.slot}/${m.b}`]);
  return playing.length - new Set(playing).size;
}

type Place = Pick<GroupMatch, 'slot' | 'court'>;

function movedTo(t: Tournament, places: Record<string, Place>): Tournament {
  const matches = t.draw!.matches.map((match) => ({ ...match, ...places[match.id] }));
  matches.sort((x, y) => x.slot - y.slot || x.court - y.court);
  return { ...t, draw: { ...t.draw!, matches } };
}

/** Every free court in a time slot after this one, and one more slot at the end. */
function emptyPlaces(t: Tournament, after: number): Place[] {
  const { matches } = t.draw!;
  const taken = new Set(matches.map(({ slot, court }) => `${slot}/${court}`));
  const slots = 1 + Math.max(...matches.map(({ slot }) => slot));
  const places = Array.from({ length: slots * t.config.courts }, (_, i) => ({ slot: Math.floor(i / t.config.courts), court: 1 + (i % t.config.courts) }));
  return [...places.filter(({ slot, court }) => slot > after && !taken.has(`${slot}/${court}`)), { slot: slots, court: 1 }];
}

/**
 * The matches trade places. When that would put a pair on two courts at once, the one that waits
 * goes to a free court later on, or a third match moves too. An extra time slot is the last resort,
 * because the day gets longer. Null when the other match can't go on at all.
 */
function trade(t: Tournament, waits: string, instead: string, later: Match[], open: ReadonlySet<string>): Tournament | null {
  const at = (id: string): Place => {
    const { slot, court } = t.draw!.matches.find((match) => match.id === id)!;
    return { slot, court };
  };
  const [here, there] = [at(waits), at(instead)];
  const allowed = clashes(t, open);
  const works = (places: Record<string, Place>) => {
    const next = movedTo(t, { ...places, [instead]: here });
    return clashes(next, open) <= allowed ? next : null;
  };
  const extra = emptyPlaces(t, here.slot);
  const last = extra.pop()!;
  const apart = (id: string) => Math.abs(at(id).slot - there.slot);
  const others = later.map((match) => match.id).filter((id) => id !== waits && id !== instead && at(id).slot > here.slot);
  others.sort((x, y) => apart(x) - apart(y));
  for (const places of [
    { [waits]: there },
    ...extra.map((place) => ({ [waits]: place })),
    ...others.map((third) => ({ [waits]: at(third), [third]: there })),
    { [waits]: last },
  ]) {
    const next = works(places);
    if (next) return next;
  }
  return null;
}

/** The knockouts have a fixed order, so a stage is played in one order or the other. */
function turnRound(t: Tournament, stage: 'semi' | 'final'): Tournament {
  const { reversed } = t.draw!;
  const next = reversed.includes(stage) ? reversed.filter((other) => other !== stage) : [...reversed, stage];
  return { ...t, draw: { ...t.draw!, reversed: next } };
}

/**
 * Every match that can take the place of one that hasn't started, the best one first. A match that
 * would be on court now can only be replaced by one whose pairs are both free.
 */
export function waysToDelay(t: Tournament, id: string): Delay[] {
  const { now, later } = boardOf(t);
  const courts = now.map(({ match }) => match);
  const waits = [...courts, ...later].find((match) => match.id === id);
  if (!waits || statusOf(t, waits) !== 'ready') return [];

  const onCourt = courts.includes(waits);
  const playing = new Set(courts.filter((match) => match !== waits).flatMap(pairsOf));
  const open = later.filter((match) => match.stage === waits.stage && statusOf(t, match) === 'ready');
  const free = open.filter((match) => (onCourt ? !pairsOf(match).some((pair) => playing.has(pair)) : match.startsAt > waits.startsAt));

  const groups = t.draw!.matches;
  const unfinished = new Set([...courts, ...later].map((match) => match.id));
  const slot = groups.find((m) => m.id === id)?.slot ?? 0;
  const justPlayed = new Set(groups.filter((m) => !unfinished.has(m.id) && m.slot >= slot - 1).flatMap((m) => [m.a, m.b]));
  const sharesPair = (match: Match) => pairsOf(match).some((pair) => pairsOf(waits).includes(pair));

  return free
    .flatMap((instead): Delay[] => {
      const tournament = waits.stage === 'group' ? trade(t, id, instead.id, open, unfinished) : turnRound(t, waits.stage);
      if (!tournament) return [];
      const before = new Map(allMatches(t).map((match) => [match.id, match]));
      const moved = allMatches(tournament).filter((match) => {
        const was = before.get(match.id)!;
        return match.id !== instead.id && (was.startsAt !== match.startsAt || was.court !== match.court);
      });
      moved.sort((x, y) => Number(y.id === id) - Number(x.id === id));
      return [{ instead, tired: onCourt ? pairsOf(instead).filter((pair) => justPlayed.has(pair)) : [], moved, tournament }];
    })
    .sort(
      // The app can't know which of the two pairs is missing, so matches without either come first.
      (x, y) =>
        Number(sharesPair(x.instead)) - Number(sharesPair(y.instead)) ||
        x.instead.startsAt - y.instead.startsAt ||
        x.tired.length - y.tired.length,
    );
}

/** Lets a match wait for another one. Nothing changes when that isn't possible any more. */
export const delayMatch = (t: Tournament, id: string, instead: string): Tournament =>
  waysToDelay(t, id).find((way) => way.instead.id === instead)?.tournament ?? t;
