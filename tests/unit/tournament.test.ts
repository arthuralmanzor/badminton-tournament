import { describe, expect, test } from 'vitest';
import { rankGroup } from '../../src/core/standings';
import {
  addPair,
  allMatches,
  boardOf,
  changeCourts,
  changeFormat,
  changeRules,
  changeTimes,
  clearScores,
  dayPlan,
  groupTables,
  lockedBy,
  movePairUp,
  newTournament,
  playMatch,
  podium,
  pointsLocked,
  removeDraw,
  removePair,
  renamePair,
  scoredCount,
} from '../../src/core/tournament';
import { scoreOf } from '../../src/core/scoring';
import type { Tournament } from '../../src/core/types';
import { drawn, errorOf, groupsPlayed, match, must, semisPlayed, status, win } from './helpers';

const point = (t: Tournament, id: string) => playMatch(t, id, { type: 'point', side: 'a' });
const firstGroupMatch = (t: Tournament) => t.draw!.matches[0]!.id;

describe('advancing', () => {
  test('two groups: A1 v B2 and B1 v A2, once every group match is done', () => {
    const t = drawn();
    expect(match(t, 'sf1').a).toEqual({ pair: null, place: '1st Group A' });
    expect(match(t, 'sf1').b.place).toBe('2nd Group B');
    expect(match(t, 'sf2').a.place).toBe('1st Group B');
    expect(match(t, 'sf2').b.place).toBe('2nd Group A');
    expect(status(t, 'sf1')).toBe('waiting');

    const done = groupsPlayed();
    const [a, b] = groupTables(done).map((table) => table.rows.map((row) => row.pair));
    expect([match(done, 'sf1').a.pair, match(done, 'sf1').b.pair]).toEqual([a![0], b![1]]);
    expect([match(done, 'sf2').a.pair, match(done, 'sf2').b.pair]).toEqual([b![0], a![1]]);
    expect(status(done, 'sf1')).toBe('ready');
  });

  test('one group: 1st v 4th and 2nd v 3rd', () => {
    const t = groupsPlayed({ groups: 1, pairs: 5 });
    const ranked = groupTables(t)[0]!.rows.map((row) => row.pair);
    expect([match(t, 'sf1').a.pair, match(t, 'sf1').b.pair]).toEqual([ranked[0], ranked[3]]);
    expect([match(t, 'sf2').a.pair, match(t, 'sf2').b.pair]).toEqual([ranked[1], ranked[2]]);
  });

  test.each([4, 5, 6, 7, 8, 9, 10, 11, 12])('%i pairs play through to a full podium', (pairs) => {
    const t = win(win(semisPlayed({ pairs }), 'final', 'b'), 'third', 'a');
    const result = podium(t)!;
    expect(result).toEqual({
      first: match(t, 'sf2').a.pair,
      second: match(t, 'sf1').a.pair,
      third: match(t, 'sf1').b.pair,
      fourth: match(t, 'sf2').b.pair,
    });
    expect(new Set(Object.values(result)).size).toBe(4);
  });

  test('the podium waits for the 3rd place match too', () => {
    expect(podium(win(semisPlayed(), 'final', 'a'))).toBeNull();
  });

  test('the final and 3rd place match run at the same time on two courts', () => {
    const t = drawn();
    expect(match(t, 'final').startsAt).toBe(match(t, 'third').startsAt);
    expect(match(t, 'final').court).not.toBe(match(t, 'third').court);
  });

  test('correcting a group score before the semifinals changes who goes through', () => {
    const t = groupsPlayed();
    const before = groupTables(t)[0]!.rows[0]!.pair;
    const lost = t.draw!.matches.filter((m) => m.a === before || m.b === before)
      .reduce((next, m) => win(next, m.id, m.a === before ? 'b' : 'a', 0), t);
    expect(match(lost, 'sf1').a.pair).not.toBe(before);
  });

  test('the draw stores the random order that splits a dead-level tie', () => {
    const t = drawn({ pairs: 6 });
    const [a, b, c] = t.draw!.groups[0]!;
    const circle = [[a, b], [b, c], [c, a]] as [string, string][];
    const level = t.draw!.matches.filter((m) => m.group === 0).reduce((next, m) => {
      const first = circle.some(([x, y]) => x === m.a && y === m.b);
      return win(next, m.id, first ? 'a' : 'b', 15);
    }, t);
    const table = groupTables(level)[0]!;
    const byLot = t.draw!.lots.filter((pair) => t.draw!.groups[0]!.includes(pair));
    expect(table.rows.map((row) => row.pair)).toEqual(byLot);
    expect(table.ties).toEqual([{ by: 'random draw', pairs: byLot }]);
    expect(rankGroup(t.draw!.groups[0]!, [], t.draw!.lots).ties).toEqual([{ by: 'random draw', pairs: byLot }]);
  });
});

