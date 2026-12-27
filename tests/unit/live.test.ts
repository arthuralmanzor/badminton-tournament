import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { isPasscode, makeCode, readCode, showCode } from '../../src/core/codes';
import {
  changedItems,
  combine,
  onlyWatches,
  readLive,
  readShared,
  scoredElsewhere,
  SETUP,
  share,
  writeShared,
  type Live,
  type Shared,
} from '../../src/core/live';
import type { Choice } from '../../src/core/merge';
import { seededRandom } from '../../src/core/random';
import {
  allMatches,
  changeRules,
  changeTimes,
  clearScores,
  drawPairs,
  lockedBy,
  newTournament,
  playMatch,
  removeDraw,
  renamePair,
  statusOf,
} from '../../src/core/tournament';
import type { Side, Tournament } from '../../src/core/types';
import { drawn, groupsPlayed, match, must, semisPlayed, win } from './helpers';

const START = drawn();
const IDS = START.draw!.matches.map((m) => m.id);
const [FIRST, SECOND] = IDS as [string, string];
const nobody = () => false;

const tap = (t: Tournament, id: string, log: string) =>
  [...log].reduce((next, side) => playMatch(next, id, { type: 'point', side: side as Side }), t);

/** Combines, and checks the phone could save and reopen the result. */
function combined(base: Tournament | null, mine: Tournament, theirs: Tournament, own = nobody as (item: string) => boolean, choices?: Record<string, Choice>) {
  const result = combine(base, mine, theirs, own, choices);
  expect(must(readBackup(makeBackup(result.tournament, new Date()))).tournament).toEqual(result.tournament);
  return result;
}

describe('what a phone has to send', () => {
  test('nothing when nothing changed, also after a trip through the shared copy', () => {
    const t = tap(win(START, FIRST, 'a'), SECOND, 'aab');
    const back = must(readShared(writeShared({ tournament: t, by: { [FIRST]: 'x' } }, new Date())));
    expect(back).toEqual({ tournament: t, by: { [FIRST]: 'x' } });
    expect(changedItems(back.tournament, t)).toEqual([]);
  });

  test('names each changed match, cleared ones too, and the setup', () => {
    const base = win(win(START, FIRST, 'a'), SECOND, 'a');
    expect(changedItems(base, playMatch(base, FIRST, { type: 'clear' }))).toEqual([FIRST]);
    expect(changedItems(base, must(renamePair(base, 'p1', 'Ana & Ben')))).toEqual([SETUP]);
    expect(changedItems(newTournament(), base).sort()).toEqual([SETUP, FIRST, SECOND].sort());
  });

  test('a new draw forgets who scored the old one', () => {
    const live = { code: '', watch: null, pass: null, newPass: null, me: 'me', rev: 3, base: win(START, FIRST, 'a'), by: { [FIRST]: 'other' } };
    expect(share(live, tap(live.base, SECOND, 'a')).by).toEqual({ [FIRST]: 'other', [SECOND]: 'me' });
    expect(share(live, drawPairs(live.base, seededRandom(9))).by).toEqual({ [SETUP]: 'me' });
  });
});

