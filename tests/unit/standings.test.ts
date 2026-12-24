import { describe, expect, test } from 'vitest';
import { rankGroup, type MatchResult } from '../../src/core/standings';

const result = (a: string, b: string, scoreA: number, scoreB: number): MatchResult => ({ a, b, scoreA, scoreB });
const order = (table: ReturnType<typeof rankGroup>) => table.rows.map((row) => row.pair).join('');
const PAIRS = ['A', 'B', 'C', 'D'];

describe('group ranking', () => {
  test('ranks by wins and adds up the numbers', () => {
    const table = rankGroup(
      PAIRS,
      [
        result('A', 'B', 21, 10), result('A', 'C', 21, 11), result('A', 'D', 21, 12),
        result('B', 'C', 21, 13), result('B', 'D', 21, 14), result('C', 'D', 21, 15),
      ],
      ['D', 'C', 'B', 'A'],
    );
    expect(order(table)).toBe('ABCD');
    expect(table.ties).toEqual([]);
    expect(table.rows[1]).toEqual({ pair: 'B', played: 3, won: 2, lost: 1, scored: 52, conceded: 48, difference: 4 });
  });

  test('wins count before point difference', () => {
    const table = rankGroup(['A', 'B', 'C'], [result('A', 'B', 21, 20), result('A', 'C', 21, 20), result('B', 'C', 21, 0)], PAIRS);
    expect(order(table)).toBe('ABC');
    expect(table.rows[1]!.difference).toBeGreaterThan(table.rows[0]!.difference);
  });

  test('two level: head-to-head, even against a better point difference', () => {
    // A and B both win twice. A has far more points, but B beat A.
    const table = rankGroup(
      PAIRS,
      [
        result('A', 'B', 20, 21), result('A', 'C', 21, 0), result('A', 'D', 21, 0),
        result('B', 'C', 21, 19), result('B', 'D', 19, 21), result('C', 'D', 21, 5),
      ],
      ['A', 'B', 'C', 'D'],
    );
    expect(order(table)).toBe('BACD');
    expect(table.ties).toEqual([
      { by: 'head-to-head', pairs: ['B', 'A'] },
      { by: 'head-to-head', pairs: ['C', 'D'] },
    ]);
  });

  test('three level: point difference', () => {
    // A beats B, B beats C, C beats A, and all three beat D.
    const table = rankGroup(
      PAIRS,
      [
        result('A', 'B', 21, 19), result('B', 'C', 21, 10), result('C', 'A', 21, 18),
        result('A', 'D', 21, 10), result('B', 'D', 21, 10), result('C', 'D', 21, 10),
      ],
      ['C', 'A', 'B', 'D'],
    );
    expect(table.rows.slice(0, 3).map((row) => row.difference)).toEqual([20, 10, 3]);
    expect(order(table)).toBe('BACD');
    expect(table.ties).toEqual([{ by: 'points', pairs: ['B', 'A', 'C'] }]);
  });

  // In these, A beat B, B beat C, C beat A and all three beat D, so A, B and C have two wins each.
  const threeWay = (scores: { ab: number; bc: number; ca: number; ad: number; bd: number; cd: number }) => [
    result('A', 'B', 21, scores.ab), result('B', 'C', 21, scores.bc), result('C', 'A', 21, scores.ca),
    result('A', 'D', 21, scores.ad), result('B', 'D', 21, scores.bd), result('C', 'D', 21, scores.cd),
  ];

  test('three level on wins and difference: points scored', () => {
    const table = rankGroup(PAIRS, threeWay({ ab: 12, bc: 14, ca: 10, ad: 4, bd: 4, cd: 10 }), PAIRS);
    expect(table.rows.slice(0, 3).map((row) => [row.pair, row.difference, row.scored])).toEqual([
      ['C', 15, 56], ['B', 15, 54], ['A', 15, 52],
    ]);
    expect(table.ties).toEqual([{ by: 'points', pairs: ['C', 'B', 'A'] }]);
  });

  test('points scored come before head-to-head when two of three share a difference', () => {
    const table = rankGroup(PAIRS, threeWay({ ab: 12, bc: 14, ca: 10, ad: 4, bd: 4, cd: 0 }), PAIRS);
    expect(table.rows.map((row) => row.difference).slice(0, 3)).toEqual([25, 15, 15]);
    expect(order(table)).toBe('CBAD');
  });

  test('two of three still level on difference and points: head-to-head', () => {
    const table = rankGroup(PAIRS, threeWay({ ab: 15, bc: 10, ca: 15, ad: 10, bd: 15, cd: 0 }), ['B', 'A', 'C', 'D']);
    expect(table.rows.slice(0, 3).map((row) => [row.pair, row.difference, row.scored])).toEqual([
      ['C', 16, 52], ['A', 11, 57], ['B', 11, 57],
    ]);
    expect(table.ties).toEqual([
      { by: 'points', pairs: ['C', 'A', 'B'] },
      { by: 'head-to-head', pairs: ['A', 'B'] },
    ]);
  });

  test('three dead level: the stored random draw decides, and says so', () => {
    const results = [result('A', 'B', 21, 15), result('B', 'C', 21, 15), result('C', 'A', 21, 15)];
    for (const lots of [['C', 'A', 'B'], ['B', 'C', 'A']]) {
      const table = rankGroup(['A', 'B', 'C'], results, lots);
      expect(order(table)).toBe(lots.join(''));
      expect(table.ties).toEqual([{ by: 'random draw', pairs: lots }]);
    }
  });

  test('two level before they have met: points for now, with no tiebreak claimed', () => {
    const table = rankGroup(PAIRS, [result('A', 'C', 21, 15), result('B', 'D', 21, 5)], PAIRS);
    expect(order(table)).toBe('BACD');
    expect(table.ties).toEqual([]);
  });
});
