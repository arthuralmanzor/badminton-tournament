import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { newTournament, playMatch } from '../../src/core/tournament';
import type { Tournament } from '../../src/core/types';
import { drawn, errorOf, groupsPlayed, must, rallies, semisPlayed, win } from './helpers';

const NOW = new Date('2026-12-24T15:00:00Z');
const restore = (t: Tournament) => readBackup(makeBackup(t, NOW));

/** Saves a tournament, damages the copy, and returns what the app says about it. */
function damaged(t: Tournament, damage: (copy: any) => void): string | null {
  const file = JSON.parse(makeBackup(t, NOW));
  damage(file);
  return errorOf(readBackup(JSON.stringify(file)));
}

describe('a good backup', () => {
  const live = drawn();
  const id = live.draw!.matches[0]!.id;
  const paused = { ...live, plays: { [id]: rallies('a'.repeat(11)) } };
  const changed = playMatch(playMatch(paused, id, { type: 'change ends' }), id, { type: 'point', side: 'b' });

  test.each<[string, Tournament]>([
    ['no draw yet', newTournament()],
    ['drawn', drawn({ drawMode: 'random' })],
    ['one group of 12', drawn({ pairs: 12, groups: 1, courts: 4 })],
    ['paused at the change of ends', paused],
    ['after the change of ends', changed],
    ['sides swapped at 0-0', playMatch(live, id, { type: 'swap' })],
    ['semifinals under way', playMatch(groupsPlayed(), 'sf1', { type: 'point', side: 'a' })],
    ['finished', win(win(semisPlayed({ pairs: 9 }), 'final', 'b'), 'third', 'a')],
  ])('comes back the same: %s', (_, t) => {
    expect(must(restore(t))).toEqual({ savedAt: NOW.toISOString(), tournament: t });
  });

  test('drops fields the app does not know', () => {
    const file = JSON.parse(makeBackup(newTournament(), NOW));
    file.tournament.extra = 1;
    file.tournament.config.pairs[0].extra = 1;
    expect(must(readBackup(JSON.stringify(file))).tournament).toEqual(newTournament());
  });
});

describe('a version 1 backup', () => {
  const old = (t: Tournament) => {
    const file = JSON.parse(makeBackup(t, NOW));
    file.version = 1;
    delete file.tournament.draw.id;
    return must(readBackup(JSON.stringify(file))).tournament;
  };

  test('still opens, and gets the same draw id on every phone', () => {
    const t = groupsPlayed();
    expect(old(t).plays).toEqual(t.plays);
    expect(old(t).draw!.id).toBe(old(drawn()).draw!.id);
    expect(old(t).draw!.id).not.toBe(old(drawn({ seed: 2 })).draw!.id);
  });
});

describe('a bad backup', () => {
  test.each(['', 'hello', '[]', 'null', '42', '{}', '{"app":"something-else","version":1}'])('refuses %j', (contents) => {
    expect(errorOf(readBackup(contents))).toBe("This file isn't a tournament backup.");
  });

  test('refuses a file cut off halfway', () => {
    const file = makeBackup(groupsPlayed(), NOW);
    expect(errorOf(readBackup(file.slice(0, file.length / 2)))).not.toBeNull();
  });

  test('refuses a newer version', () => {
    expect(damaged(newTournament(), (f) => (f.version = 5))).toMatch('newer version');
  });

  test.each<[string, (file: any) => void]>([
    ['no tournament', (f) => delete f.tournament],
    ['no date', (f) => (f.savedAt = 'yesterday')],
    ['three pairs', (f) => (f.tournament.config.pairs.length = 3)],
    ['two pairs with one name', (f) => (f.tournament.config.pairs[1].name = 'Pair 1')],
    ['a name that is not text', (f) => (f.tournament.config.pairs[1].name = 7)],
    ['a repeated pair id', (f) => (f.tournament.config.pairs[1].id = 'p1')],
    ['a target as text', (f) => (f.tournament.config.group.target = '21')],
    ['a change of ends past the target', (f) => (f.tournament.config.group.changeEndsAt = 30)],
    ['nine courts', (f) => (f.tournament.config.courts = 9)],
    ['no draw id', (f) => delete f.tournament.draw.id],
    ['a pair missing from the groups', (f) => f.tournament.draw.groups[0].pop()],
    ['a pair in both groups', (f) => (f.tournament.draw.groups[0][0] = f.tournament.draw.groups[1][0])],
    ['an incomplete random draw order', (f) => f.tournament.draw.lots.pop()],
    ['a missing match', (f) => f.tournament.draw.matches.pop()],
    ['a repeated match', (f) => (f.tournament.draw.matches[1] = f.tournament.draw.matches[0])],
    ['a match across groups', (f) => {
      const m = f.tournament.draw.matches[0];
      m.b = f.tournament.draw.groups[1 - m.group][0];
      m.id = `${m.a}-${m.b}`;
    }],
    ['a pair on two courts at once', (f) => {
      const [first, ...rest] = f.tournament.draw.matches;
      const clash = rest.find((m: any) => m.slot !== first.slot && (m.a === first.a || m.b === first.a));
      const free = rest.find((m: any) => m.slot === first.slot);
      [clash.slot, clash.court, free.slot, free.court] = [free.slot, free.court, clash.slot, clash.court];
    }],
    ['two matches on one court at once', (f) => {
      const [first, second] = f.tournament.draw.matches;
      second.court = first.court;
    }],
    ['a court that does not exist', (f) => (f.tournament.draw.matches[0].court = 3)],
    ['scores as a list', (f) => (f.tournament.plays = [])],
  ])('refuses %s', (_, damage) => {
    expect(damaged(drawn(), damage)).not.toBeNull();
  });

  const first = drawn().draw!.matches[0]!.id;
  const score = (play: unknown) => (f: any) => (f.tournament.plays[first] = play);

  test.each<[string, unknown]>([
    ['letters that are not a side', rallies('aXb')],
    ['rallies after the win', rallies('a'.repeat(22), { changedEndsAfter: 11 })],
    ['points past a change of ends nobody confirmed', rallies('a'.repeat(12))],
    ['a change of ends at the wrong point', rallies('a'.repeat(12), { changedEndsAfter: 10 })],
    ['a change of ends that never came', rallies('aa', { changedEndsAfter: 2 })],
    ['a typed score nobody won', { ...rallies(''), typed: [20, 18] }],
    ['a typed score past the target', { ...rallies(''), typed: [22, 20] }],
    ['a typed score on top of rallies', { ...rallies('ab'), typed: [21, 18] }],
    ['a default without a final score', rallies('ab', { byDefault: true })],
    ['a missing field', { log: 'ab' }],
    ['nothing', null],
  ])('refuses a score with %s', (_, play) => {
    expect(damaged(drawn(), score(play))).not.toBeNull();
  });

  test('refuses a score for a match that is not in the schedule', () => {
    expect(damaged(drawn(), (f) => (f.tournament.plays['p1-p1'] = rallies('a')))).not.toBeNull();
    expect(damaged(newTournament(), (f) => (f.tournament.plays.sf1 = rallies('a')))).toBe('There are scores but no draw.');
  });

  test('refuses a stage that started before the one it depends on was over', () => {
    expect(damaged(drawn(), (f) => (f.tournament.plays.sf1 = rallies('a')))).toMatch('Semifinal 1');
    expect(damaged(groupsPlayed(), (f) => (f.tournament.plays.final = rallies('a')))).toMatch('Final');
    expect(damaged(semisPlayed(), (f) => delete f.tournament.plays[first])).toMatch('Semifinal 1');
  });
});
