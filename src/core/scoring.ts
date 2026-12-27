import { fail, ok, type Play, type Result, type Rules, type Side } from './types';

export const NEW_PLAY: Play = { log: '', changedEndsAfter: null, swapped: false, typed: null, byDefault: false };

export function scoreOf(play: Play | undefined): Record<Side, number> {
  if (!play) return { a: 0, b: 0 };
  if (play.typed) return { a: play.typed[0], b: play.typed[1] };
  const a = play.log.split('a').length - 1;
  return { a, b: play.log.length - a };
}

export const hasScore = (play: Play | undefined): boolean =>
  play !== undefined && (play.log !== '' || play.typed !== null);

export function winnerOf(play: Play | undefined, rules: Rules): Side | null {
  const { a, b } = scoreOf(play);
  return a >= rules.target ? 'a' : b >= rules.target ? 'b' : null;
}

/** True from the point that brings the leader to the change-ends score until someone confirms. */
export function mustChangeEnds(play: Play | undefined, rules: Rules): boolean {
  if (!play || play.typed || play.changedEndsAfter !== null || winnerOf(play, rules)) return false;
  const { a, b } = scoreOf(play);
  return Math.max(a, b) >= rules.changeEndsAt;
}

export function addPoint(play: Play, side: Side, rules: Rules): Play {
  if (winnerOf(play, rules) || mustChangeEnds(play, rules)) return play;
  return { ...play, log: play.log + side };
}

export function changeEnds(play: Play, rules: Rules): Play {
  if (!mustChangeEnds(play, rules)) return play;
  return { ...play, changedEndsAfter: play.log.length, swapped: !play.swapped };
}

/** Taking back the point that caused the change of ends takes the change back too. */
export function undoPoint(play: Play): Play {
  if (play.log === '') return play;
  const log = play.log.slice(0, -1);
  if (play.changedEndsAfter === null || log.length >= play.changedEndsAfter) return { ...play, log };
  return { ...play, log, changedEndsAfter: null, swapped: !play.swapped };
}

export const swapSides = (play: Play): Play => ({ ...play, swapped: !play.swapped });

export function finalScoreError(a: number, b: number, rules: Rules): string | null {
  if (![a, b].every((n) => Number.isInteger(n) && n >= 0)) return 'Enter a whole number for both pairs.';
  if (Math.max(a, b) !== rules.target) return `The winner's score has to be ${rules.target}.`;
  if (a === b) return `Only one pair can reach ${rules.target}.`;
  return null;
}

export function typeFinal(a: number, b: number, rules: Rules): Result<Play> {
  const error = finalScoreError(a, b, rules);
  return error ? fail(error) : ok({ ...NEW_PLAY, typed: [a, b] });
}

/**
 * Ends a match that a side can't play or finish. It counts as if the other side won every rally
 * from here, like a conceded match in the BWF's team tournaments (regulation 16.3.8).
 */
export function defaultSide(play: Play, side: Side, { target }: Rules): Play {
  const points = scoreOf(play)[side];
  // Taking a match away from the pair that won it leaves that pair without points.
  const kept = points < target ? points : 0;
  return { ...NEW_PLAY, swapped: play.swapped, typed: side === 'a' ? [kept, target] : [target, kept], byDefault: true };
}
