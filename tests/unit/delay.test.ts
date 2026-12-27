import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { packScores, unpackScores } from '../../src/core/compact';
import { delayMatch, waysToDelay } from '../../src/core/delay';
import { combine } from '../../src/core/live';
import { mergeScores } from '../../src/core/merge';
import { seededRandom } from '../../src/core/random';
import { allMatches, boardOf, changeCourts, dayPlan, playMatch, podium, renamePair, scoredCount, statusOf } from '../../src/core/tournament';
import type { Tournament } from '../../src/core/types';
import { drawn, errorOf, groupsPlayed, match, must, semisPlayed, win } from './helpers';

const point = (t: Tournament, id: string) => playMatch(t, id, { type: 'point', side: 'a' });
const onCourt = (t: Tournament, court: number) => boardOf(t).now.find((now) => now.match.court === court)!.match;
const place = (t: Tournament, id: string) => [match(t, id).startsAt, match(t, id).court];
const file = (t: Tournament) => JSON.parse(makeBackup(t, new Date(0)));
const reread = (t: Tournament) => must(readBackup(makeBackup(t, new Date(0)))).tournament;

describe('delaying a match', () => {
  test('the next match without these pairs goes first, and the two trade places', () => {
    const t = drawn();
    const waits = onCourt(t, 1);
    const [way] = waysToDelay(t, waits.id);
    const next = delayMatch(t, waits.id, way!.instead.id);
    expect(onCourt(next, 1).id).toBe(way!.instead.id);
    expect(place(next, way!.instead.id)).toEqual(place(t, waits.id));
    expect(place(next, waits.id)).toEqual(place(t, way!.instead.id));
    expect(way!.instead.startsAt).toBe(t.config.startsAt + t.config.group.minutes);
    expect(way!.moved).toEqual([match(next, waits.id)]);
    expect(onCourt(next, 2)).toEqual(onCourt(t, 2));
    expect(dayPlan(next)).toEqual(dayPlan(t));
    // Other matches stay, and an older app can still read it.
    const moved = [waits.id, way!.instead.id];
    const rest = (x: Tournament) => allMatches(x).filter(({ id }) => !moved.includes(id));
    expect(rest(next)).toEqual(rest(t));
    expect(file(next).version).toBe(2);
    expect(reread(next)).toEqual(next);
  });

  test('delaying the other one brings it back', () => {
    const t = drawn();
    const waits = onCourt(t, 1).id;
    const instead = waysToDelay(t, waits)[0]!.instead.id;
    expect(delayMatch(delayMatch(t, waits, instead), instead, waits)).toEqual(t);
  });

  test('never offers a pair that is on another court, and says who has just played', () => {
    const t = drawn();
    const other = onCourt(t, 2);
    for (const { instead } of waysToDelay(t, onCourt(t, 1).id)) {
      expect([instead.a.pair, instead.b.pair]).not.toContain(other.a.pair);
      expect([instead.a.pair, instead.b.pair]).not.toContain(other.b.pair);
    }
    const played = [onCourt(t, 1), other].flatMap(({ a, b }) => [a.pair, b.pair]);
    const later = win(win(t, onCourt(t, 1).id, 'a'), other.id, 'a');
    const tired = waysToDelay(later, onCourt(later, 1).id).filter((way) => way.tired.length > 0);
    expect(tired.length).toBeGreaterThan(0);
    for (const way of tired) for (const pair of way.tired) expect(played).toContain(pair);
  });

  test('a match later in the day can wait too, for one after it', () => {
    const t = drawn();
    const waits = boardOf(t).later[0]!;
    const ways = waysToDelay(t, waits.id);
    expect(ways.length).toBeGreaterThan(0);
    for (const { instead } of ways) expect(instead.startsAt).toBeGreaterThan(waits.startsAt);
  });

  test('a match that has started stays, and so does one with nothing to take its place', () => {
    const t = drawn();
    const { id } = onCourt(t, 1);
    expect(waysToDelay(point(t, id), id)).toEqual([]);
    expect(waysToDelay(win(t, id, 'a'), id)).toEqual([]);
    expect(waysToDelay(t, 'nothing')).toEqual([]);
    expect(delayMatch(t, id, 'nothing')).toBe(t);
    // With 4 pairs on 2 courts, everyone else is always playing.
    const four = drawn({ pairs: 4, groups: 1 });
    expect(waysToDelay(four, onCourt(four, 1).id)).toEqual([]);
  });

  test('an extra time slot is the last resort', () => {
    // Five pairs on two courts: four play and one rests, all the time.
    const t = drawn({ pairs: 5, groups: 1 });
    const longer = waysToDelay(t, onCourt(t, 1).id).filter((way) => dayPlan(way.tournament)!.finishesAt > dayPlan(t)!.finishesAt);
    expect(longer.length).toBeGreaterThan(0);
    for (const way of longer) {
      expect(dayPlan(way.tournament)!.finishesAt).toBe(dayPlan(t)!.finishesAt + t.config.group.minutes);
      expect(way.moved[0]!.startsAt).toBe(dayPlan(t)!.groupsEndAt);
      expect(reread(way.tournament)).toEqual(way.tournament);
    }
  });

  test('on one court, the knockouts can trade places as well', () => {
    const semis = groupsPlayed({ courts: 1 });
    const second = delayMatch(semis, 'sf1', 'sf2');
    expect(onCourt(second, 1).id).toBe('sf2');
    expect(place(second, 'sf2')).toEqual(place(semis, 'sf1'));
    expect(place(second, 'sf1')).toEqual(place(semis, 'sf2'));
    expect(delayMatch(second, 'sf2', 'sf1')).toEqual(semis);

    const finals = semisPlayed({ courts: 1 });
    expect(onCourt(finals, 1).id).toBe('third');
    const early = delayMatch(finals, 'third', 'final');
    expect(onCourt(early, 1).id).toBe('final');
    expect(dayPlan(early)!.finishesAt).toBe(dayPlan(finals)!.finishesAt);
    const played = win(win(early, 'final', 'b'), 'third', 'a');
    expect(podium(played)).toEqual(podium(win(win(finals, 'third', 'a'), 'final', 'b')));
    expect(file(early).version).toBe(4);
    expect(reread(early)).toEqual(early);
  });

  test('on two courts there is no other knockout match to play first', () => {
    for (const [t, ids] of [[groupsPlayed(), ['sf1', 'sf2']], [semisPlayed(), ['final', 'third']]] as const) {
      for (const id of ids) expect(waysToDelay(t, id)).toEqual([]);
    }
  });

  // Courts that run at different speeds, and delays all day long.
  test.each([[8, 2, 2], [7, 2, 2], [5, 1, 2], [12, 2, 3], [10, 2, 4], [6, 1, 1]])('%i pairs, %i groups, %i courts: every match still gets played', (pairs, groups, courts) => {
    let delays = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const random = seededRandom(seed * 7919);
      let t = drawn({ pairs, groups, courts, seed });
      const ends = new Map<string, number>();
      while (!podium(t)) {
        for (const { match: { court } } of boardOf(t).now) {
          let next = boardOf(t).now.find((now) => now.match.court === court)!;
          if (next.busy || statusOf(t, next.match) !== 'ready') continue;
          while (random() < 0.3) {
            const ways = waysToDelay(t, next.match.id);
            const way = ways[Math.floor(random() * ways.length)];
            if (!way) break;
            delays++;
            const before = dayPlan(t)!.finishesAt;
            t = delayMatch(t, next.match.id, way.instead.id);
            expect(reread(t)).toEqual(t);
            expect(dayPlan(t)!.finishesAt - before).toBeLessThanOrEqual(t.config.group.minutes);
            next = boardOf(t).now.find((now) => now.match.court === court)!;
            expect(next).toEqual({ match: expect.objectContaining({ id: way.instead.id }), busy: null });
          }
          t = point(t, next.match.id);
          ends.set(next.match.id, Math.max(0, ...ends.values()) + random() * 10);
        }
        const [first] = [...ends].sort((x, y) => x[1] - y[1]);
        t = win(t, first![0], random() < 0.5 ? 'a' : 'b', Math.floor(random() * 20));
        ends.delete(first![0]);
      }
      expect(scoredCount(t)).toBe(allMatches(t).length);
    }
    expect(delays).toBeGreaterThan(10);
  });
});