describe('putting two phones together', () => {
  test('changes to different matches both stay', () => {
    const result = combined(START, win(START, FIRST, 'a'), win(START, SECOND, 'b'));
    expect(result).toEqual({ tournament: expect.anything(), conflicts: [], left: [] });
    expect(result.tournament.plays).toEqual(win(win(START, FIRST, 'a'), SECOND, 'b').plays);
  });

  test('an undone point stays undone, and a cleared score stays cleared', () => {
    const base = tap(START, FIRST, 'aab');
    const undone = playMatch(base, FIRST, { type: 'undo' });
    const cleared = playMatch(base, FIRST, { type: 'clear' });
    const theirs = win(base, SECOND, 'a');
    expect(combined(base, undone, theirs).tournament.plays[FIRST]!.log).toBe('aa');
    expect(combined(base, cleared, theirs).tournament.plays[FIRST]).toBeUndefined();
    expect(combined(base, base, undone).tournament).toEqual(undone);
    expect(combined(base, base, cleared).tournament).toEqual(cleared);
  });

  test("a lost answer is no conflict: the shared copy is this phone's own older score", () => {
    const sent = tap(START, FIRST, 'aab');
    const undone = playMatch(sent, FIRST, { type: 'undo' });
    const now = tap(undone, FIRST, 'a');
    expect(combined(START, now, sent, (item) => item === FIRST)).toEqual({ tournament: now, conflicts: [], left: [] });
  });

  test('two different scores for one match are asked about, and one that goes on is not', () => {
    const mine = win(START, FIRST, 'a', 15);
    const theirs = win(START, FIRST, 'b', 18);
    expect(combined(START, mine, theirs).conflicts.map((c) => c.match.id)).toEqual([FIRST]);
    expect(combined(START, mine, theirs, nobody, { [FIRST]: 'mine' }).tournament).toEqual(mine);
    expect(combined(START, mine, theirs, nobody, { [FIRST]: 'theirs' }).tournament).toEqual(theirs);
    const [early, later] = [tap(START, FIRST, 'ab'), tap(START, FIRST, 'abba')];
    expect(combined(START, early, later)).toMatchObject({ tournament: later, conflicts: [] });
    expect(combined(START, later, early)).toMatchObject({ tournament: later, conflicts: [] });
  });

  test('a score beats a clear made without knowing about it', () => {
    const base = tap(START, FIRST, 'aa');
    const cleared = playMatch(base, FIRST, { type: 'clear' });
    const went = tap(base, FIRST, 'b');
    expect(combined(base, cleared, went).tournament).toEqual(went);
    expect(combined(base, went, cleared).tournament.plays).toEqual(went.plays);
  });

  test('joining with the same draw keeps the scores of both, with the shared names', () => {
    const theirs = must(renamePair(win(START, SECOND, 'a'), 'p1', 'Ana & Ben'));
    const result = combined(null, win(START, FIRST, 'a'), theirs);
    expect(Object.keys(result.tournament.plays).sort()).toEqual([FIRST, SECOND].sort());
    expect(result.tournament.config).toEqual(theirs.config);
    expect(result.left).toEqual([]);
  });

  test('joining with another draw takes the shared tournament as it is', () => {
    const theirs = win(drawn({ seed: 2 }), FIRST, 'a');
    expect(combined(null, win(START, FIRST, 'b'), theirs)).toEqual({ tournament: theirs, conflicts: [], left: [] });
  });
});

describe('the setup', () => {
  test('a new time and a new score from two phones both stay', () => {
    const later = must(changeTimes(START, { startsAt: 15 * 60 }));
    const scored = win(START, FIRST, 'a');
    for (const [mine, theirs] of [[later, scored], [scored, later]] as const) {
      const { tournament, left } = combined(START, mine, theirs);
      expect(tournament).toEqual({ ...later, plays: scored.plays });
      expect(left).toEqual([]);
    }
  });

  test('two different changes keep the one that arrived first, and say so', () => {
    const mine = must(renamePair(START, 'p1', 'Mine'));
    const theirs = must(renamePair(START, 'p2', 'Theirs'));
    expect(combined(START, mine, theirs)).toMatchObject({ tournament: theirs, left: [expect.stringContaining('Setup')] });
    expect(combined(START, mine, theirs, (item) => item === SETUP)).toMatchObject({ tournament: mine, left: [] });
  });

  test('new points to win are left out when a match was already scored with the old ones', () => {
    const mine = must(changeRules(START, 'group', { target: 15 }));
    const theirs = win(START, FIRST, 'a', 18);
    expect(combined(START, mine, theirs)).toMatchObject({ tournament: theirs, left: [expect.stringContaining('Setup')] });
    expect(combined(START, theirs, mine)).toMatchObject({ tournament: mine, left: [expect.stringContaining('21–18')] });
  });

  test('a new draw, or none, replaces the old scores everywhere', () => {
    const base = win(START, FIRST, 'a');
    for (const redone of [drawPairs(base, seededRandom(9)), removeDraw(base)]) {
      expect(combined(base, base, redone)).toMatchObject({ tournament: redone, left: [expect.stringContaining('old draw')] });
      expect(combined(base, redone, win(base, SECOND, 'a'))).toMatchObject({ tournament: redone, left: [] });
    }
  });

  test('clearing all scores keeps one that came in meanwhile', () => {
    const base = win(START, FIRST, 'a');
    expect(combined(base, clearScores(base), win(base, SECOND, 'a')).tournament.plays).toEqual(win(START, SECOND, 'a').plays);
  });
});

