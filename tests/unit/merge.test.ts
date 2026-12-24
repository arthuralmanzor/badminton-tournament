import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { mergeScores, type Choice } from '../../src/core/merge';
import { allMatches, changeCourts, changeRules, playMatch, renamePair, scoredCount } from '../../src/core/tournament';
import type { Side, Tournament } from '../../src/core/types';
import { drawn, errorOf, groupsPlayed, match, must, semisPlayed, win } from './helpers';

const START = drawn();
const IDS = START.draw!.matches.map((m) => m.id);
const [FIRST, SECOND] = IDS as [string, string];

const score = (t: Tournament, ids: string[], side: Side = 'a') => ids.reduce((next, id) => win(next, id, side), t);
const tap = (t: Tournament, id: string, log: string) =>
  [...log].reduce((next, side) => playMatch(next, id, { type: 'point', side: side as Side }), t);

/** Merges, and checks the result would also pass as a backup, so it can never be an impossible state. */
function merged(mine: Tournament, theirs: Tournament, choices?: Record<string, Choice>) {
  const result = must(mergeScores(mine, theirs, choices));
  expect(must(readBackup(makeBackup(result.tournament, new Date()))).tournament).toEqual(result.tournament);
  return result;
}

describe('adding scores from another phone', () => {
  test('three phones that shared the group matches end up with all of them, in any order', () => {
    const [a, b, c] = [IDS.slice(0, 4), IDS.slice(4, 8), IDS.slice(8)].map((ids) => score(START, ids)) as [Tournament, Tournament, Tournament];
    const one = merged(merged(a, b).tournament, c).tournament;
    const other = merged(merged(c, a).tournament, b).tournament;
    expect(one.plays).toEqual(other.plays);
    expect(one.plays).toEqual(groupsPlayed().plays);
    expect(match(one, 'sf1').a.pair).not.toBeNull();
  });

  test('importing the same file twice adds nothing the second time', () => {
    const file = score(START, [FIRST, SECOND]);
    const once = merged(START, file);
    expect(once.taken.map((m) => m.id)).toEqual([FIRST, SECOND]);
    const twice = merged(once.tournament, file);
    expect(twice.taken).toEqual([]);
    expect(twice.tournament).toEqual(once.tournament);
  });

  test('a match is the same one on another court, so it is not added twice', () => {
    const moved = score(must(changeCourts(START, 3)), IDS);
    const courts = (t: Tournament) => allMatches(t).map((m) => `${m.id}@${m.court}`);
    expect(courts(moved)).not.toEqual(courts(START));
    const result = merged(score(START, [FIRST]), moved);
    expect(result.taken).toHaveLength(11);
    expect(scoredCount(result.tournament)).toBe(12);
    expect(result.tournament.draw).toEqual(START.draw);
  });

  test('a match that went on takes the later score, and an old file never winds it back', () => {
    const early = tap(START, FIRST, 'aab');
    const later = tap(early, FIRST, 'ab');
    expect(merged(early, later).tournament).toEqual(later);
    expect(merged(later, early)).toMatchObject({ tournament: later, taken: [], conflicts: [] });
  });

  test("keeps this phone's names and times", () => {
    const mine = must(renamePair(START, 'p1', 'Ana & Ben'));
    const result = merged(mine, score(START, [FIRST])).tournament;
    expect(result.config).toEqual(mine.config);
  });

  test('refuses a file from another draw, even with the same pairs in the same groups', () => {
    const other = drawn({ seed: 2 });
    expect(other.draw!.groups).toEqual(START.draw!.groups);
    expect(errorOf(mergeScores(START, score(other, [FIRST])))).toBe('The file comes from a different draw.');
    expect(errorOf(mergeScores({ ...START, draw: null }, START))).not.toBeNull();
  });
});