describe('an order that only a delay can make', () => {
  /** A pair finished one match, and its next one then moved into the same time slot. */
  function twice(): Tournament {
    for (let seed = 1; ; seed++) {
      let t = drawn({ seed });
      t = win(t, onCourt(t, 2).id, 'a');
      for (const way of waysToDelay(t, onCourt(t, 1).id)) if (file(way.tournament).version === 4) return way.tournament;
    }
  }

  test('is saved under a newer version, so an older app asks for an update', () => {
    const t = twice();
    expect(reread(t)).toEqual(t);
    expect(errorOf(readBackup(JSON.stringify({ ...file(t), version: 2 })))).toBe('A pair is on two courts at the same time.');
  });

  test('stays readable when the earlier score is cleared', () => {
    const t = twice();
    expect(reread({ ...t, plays: {} })).toEqual({ ...t, plays: {} });
  });

  test('scores go between phones whatever order each one has', () => {
    const here = drawn();
    const there = twice();
    const scored = win(delayMatch(here, onCourt(here, 1).id, waysToDelay(here, onCourt(here, 1).id)[0]!.instead.id), here.draw!.matches[0]!.id, 'b');
    expect(scoredCount(there)).toBe(1);
    expect(must(mergeScores(here, scored)).tournament.plays).toEqual(scored.plays);
    expect(must(unpackScores(packScores(scored), here)).plays).toEqual(scored.plays);
  });

  test('changing the courts plans the matches again', () => {
    expect(file(must(changeCourts(twice(), 3))).version).toBe(2);
  });
});