describe('the board', () => {
  const ids = (matches: { id: string }[]) => matches.map((m) => m.id);
  const now = (t: Tournament) => boardOf(t).now.map(({ match: m }) => m.id);

  test('starts with the first match of each court', () => {
    const t = drawn();
    expect(now(t)).toEqual(ids(t.draw!.matches.slice(0, 2)));
    expect(boardOf(t).later).toHaveLength(14);
    expect(boardOf(t).done).toEqual([]);
  });

  test('a court moves on when its own match ends, without waiting for the other court', () => {
    const t = drawn();
    const [first, second, third] = t.draw!.matches;
    const moved = win(t, first!.id, 'a');
    expect(now(moved)).toEqual([third!.id, second!.id]);
    expect(ids(boardOf(moved).done)).toEqual([first!.id]);
  });

  test('a match under way stays up, even when it was started out of order', () => {
    const t = drawn();
    const later = t.draw!.matches.find((m) => m.court === 1 && m.slot === 3)!;
    expect(now(point(t, later.id))[0]).toBe(later.id);
  });

  test('the semifinals come up once the last group match is done, then the finals', () => {
    const t = groupsPlayed();
    const last = t.draw!.matches.at(-1)!;
    const almost = playMatch(t, last.id, { type: 'clear' });
    expect(now(almost)).toEqual([last.id]);
    expect(now(t)).toEqual(['sf1', 'sf2']);
    expect(now(semisPlayed())).toEqual(['final', 'third']);
    const over = win(win(semisPlayed(), 'final', 'a'), 'third', 'a');
    expect(boardOf(over)).toMatchObject({ now: [], later: [] });
  });

  test.each([4, 5, 6, 7, 8, 9, 10, 11, 12])('%i pairs: says so when a pair is still on another court', (pairs) => {
    let t = drawn({ pairs });
    // Court 1 always finishes first, which pushes its next match against court 2 as hard as possible.
    while (boardOf(t).now.length > 0) {
      const board = boardOf(t);
      const free = board.now.filter(({ busy }) => !busy).flatMap(({ match: m }) => [m.a.pair, m.b.pair]);
      expect(new Set(free).size).toBe(free.length);
      expect(board.now.some(({ busy }) => !busy)).toBe(true);
      for (const { busy } of board.now) {
        if (!busy) continue;
        const there = board.now.find(({ match: m }) => m.court === busy.court)!.match;
        expect([there.a.pair, there.b.pair]).toContain(busy.pair);
      }
      expect(board.now.length + board.later.length + board.done.length).toBe(allMatches(t).length);
      t = win(t, board.now.find(({ busy }) => !busy)!.match.id, 'a');
    }
    expect(podium(t)).not.toBeNull();
  });
});

describe('stage locking', () => {
  test('group scores stay open until the first semifinal point', () => {
    const t = groupsPlayed();
    const id = firstGroupMatch(t);
    expect(lockedBy(t, 'group')).toBeNull();
    expect(playMatch(t, id, { type: 'clear' })).not.toBe(t);

    const started = point(t, 'sf2');
    expect(lockedBy(started, 'group')).toBe('semifinals');
    for (const action of [
      { type: 'clear' }, { type: 'undo' }, { type: 'swap' },
      { type: 'point', side: 'b' }, { type: 'type final', a: 0, b: 21 },
    ] as const) {
      expect(playMatch(started, id, action)).toBe(started);
    }
  });

  test('taking back the only semifinal point opens the group scores again', () => {
    const started = point(groupsPlayed(), 'sf1');
    expect(lockedBy(playMatch(started, 'sf1', { type: 'undo' }), 'group')).toBeNull();
    expect(lockedBy(playMatch(started, 'sf1', { type: 'clear' }), 'group')).toBeNull();
  });

  test('swapping sides at 0-0 does not start a stage', () => {
    expect(lockedBy(playMatch(groupsPlayed(), 'sf1', { type: 'swap' }), 'group')).toBeNull();
  });

  test.each(['final', 'third'])('the first point of the %s match locks both semifinals', (id) => {
    const t = semisPlayed();
    expect(lockedBy(t, 'semi')).toBeNull();
    const started = point(t, id);
    expect(lockedBy(started, 'semi')).toBe('finals');
    expect(lockedBy(started, 'group')).toBe('finals');
    expect(lockedBy(started, 'final')).toBeNull();
    expect(playMatch(started, 'sf1', { type: 'clear' })).toBe(started);
  });

  test("a match can't be scored before its pairs are known", () => {
    const t = drawn();
    expect(point(t, 'sf1')).toBe(t);
    expect(point(win(groupsPlayed(), 'sf1', 'a'), 'final').plays.final).toBeUndefined();
  });

  test('clearing a match leaves nothing behind', () => {
    const t = drawn();
    const id = firstGroupMatch(t);
    expect(playMatch(point(t, id), id, { type: 'clear' })).toEqual(t);
  });
});