describe('two scores for one match', () => {
  const mine = win(START, FIRST, 'a', 15);
  const theirs = win(START, FIRST, 'b', 18);

  test('asks, and keeps this phone until someone chooses', () => {
    const result = merged(mine, theirs);
    expect(result.conflicts.map((c) => c.match.id)).toEqual([FIRST]);
    expect(result.tournament).toEqual(mine);
    expect(merged(mine, theirs, { [FIRST]: 'mine' })).toMatchObject({ tournament: mine, conflicts: [], taken: [] });
    expect(merged(mine, theirs, { [FIRST]: 'theirs' })).toMatchObject({ tournament: theirs, conflicts: [] });
  });

  test('asks before a typed score replaces a match under way', () => {
    expect(merged(tap(START, FIRST, 'aab'), theirs).conflicts).toHaveLength(1);
  });

  test('the same result typed on one phone and tapped on the other is no conflict', () => {
    let tapped = tap(START, FIRST, 'b'.repeat(10) + 'a'.repeat(11));
    tapped = tap(playMatch(tapped, FIRST, { type: 'change ends' }), FIRST, 'a'.repeat(10));
    expect(merged(win(START, FIRST, 'a', 10), tapped)).toMatchObject({ conflicts: [], taken: [] });
  });
});

describe('knockouts from another phone', () => {
  test('each phone plays one semifinal, then both know the final', () => {
    const start = groupsPlayed();
    const both = merged(win(start, 'sf1', 'a'), win(start, 'sf2', 'b')).tournament;
    expect(match(both, 'final').a.pair).toBe(match(start, 'sf1').a.pair);
    expect(match(both, 'final').b.pair).toBe(match(start, 'sf2').b.pair);
  });

  test('a phone with only its own group matches catches up in one import', () => {
    const done = win(win(semisPlayed(), 'final', 'a'), 'third', 'b');
    expect(merged(score(START, [FIRST]), done).tournament).toEqual(done);
  });

  // This group score changes who goes through, so semifinal 1 has other pairs.
  const top = match(groupsPlayed(), 'sf1').a.pair!;
  const upset = IDS.filter((id) => id.split('-').includes(top)).reduce(
    (next, id) => win(next, id, id.startsWith(`${top}-`) ? 'b' : 'a', 0),
    groupsPlayed(),
  );

  test('leaves out a semifinal that other pairs played there', () => {
    const theirs = win(groupsPlayed(), 'sf1', 'a');
    const conflicts = merged(upset, theirs).conflicts.map((c) => c.match.id);
    expect(conflicts.length).toBeGreaterThan(0);
    const kept = merged(upset, theirs, Object.fromEntries(conflicts.map((id) => [id, 'mine'])));
    expect(kept.otherPairs.map((m) => m.id)).toEqual(['sf1']);
    expect(kept.tournament).toEqual(upset);
    const changed = merged(upset, theirs, Object.fromEntries(conflicts.map((id) => [id, 'theirs'])));
    expect(changed.tournament).toEqual(theirs);
  });

  test('keeps group scores that are locked here, whatever the file or the choices say', () => {
    const mine = win(groupsPlayed(), 'sf1', 'a');
    const result = merged(mine, upset, Object.fromEntries(IDS.map((id) => [id, 'theirs'])));
    expect(result.tournament).toEqual(mine);
    expect(result.conflicts).toEqual([]);
    expect(result.locked.length).toBeGreaterThan(0);
  });
});

describe('different points on each phone', () => {
  const short = must(changeRules(START, 'group', { target: 15 }));

  test('takes the points of the phone that has scores, and keeps its own minutes', () => {
    const mine = must(changeRules(START, 'group', { minutes: 12 }));
    const result = merged(mine, score(short, [FIRST])).tournament;
    expect(result.config.group).toEqual({ target: 15, changeEndsAt: 8, minutes: 12 });
  });

  test('refuses when both phones have scores', () => {
    expect(errorOf(mergeScores(score(START, [SECOND]), score(short, [FIRST])))).toBe(
      'Group matches are played to 21 with ends changed at 11 on this phone, but to 15 with ends changed at 8 in the file.',
    );
  });

  test('does not matter while the file has no scores for that stage', () => {
    expect(merged(score(START, [FIRST]), short).tournament.config.group.target).toBe(21);
  });
});
