import { fail, ok, type Config, type Pair, type Player, type Result, type Rules } from './types';

export const LIMITS = {
  pairs: [4, 12],
  players: [8, 24],
  groupCount: [1, 2],
  courts: [1, 4],
  target: [2, 99],
  minutes: [1, 180],
  breakMinutes: [0, 180],
  nameLength: 40,
  // Two of them and " & " have to fit in the name of a pair.
  playerNameLength: 18,
} as const;

export function defaultConfig(): Config {
  return {
    partners: 'fixed',
    players: [],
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

function namesError(list: (Pair | Player)[], what: 'pair' | 'player', [min, max]: readonly [number, number], longest: number): string | null {
  if (list.length < min || list.length > max) return `A tournament needs ${min} to ${max} ${what}s.`;
  const names = new Set<string>();
  for (const { name } of list) {
    if (name.trim() === '') return `Every ${what} needs a name.`;
    if (name.length > longest) return `The name of a ${what} can have up to ${longest} characters.`;
    const key = name.trim().toLowerCase();
    if (names.has(key)) return `Two ${what}s are called "${name.trim()}".`;
    names.add(key);
  }
  return new Set(list.map((entry) => entry.id)).size === list.length ? null : `Two ${what}s share an id.`;
}

function playersError({ partners, players }: Config): string | null {
  if (partners === 'fixed' && players.length === 0) return null;
  // Without it, two different pairs could end up with the same name.
  if (players.some((player) => player.name.includes('&'))) return 'Enter one player here, not a pair.';
  return namesError(players, 'player', LIMITS.players, LIMITS.playerNameLength);
}

export function configError(config: Config): string | null {
  return (
    playersError(config) ??
    namesError(config.pairs, 'pair', LIMITS.pairs, LIMITS.nameLength) ??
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