describe('delays on live phones', () => {
  const base = drawn();
  const [one, two] = [onCourt(base, 1).id, onCourt(base, 2).id];
  const delayed = (id: string) => delayMatch(base, id, waysToDelay(base, id)[0]!.instead.id);

  test('a delay, and a score or a name from another phone, all stay', () => {
    const theirs = must(renamePair(win(base, two, 'a'), 'p1', 'Ana & Ben'));
    const { tournament, left } = combine(base, delayed(one), theirs, () => false);
    expect(left).toEqual([]);
    expect(tournament.draw).toEqual(delayed(one).draw);
    expect([tournament.config, tournament.plays]).toEqual([theirs.config, theirs.plays]);
    // The other way round, the new name comes from this phone.
    const back = combine(base, theirs, delayed(one), () => false);
    expect(back.left).toEqual([]);
    expect(back.tournament).toEqual(tournament);
  });

  test('of two delays at the same time the first one counts, and the other phone hears about it', () => {
    const { tournament, left } = combine(base, delayed(one), delayed(two), () => false);
    expect(tournament.draw).toEqual(delayed(two).draw);
    expect(left).toEqual(['Your delay was left out, because another phone changed the order of the matches first.']);
    // Unless it was this phone's own, with a lost answer.
    expect(combine(base, delayed(one), delayed(two), () => true).tournament.draw).toEqual(delayed(one).draw);
  });

  test('a new number of courts and a delay clash', () => {
    const courts = must(changeCourts(base, 3));
    const { tournament, left } = combine(base, courts, delayed(one), () => false);
    expect(tournament).toEqual(delayed(one));
    expect(left).toEqual(['Your last change in Setup was left out, because another phone changed the tournament first.']);
    expect(combine(base, delayed(one), courts, () => false).tournament).toEqual(courts);
  });
});
