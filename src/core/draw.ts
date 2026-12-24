import { shuffle, type Random } from './random';
import { scheduleGroups } from './schedule';
import type { Config, Draw } from './types';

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
  snake(config.pairs.map((pair) => pair.id), config.groupCount).map((group) => group.length);

export function makeDraw(config: Config, random: Random): Draw {
  const ids = config.pairs.map((pair) => pair.id);
  const groups = snake(config.drawMode === 'seeded' ? ids : shuffle(ids, random), config.groupCount);
  const lots = shuffle(ids, random);
  const id = Array.from({ length: 12 }, () => Math.floor(random() * 36).toString(36)).join('');
  return { id, groups, matches: scheduleGroups(groups, config.courts), lots };
}
