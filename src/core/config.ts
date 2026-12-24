import { fail, ok, type Config, type Pair, type Result, type Rules } from './types';

export const LIMITS = {
  pairs: [4, 12],
  groupCount: [1, 2],
  courts: [1, 4],
  target: [2, 99],
  minutes: [1, 180],
  breakMinutes: [0, 180],
  nameLength: 40,
} as const;

export function defaultConfig(): Config {
  return {
    pairs: Array.from({ length: 8 }, (_, i) => ({ id: `p${i + 1}`, name: `Pair ${i + 1}` })),
    drawMode: 'random',
    groupCount: 2,
    courts: 2,
    startsAt: 14 * 60,
    endsAt: 17 * 60,
    group: { target: 21, changeEndsAt: 11, minutes: 15 },
    knockout: { target: 31, changeEndsAt: 16, minutes: 22 },
    breakAfterGroups: 10,
    breakBeforeFinal: 5,
  };
}

const outside = (value: number, [min, max]: readonly [number, number]) =>
  !Number.isInteger(value) || value < min || value > max;

function rangeError(label: string, value: number, range: readonly [number, number]): string | null {
  return outside(value, range) ? `${label} must be a whole number from ${range[0]} to ${range[1]}.` : null;
}

function rulesError(label: string, rules: Rules): string | null {
  return (
    rangeError(`${label}: points to win`, rules.target, LIMITS.target) ??
    rangeError(`${label}: change ends`, rules.changeEndsAt, [1, rules.target - 1]) ??
    rangeError(`${label}: minutes per match`, rules.minutes, LIMITS.minutes)
  );
}

function pairsError(pairs: Pair[]): string | null {
  const [min, max] = LIMITS.pairs;
  if (pairs.length < min || pairs.length > max) return `A tournament needs ${min} to ${max} pairs.`;
  const names = new Set<string>();
  for (const { name } of pairs) {
    if (name.trim() === '') return 'Every pair needs a name.';
    if (name.length > LIMITS.nameLength) return `Pair names can have up to ${LIMITS.nameLength} characters.`;
    const key = name.trim().toLowerCase();
    if (names.has(key)) return `Two pairs are called "${name.trim()}".`;
    names.add(key);
  }
  return new Set(pairs.map((pair) => pair.id)).size === pairs.length ? null : 'Two pairs share an id.';
}

export function configError(config: Config): string | null {
  return (
    pairsError(config.pairs) ??
    rangeError('Groups', config.groupCount, LIMITS.groupCount) ??
    rangeError('Courts', config.courts, LIMITS.courts) ??
    rangeError('Start time', config.startsAt, [0, 24 * 60 - 1]) ??
    rangeError('End time', config.endsAt, [0, 24 * 60 - 1]) ??
    (config.endsAt <= config.startsAt ? 'The booking has to end after it starts.' : null) ??
    rulesError('Group matches', config.group) ??
    rulesError('Knockout matches', config.knockout) ??
    rangeError('Break after groups', config.breakAfterGroups, LIMITS.breakMinutes) ??
    rangeError('Break before the final', config.breakBeforeFinal, LIMITS.breakMinutes)
  );
}

export function checkedConfig(config: Config): Result<Config> {
  const error = configError(config);
  return error ? fail(error) : ok(config);
}

const halfway = (target: number) => Math.ceil(target / 2);

/** A new target moves the change of ends with it, unless someone set their own and it still fits. */
export function withTarget(rules: Rules, target: number): Rules {
  const follows = rules.changeEndsAt === halfway(rules.target);
  const changeEndsAt = follows || rules.changeEndsAt >= target ? halfway(target) : rules.changeEndsAt;
  return { ...rules, target, changeEndsAt };
}
