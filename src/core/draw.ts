import { shuffle, type Random } from './random';
import { scheduleGroups } from './schedule';
import type { Config, Draw, Pair, Player } from './types';

export const pairCount = ({ partners, players, pairs }: Config) =>
  partners === 'random' ? Math.floor(players.length / 2) : pairs.length;

/** Names the pairs after their players, who are next to each other in the list. */
export const namePairs = (pairs: Pair[], players: Player[]): Pair[] =>
  pairs.map(({ id }, i) => ({ id, name: `${players[2 * i]?.name} & ${players[2 * i + 1]?.name}` }));

/** Who plays with whom in each place of the draw, whatever they're called. Empty for fixed pairs. */
export const pairing = ({ partners, players, pairs }: Config) =>
  partners === 'fixed' ? '' : pairs.map((_, i) => players.slice(2 * i, 2 * i + 2).map(({ id }) => id).sort().join('+')).join();

/** Gives every player a partner. Fixed pairs stay as they are. */
export function drawPartners(config: Config, random: Random): Config {
  if (config.partners === 'fixed') return config;
  const players = shuffle(config.players, random);
  const pairs = Array.from({ length: pairCount(config) }, (_, i) => ({ id: `p${i + 1}`, name: '' }));
  return { ...config, players, pairs: namePairs(pairs, players) };
}

/** Snake: A B, B A, A B... so the strongest seeds are shared out evenly. */
export function snake(pairs: readonly string[], groupCount: number): string[][] {
  const groups: string[][] = Array.from({ length: groupCount }, () => []);
  pairs.forEach((pair, i) => {
    const row = Math.floor(i / groupCount);
    const place = i % groupCount;
    groups[row % 2 === 0 ? place : groupCount - 1 - place]!.push(pair);
  });
  return groups;
}

export const groupSizes = (config: Config) =>
  snake(Array.from({ length: pairCount(config) }, (_, i) => String(i)), config.groupCount).map((group) => group.length);

export function makeDraw(config: Config, random: Random): Draw {
  const ids = config.pairs.map((pair) => pair.id);
  const seeded = config.partners === 'fixed' && config.drawMode === 'seeded';
  const groups = snake(seeded ? ids : shuffle(ids, random), config.groupCount);
  const lots = shuffle(ids, random);
  const id = Array.from({ length: 12 }, () => Math.floor(random() * 36).toString(36)).join('');
  return { id, groups, matches: scheduleGroups(groups, config.courts), lots, reversed: [] };
}