describe('setup', () => {
  test('pairs, groups and draw order are fixed while there is a draw', () => {
    const t = drawn();
    for (const result of [addPair(t), removePair(t, 'p1'), movePairUp(t, 'p2'), changeFormat(t, { groupCount: 1 })]) {
      expect(errorOf(result)).toBe('Remove the draw before changing this.');
    }
    expect(errorOf(addPair(removeDraw(t)))).toBeNull();
  });

  test('keeps between 4 and 12 pairs', () => {
    let t = newTournament();
    for (let i = 0; i < 4; i++) t = must(addPair(t));
    expect(t.config.pairs).toHaveLength(12);
    expect(errorOf(addPair(t))).not.toBeNull();
    for (let i = 0; i < 8; i++) t = must(removePair(t, t.config.pairs[0]!.id));
    expect(errorOf(removePair(t, t.config.pairs[0]!.id))).not.toBeNull();
  });

  test('a new pair gets a free id and name', () => {
    const t = must(addPair(must(removePair(newTournament(), 'p3'))));
    expect(t.config.pairs.at(-1)).toEqual({ id: 'p3', name: 'Pair 9' });
  });

  test('names can change at any time, but not to a blank or a name in use', () => {
    const t = groupsPlayed();
    expect(must(renamePair(t, 'p1', '  Ana & Ben ')).config.pairs[0]!.name).toBe('Ana & Ben');
    expect(errorOf(renamePair(t, 'p1', ' '))).toBe('Every pair needs a name.');
    expect(errorOf(renamePair(t, 'p1', 'pair 2'))).toMatch('Two pairs are called');
  });

  test('changing courts plans the day again and keeps the scores', () => {
    const t = groupsPlayed();
    const slower = must(changeCourts(t, 1));
    expect(dayPlan(slower)!.finishesAt).toBeGreaterThan(dayPlan(t)!.finishesAt);
    expect(scoredCount(slower)).toBe(scoredCount(t));
    expect(match(slower, 'sf1').a.pair).toBe(match(t, 'sf1').a.pair);
  });

  test('the points lock once that stage has a score, the minutes never do', () => {
    const t = point(drawn(), firstGroupMatch(drawn()));
    expect(pointsLocked(t, 'group')).toBe(true);
    expect(errorOf(changeRules(t, 'group', { target: 15 }))).not.toBeNull();
    expect(errorOf(changeRules(t, 'group', { minutes: 12 }))).toBeNull();
    expect(errorOf(changeRules(t, 'knockout', { target: 21 }))).toBeNull();
  });

  test('a new target moves the change of ends, unless a custom one still fits', () => {
    const t = newTournament();
    expect(must(changeRules(t, 'group', { target: 15 })).config.group.changeEndsAt).toBe(8);
    const custom = must(changeRules(t, 'group', { changeEndsAt: 10 }));
    expect(must(changeRules(custom, 'group', { target: 15 })).config.group.changeEndsAt).toBe(10);
    expect(must(changeRules(custom, 'group', { target: 9 })).config.group.changeEndsAt).toBe(5);
  });

  test('refuses settings that make no sense', () => {
    const t = newTournament();
    expect(errorOf(changeRules(t, 'group', { changeEndsAt: 21 }))).not.toBeNull();
    expect(errorOf(changeRules(t, 'group', { target: 1 }))).not.toBeNull();
    expect(errorOf(changeRules(t, 'group', { minutes: 2.5 }))).not.toBeNull();
    expect(errorOf(changeTimes(t, { endsAt: 14 * 60 }))).toBe('The booking has to end after it starts.');
    expect(errorOf(changeCourts(t, 5))).not.toBeNull();
  });

  test('clearing all scores keeps the draw', () => {
    const t = clearScores(semisPlayed());
    expect(scoredCount(t)).toBe(0);
    expect(t.draw).not.toBeNull();
  });

  test('actions never change the tournament they were given', () => {
    const t = drawn();
    const copy = structuredClone(t);
    const id = firstGroupMatch(t);
    expect(scoreOf(point(t, id).plays[id])).toEqual({ a: 1, b: 0 });
    expect(t).toEqual(copy);
  });
});