describe('later stages', () => {
  const groups = groupsPlayed();
  const top = match(groups, 'sf1').a.pair!;
  // Turns the results of one pair around, so other pairs reach the semifinals.
  const upset = IDS.filter((id) => id.split('-').includes(top)).reduce(
    (t, id) => win(t, id, id.startsWith(`${top}-`) ? 'b' : 'a', 0),
    groups,
  );

  test('a group score corrected after a semifinal started elsewhere is left out', () => {
    const theirs = win(groups, 'sf1', 'a');
    const result = combined(groups, upset, theirs);
    expect(result.tournament).toEqual(theirs);
    expect(result.left.length).toBeGreaterThan(0);
  });

  test('a semifinal between pairs that no longer meet is left out, with its score', () => {
    const result = combined(groups, win(groups, 'sf1', 'a', 12), upset);
    expect(result.tournament).toEqual(upset);
    expect(result.left).toEqual([expect.stringContaining('31–12')]);
  });

  test('group results and the semifinal after them arrive together', () => {
    const base = playMatch(groups, IDS.at(-1)!, { type: 'clear' });
    const mine = win(win(base, IDS.at(-1)!, 'a'), 'sf1', 'a');
    expect(combined(base, mine, base)).toEqual({ tournament: mine, conflicts: [], left: [] });
  });

  test('each phone plays one semifinal', () => {
    const { tournament } = combined(groups, win(groups, 'sf1', 'a'), win(groups, 'sf2', 'a'));
    expect(tournament.plays).toEqual(semisPlayed().plays);
  });
});

describe('what a phone keeps between visits', () => {
  const live: Live = { code: 'ABCDEFGH0123', watch: 'ABCD0123', pass: '2468', newPass: '1357', me: 'me', rev: 4, base: win(START, FIRST, 'a'), by: { [FIRST]: 'other' } };
  const saved = (extra: object) => makeBackup(START, new Date(), extra);

  test('comes back the same, and is never part of a normal backup', () => {
    expect(readLive(saved({ live }))).toEqual(live);
    expect(readLive(saved({}))).toBeNull();
    // As it was saved before there were codes for watching and passcodes.
    const { watch: _, pass: __, newPass: ___, ...older } = live;
    expect(readLive(saved({ live: older }))).toEqual({ ...live, watch: null, pass: null, newPass: null });
  });

  test('an update of the app finds everything an older one saved', () => {
    const base = playMatch(win(START, FIRST, 'a'), SECOND, { type: 'swap' });
    const older = (...missing: string[]) => {
      const file = JSON.parse(saved({ live: { ...live, base } }), (key, value) => (missing.includes(key) ? undefined : value));
      return JSON.stringify({ ...file, version: 2 });
    };
    // Before delays and defaults, and before that without random partners.
    for (const file of [older('reversed', 'byDefault'), older('reversed', 'byDefault', 'partners', 'players')]) {
      expect(file).not.toContain('reversed');
      expect(readLive(file)).toEqual({ ...live, base });
      expect(must(readBackup(file)).tournament).toEqual(START);
    }
  });

  test('starts over from the shared copy when it is damaged, instead of sending something wrong', () => {
    const again = { ...live, rev: 0, base: null, by: {} };
    const damaged = [{ ...START, plays: { nonsense: {} } }, { ...START, draw: {} }, { ...START, config: null }, {}, 'text', null];
    for (const damage of [...damaged.map((base) => ({ base })), { rev: 'x' }]) {
      expect(readLive(saved({ live: { ...live, ...damage } }))).toEqual(again);
    }
  });
});

test('only a score last changed on another phone counts as scored elsewhere', () => {
  const t = tap(START, FIRST, 'a');
  const live: Live = { code: '', watch: null, pass: null, newPass: null, me: 'me', rev: 1, base: t, by: { [FIRST]: 'other' } };
  expect(scoredElsewhere(live, t, FIRST)).toBe(true);
  expect(scoredElsewhere(live, tap(t, FIRST, 'b'), FIRST)).toBe(false);
  expect(scoredElsewhere({ ...live, by: { [FIRST]: 'me' } }, t, FIRST)).toBe(false);
  expect(scoredElsewhere(live, START, FIRST)).toBe(false);
});

