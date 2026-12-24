import { describe, expect, test } from 'vitest';
import { snake } from '../../src/core/draw';
import { drawn } from './helpers';

const ids = (count: number) => Array.from({ length: count }, (_, i) => `p${i + 1}`);

describe('draw', () => {
  test('a seeded draw snakes down the list', () => {
    expect(drawn({ drawMode: 'seeded' }).draw!.groups).toEqual([
      ['p1', 'p4', 'p5', 'p8'],
      ['p2', 'p3', 'p6', 'p7'],
    ]);
  });

  test.each([4, 5, 6, 7, 8, 9, 10, 11, 12])('%i pairs: groups differ by one pair at most', (count) => {
    const groups = snake(ids(count), 2);
    expect(groups.flat().sort()).toEqual(ids(count).sort());
    expect(Math.abs(groups[0]!.length - groups[1]!.length)).toBeLessThanOrEqual(1);
  });

  test('a random draw holds every pair once and changes with the random source', () => {
    const draws = [1, 2, 3, 4, 5].map((seed) => drawn({ drawMode: 'random', seed }).draw!);
    for (const { groups, lots } of draws) {
      expect(groups.flat().sort()).toEqual(ids(8).sort());
      expect([...lots].sort()).toEqual(ids(8).sort());
    }
    expect(new Set(draws.map((d) => JSON.stringify(d.groups))).size).toBeGreaterThan(1);
  });
});
