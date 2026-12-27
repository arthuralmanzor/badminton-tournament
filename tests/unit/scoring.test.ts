import { describe, expect, test } from 'vitest';
import {
  addPoint,
  changeEnds,
  defaultSide,
  finalScoreError,
  mustChangeEnds,
  NEW_PLAY,
  scoreOf,
  swapSides,
  typeFinal,
  undoPoint,
  winnerOf,
} from '../../src/core/scoring';
import type { Play, Rules, Side } from '../../src/core/types';
import { errorOf, must, rallies } from './helpers';

const GROUP: Rules = { target: 21, changeEndsAt: 11, minutes: 15 };
const KNOCKOUT: Rules = { target: 31, changeEndsAt: 16, minutes: 22 };

const add = (play: Play, side: Side, times: number, rules = GROUP) =>
  Array.from({ length: times }).reduce<Play>((next) => addPoint(next, side, rules), play);

describe('points', () => {
  test('adds a point to the side that was tapped', () => {
    expect(scoreOf(add(add(NEW_PLAY, 'a', 2), 'b', 1))).toEqual({ a: 2, b: 1 });
  });

  test.each([[GROUP], [KNOCKOUT]])('first to the target wins with no deuce', (rules) => {
    const almost = rallies('ab'.repeat(rules.target - 1), { changedEndsAfter: rules.changeEndsAt * 2 - 1 });
    expect(scoreOf(almost)).toEqual({ a: rules.target - 1, b: rules.target - 1 });
    expect(winnerOf(almost, rules)).toBeNull();
    const won = addPoint(almost, 'b', rules);
    expect(winnerOf(won, rules)).toBe('b');
    expect(addPoint(won, 'a', rules)).toBe(won);
  });

  test('undoing the winning point reopens the match', () => {
    const won = add(changeEnds(add(NEW_PLAY, 'a', 11), GROUP), 'a', 10);
    expect(winnerOf(won, GROUP)).toBe('a');
    expect(winnerOf(undoPoint(won), GROUP)).toBeNull();
    expect(scoreOf(undoPoint(won))).toEqual({ a: 20, b: 0 });
  });

  test('undo takes back the last rally, whoever won it, and stops at 0-0', () => {
    const play = add(add(NEW_PLAY, 'a', 3), 'b', 1);
    expect(scoreOf(undoPoint(play))).toEqual({ a: 3, b: 0 });
    expect(undoPoint(NEW_PLAY)).toBe(NEW_PLAY);
  });
});

describe('change of ends', () => {
  test.each([
    [GROUP, 11],
    [KNOCKOUT, 16],
  ])('is due when the leader first reaches the score, not before', (rules, at) => {
    const before = add(add(NEW_PLAY, 'b', at - 1, rules), 'a', at - 1, rules);
    expect(mustChangeEnds(before, rules)).toBe(false);
    expect(mustChangeEnds(addPoint(before, 'a', rules), rules)).toBe(true);
    expect(mustChangeEnds(addPoint(before, 'b', rules), rules)).toBe(true);
  });

  test('pauses scoring until it is confirmed, then swaps the sides', () => {
    const due = add(NEW_PLAY, 'a', 11);
    expect(addPoint(due, 'b', GROUP)).toBe(due);
    const changed = changeEnds(due, GROUP);
    expect(changed.swapped).toBe(true);
    expect(mustChangeEnds(changed, GROUP)).toBe(false);
    expect(scoreOf(addPoint(changed, 'b', GROUP))).toEqual({ a: 11, b: 1 });
  });

  test('happens once: the other pair reaching the score changes nothing', () => {
    const changed = changeEnds(add(NEW_PLAY, 'a', 11), GROUP);
    expect(mustChangeEnds(add(changed, 'b', 11), GROUP)).toBe(false);
  });

  test('does nothing when no change is due', () => {
    const play = add(NEW_PLAY, 'a', 5);
    expect(changeEnds(play, GROUP)).toBe(play);
  });

  test('undoing the point while the prompt is open closes the prompt', () => {
    const undone = undoPoint(add(NEW_PLAY, 'a', 11));
    expect(mustChangeEnds(undone, GROUP)).toBe(false);
    expect(undone.swapped).toBe(false);
  });

  test('undoing past the change swaps back, and the prompt returns at the score', () => {
    const changed = addPoint(changeEnds(add(NEW_PLAY, 'a', 11), GROUP), 'b', GROUP);
    const once = undoPoint(changed);
    expect(once).toMatchObject({ swapped: true, changedEndsAfter: 11 });
    const twice = undoPoint(once);
    expect(twice).toMatchObject({ swapped: false, changedEndsAfter: null });
    expect(mustChangeEnds(addPoint(twice, 'a', GROUP), GROUP)).toBe(true);
  });

  test('keeps a swap made by hand', () => {
    const changed = changeEnds(add(swapSides(NEW_PLAY), 'a', 11), GROUP);
    expect(changed.swapped).toBe(false);
    expect(undoPoint(changed).swapped).toBe(true);
  });

  test('is not asked for after a final score is typed in', () => {
    expect(mustChangeEnds(must(typeFinal(21, 15, GROUP)), GROUP)).toBe(false);
  });
});

describe('typing a final score', () => {
  test('takes a win by either side, and a no-show', () => {
    expect(scoreOf(must(typeFinal(21, 20, GROUP)))).toEqual({ a: 21, b: 20 });
    expect(winnerOf(must(typeFinal(0, 21, GROUP)), GROUP)).toBe('b');
  });

  test.each([
    [20, 15], [22, 20], [21, 21], [21, -1], [21, 1.5], [Number.NaN, 21], [0, 0],
  ])('refuses %d-%d', (a, b) => {
    expect(finalScoreError(a, b, GROUP)).not.toBeNull();
    expect(errorOf(typeFinal(a, b, GROUP))).not.toBeNull();
  });
});

describe('defaulting a team', () => {
  test('before the match, the other team wins without a point against it', () => {
    expect(scoreOf(defaultSide(NEW_PLAY, 'a', GROUP))).toEqual({ a: 0, b: 21 });
    expect(scoreOf(defaultSide(NEW_PLAY, 'b', GROUP))).toEqual({ a: 21, b: 0 });
  });

  test('during the match, it keeps its points and the other team gets the rest', () => {
    const play = rallies('aabaab', { swapped: true });
    expect(defaultSide(play, 'a', GROUP)).toEqual({ log: '', changedEndsAfter: null, swapped: true, typed: [4, 21], byDefault: true });
    expect(winnerOf(defaultSide(play, 'a', GROUP), GROUP)).toBe('b');
    expect(mustChangeEnds(defaultSide(play, 'a', GROUP), GROUP)).toBe(false);
  });

  test('after the match, the team that won it loses it without a point', () => {
    expect(scoreOf(defaultSide(must(typeFinal(21, 15, GROUP)), 'a', GROUP))).toEqual({ a: 0, b: 21 });
    expect(scoreOf(defaultSide(must(typeFinal(21, 15, GROUP)), 'b', GROUP))).toEqual({ a: 21, b: 15 });
  });

  test('a final score typed in afterwards is no default', () => {
    expect(must(typeFinal(21, 15, GROUP)).byDefault).toBe(false);
  });
});