test('a phone only watches when it joined with the shorter code', () => {
  const live: Live = { code: '7KQ2M4XD', watch: null, pass: null, newPass: null, me: 'me', rev: 1, base: START, by: {} };
  expect(onlyWatches(live)).toBe(true);
  expect(onlyWatches({ ...live, code: 'ABCDEFGH0123' })).toBe(false);
  expect(onlyWatches(null)).toBe(false);
});

describe('codes', () => {
  const code = makeCode(Uint8Array.from({ length: 12 }, (_, i) => i * 21));

  test('are read from a link and as typed', () => {
    expect(readCode(`https://example.com/app/#/join/${code}`)).toBe(code);
    expect(readCode(` ${showCode(code).toLowerCase()} `)).toBe(code);
    expect(readCode('ohil-0000-0000')).toBe('0H1100000000');
    expect(readCode('https://example.com/app/#/join/7kq2-m4xd')).toBe('7KQ2M4XD');
  });

  test('anything else is refused', () => {
    for (const text of ['', 'ABCD', '7KQ2-M4XD-9', `${code}A`, 'https://example.com/', 'UUUU-UUUU-UUUU']) expect(readCode(text)).toBeNull();
  });

  test('a passcode is 4 to 8 digits', () => {
    expect(['0000', '12345678'].every(isPasscode)).toBe(true);
    expect(['', '123', '123456789', '12a4', '12 34', '1234\n'].some(isPasscode)).toBe(false);
  });
});

/**
 * Three phones score, undo, clear and change the setup at random, each with a connection that comes
 * and goes and answers that get lost. The backend is one version number and one copy.
 */
test.each(Array.from({ length: 40 }, (_, i) => i + 1))('phones with a bad connection end up the same (run %i)', (seed) => {
  const random = seededRandom(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  const start = drawn({ pairs: 5, groups: 1 });
  let server: { rev: number; shared: Shared } = { rev: 1, shared: { tournament: start, by: {} } };
  const phones = ['x', 'y', 'z'].map((me) => ({ t: start, live: { code: '', me, rev: 1, base: start, by: {} } as Live & { base: Tournament } }));
  type Phone = (typeof phones)[number];

  const sync = (phone: Phone, lossy: boolean) => {
    for (let round = 0; round < 20; round++) {
      const { live, t } = phone;
      const changed = changedItems(live.base, t).length > 0;
      if (!changed && server.rev === live.rev) return;
      if (changed && server.rev === live.rev) {
        const shared = share(live, t);
        server = { rev: server.rev + 1, shared: must(readShared(writeShared(shared, new Date(0)))) };
        if (lossy && random() < 0.5) return;
        phone.live = { ...live, rev: server.rev, base: t, by: shared.by };
        continue;
      }
      const { tournament, by } = server.shared;
      const choices = Object.fromEntries(allMatches(t).map((m) => [m.id, pick(['mine', 'theirs'] as const)]));
      phone.t = combined(live.base, t, tournament, (item) => by[item] === live.me, choices).tournament;
      phone.live = { ...live, rev: server.rev, base: tournament, by };
    }
    throw new Error('Never settled.');
  };

  for (let step = 0; step < 250; step++) {
    const phone = pick(phones);
    const open = allMatches(phone.t).filter((m) => statusOf(phone.t, m) !== 'waiting' && !lockedBy(phone.t, m.stage));
    const { id, rules } = pick(open);
    const action = random();
    const next = pick<Side>(['a', 'b']);
    if (action < 0.45) phone.t = playMatch(phone.t, id, { type: 'point', side: next });
    else if (action < 0.75) phone.t = playMatch(phone.t, id, { type: 'type final', a: next === 'a' ? rules.target : 5, b: next === 'a' ? 7 : rules.target });
    else if (action < 0.8) phone.t = playMatch(phone.t, id, { type: 'undo' });
    else if (action < 0.82) phone.t = playMatch(phone.t, id, { type: 'clear' });
    else if (action < 0.84) phone.t = must(renamePair(phone.t, 'p1', `Name ${step}`));
    if (random() < 0.3) sync(phone, true);
  }
  for (const phone of [...phones, ...phones]) sync(phone, false);
  for (const phone of phones) expect(phone.t).toEqual(server.shared.tournament);
});
