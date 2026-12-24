import { describe, expect, test } from 'vitest';
import { snake } from '../../src/core/draw';
import { backToBackCount, fewestSlots, roundRobin, scheduleGroups, timetable } from '../../src/core/schedule';
import { defaultConfig } from '../../src/core/config';
import type { GroupMatch } from '../../src/core/types';

const pairIds = (count: number) => Array.from({ length: count }, (_, i) => `p${i + 1}`);
const slotCount = (matches: GroupMatch[]) => new Set(matches.map((m) => m.slot)).size;
const SIZES = [4, 5, 6, 7, 8, 9, 10, 11, 12];

const bits = (value: number) => {
  let count = 0;
  for (let rest = value; rest; rest &= rest - 1) count++;
  return count;
};

/** The true minimum number of back-to-backs, by trying every way to fill the slots. */
function fewestBackToBacks(groups: string[][], courts: number): number {
  const ids = groups.flat();
  const matches = groups
    .flatMap((group, i) => roundRobin(group, i).flat())
    .map((f) => (1 << ids.indexOf(f.a)) | (1 << ids.indexOf(f.b)));
  const slots = fewestSlots(groups.map((group) => group.length), courts);
  const picks: { set: number; pairs: number; size: number }[] = [];
  const collect = (from: number, set: number, pairs: number, size: number) => {
    picks.push({ set, pairs, size });
    if (size === courts) return;
    for (let i = from; i < matches.length; i++) {
      if (!(pairs & matches[i]!)) collect(i + 1, set | (1 << i), pairs | matches[i]!, size + 1);
    }
  };
  collect(0, 0, 0, 0);

  // Key: matches done so far, then the pairs that played in the last slot.
  const WIDTH = 4096;
  let states = new Map([[0, 0]]);
  for (let slot = 0; slot < slots; slot++) {
    const next = new Map<number, number>();
    for (const [key, cost] of states) {
      const last = key % WIDTH;
      const done = (key - last) / WIDTH;
      const left = matches.length - bits(done);
      for (const { set, pairs, size } of picks) {
        if (set & done || left - size > (slots - slot - 1) * courts) continue;
        const nextKey = (done | set) * WIDTH + pairs;
        const nextCost = cost + bits(last & pairs);
        if (nextCost < (next.get(nextKey) ?? Infinity)) next.set(nextKey, nextCost);
      }
    }
    states = next;
  }
  return Math.min(...states.values());
}

describe.each([1, 2])('%i group(s)', (groupCount) => {
  describe.each([1, 2, 3, 4])('%i court(s)', (courts) => {
    test.each(SIZES)('%i pairs: everyone meets once, nobody is on two courts, fewest slots', (count) => {
      const groups = snake(pairIds(count), groupCount);
      const matches = scheduleGroups(groups, courts);

      const expected = groups.flatMap((group) => group.flatMap((a, i) => group.slice(i + 1).map((b) => [a, b].sort().join())));
      expect(matches.map((m) => [m.a, m.b].sort().join()).sort()).toEqual(expected.sort());

      for (let slot = 0; slot < slotCount(matches); slot++) {
        const now = matches.filter((m) => m.slot === slot);
        const playing = now.flatMap((m) => [m.a, m.b]);
        expect(new Set(playing).size).toBe(playing.length);
        expect(new Set(now.map((m) => m.court)).size).toBe(now.length);
        expect(now.length).toBeGreaterThan(0);
        expect(Math.max(...now.map((m) => m.court))).toBeLessThanOrEqual(courts);
      }

      const longestGroup = Math.max(...groups.map((g) => (g.length % 2 ? g.length : g.length - 1)));
      expect(slotCount(matches)).toBe(Math.max(longestGroup, Math.ceil(matches.length / courts)));
    });
  });
});

describe('back-to-back matches', () => {
  test.each([4, 5, 6, 7, 8, 9])('%i pairs on 2 courts: no schedule has fewer', (count) => {
    const groups = snake(pairIds(count), 2);
    expect(backToBackCount(scheduleGroups(groups, 2))).toBe(fewestBackToBacks(groups, 2));
  });

  test.each([8, 10, 11, 12])('%i pairs on 2 courts: nobody plays twice in a row', (count) => {
    expect(backToBackCount(scheduleGroups(snake(pairIds(count), 2), 2))).toBe(0);
  });

  test('counts each pair that plays in neighbouring slots', () => {
    const at = (slot: number, a: string, b: string) => ({ slot, a, b });
    expect(backToBackCount([at(0, 'p1', 'p2'), at(1, 'p1', 'p2'), at(2, 'p3', 'p1'), at(4, 'p3', 'p1')])).toBe(3);
  });
});

test('the same groups always get the same schedule', () => {
  const groups = snake(pairIds(9), 2);
  expect(scheduleGroups(groups, 2)).toEqual(scheduleGroups(groups, 2));
});

describe('timetable', () => {
  test('the default day runs from 2:00 to 4:29 PM', () => {
    const plan = timetable(defaultConfig(), 6);
    expect(plan.groupsEndAt).toBe(15 * 60 + 30);
    expect(plan.semis).toEqual([
      { court: 1, startsAt: 15 * 60 + 40 },
      { court: 2, startsAt: 15 * 60 + 40 },
    ]);
    expect(plan.final).toEqual({ court: 1, startsAt: 16 * 60 + 7 });
    expect(plan.third).toEqual({ court: 2, startsAt: 16 * 60 + 7 });
    expect(plan.finishesAt).toBe(16 * 60 + 29);
    expect(plan.overrun).toBe(0);
  });

  test('12 pairs pass the end of the booking', () => {
    expect(timetable(defaultConfig(), 15).overrun).toBe(104);
  });

  test('finishing exactly at the end is not an overrun, one minute later is', () => {
    const config = { ...defaultConfig(), endsAt: 16 * 60 + 29 };
    expect(timetable(config, 6).overrun).toBe(0);
    expect(timetable({ ...config, endsAt: config.endsAt - 1 }, 6).overrun).toBe(1);
  });

  test('one court plays the knockouts one after another, the final last', () => {
    const plan = timetable({ ...defaultConfig(), courts: 1 }, 12);
    const semisAt = 14 * 60 + 12 * 15 + 10;
    expect(plan.semis.map((semi) => semi.startsAt)).toEqual([semisAt, semisAt + 22]);
    expect(plan.third).toEqual({ court: 1, startsAt: semisAt + 44 + 5 });
    expect(plan.final).toEqual({ court: 1, startsAt: semisAt + 44 + 5 + 22 });
  });
});
