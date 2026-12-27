import { describe, expect, test } from 'vitest';
import { packScores, unpackScores } from '../../src/core/compact';
import { mergeScores } from '../../src/core/merge';
import { seededRandom } from '../../src/core/random';
import { hasScore } from '../../src/core/scoring';
import { allMatches, changeCourts, changeRules, playMatch, statusOf } from '../../src/core/tournament';
import type { Tournament } from '../../src/core/types';
import { drawn, errorOf, must, semisPlayed, win, type Options } from './helpers';

/** Plays everything rally by rally, or stops partway. */
function played(options: Options, matches = Number.POSITIVE_INFINITY, seed = 5): Tournament {
  const random = seededRandom(seed);
  let t = drawn(options);
  for (let count = 0; count < matches; count++) {
    const open = allMatches(t).find((m) => statusOf(t, m) === 'ready' || statusOf(t, m) === 'live');
    if (!open) return t;
    // The last one stays unfinished, with the change of ends still to be confirmed or just confirmed.
    const rallies = count === matches - 1 ? 14 : Number.POSITIVE_INFINITY;
    for (let k = 0; k < rallies && statusOf(t, open) !== 'done'; k++) {
      const before = t;
      t = playMatch(t, open.id, { type: 'point', side: random() < 0.55 ? 'a' : 'b' });
      if (t.plays[open.id]!.log === before.plays[open.id]?.log) t = playMatch(t, open.id, { type: 'change ends' });
    }
  }
  return t;
}

const scored = (t: Tournament) => Object.fromEntries(Object.entries(t.plays).filter(([, play]) => hasScore(play)));

describe('scores in a QR code', () => {
  test.each([
    [{ pairs: 8 }, 0],
    [{ pairs: 8 }, 5],
    [{ pairs: 8 }, 13],
    [{ pairs: 8 }, 99],
    [{ pairs: 12, courts: 3 }, 99],
    [{ pairs: 5, groups: 1, courts: 1 }, 7],
  ])('come out as they went in: %o after %i matches', (options, matches) => {
    const t = played(options, matches);
    expect(must(unpackScores(packScores(t), drawn(options))).plays).toEqual(scored(t));
  });

  test('typed scores, swapped sides and a no-show too', () => {
    let t = semisPlayed();
    t = playMatch(t, 'final', { type: 'point', side: 'b' });
    t = playMatch(t, 'final', { type: 'swap' });
    t = win(t, 'third', 'b', 0);
    expect(must(unpackScores(packScores(t), drawn())).plays).toEqual(scored(t));
  });

  test('a default is still one on the other phone', () => {
    const [first, second] = drawn().draw!.matches;
    let t = playMatch(playMatch(drawn(), first!.id, { type: 'point', side: 'b' }), first!.id, { type: 'default', side: 'b' });
    t = playMatch(t, second!.id, { type: 'default', side: 'a' });
    const { plays } = must(unpackScores(packScores(t), drawn()));
    expect(plays).toEqual(scored(t));
    expect(plays[first!.id]).toMatchObject({ typed: [21, 1], byDefault: true });
  });

  test('a match with nothing scored is left out', () => {
    const t = playMatch(drawn(), drawn().draw!.matches[0]!.id, { type: 'swap' });
    expect(must(unpackScores(packScores(t), drawn())).plays).toEqual({});
  });

  test('stay small enough to scan easily', () => {
    expect(packScores(played({ pairs: 8 })).length).toBeLessThan(300);
    expect(packScores(played({ pairs: 12 })).length).toBeLessThan(600);
  });

  test("don't depend on the courts, which can differ per phone", () => {
    const t = played({ pairs: 8 }, 6);
    const here = must(changeCourts(drawn(), 3));
    expect(must(unpackScores(packScores(t), here)).plays).toEqual(scored(t));
  });

  test('bring the points to win along, so scores from other rules are refused', () => {
    const shorter = win(must(changeRules(drawn(), 'group', { target: 15 })), drawn().draw!.matches[0]!.id, 'a');
    const here = win(drawn(), drawn().draw!.matches[1]!.id, 'a');
    const theirs = must(unpackScores(packScores(shorter), here));
    expect(theirs.config.group.target).toBe(15);
    expect(errorOf(mergeScores(here, theirs))).toContain('to 21 with ends changed at 11 on this phone, but to 15');
  });

  test('a code from another draw, or from a newer version, says so', () => {
    const code = packScores(played({ pairs: 8 }, 3));
    expect(errorOf(unpackScores(code, drawn({ seed: 2 })))).toBe('The other phone has a different draw.');
    // A newer version may write everything else in another way, except for the check at the end.
    expect(errorOf(unpackScores('A16y', drawn()))).toContain('newer version');
  });

  test('a code with a letter lost, added or changed is refused', () => {
    const code = packScores(played({ pairs: 8 }, 8));
    for (const bad of ['', 'A', '!', '====', `${code}AAAA`]) expect(unpackScores(bad, drawn()).ok, bad).toBe(false);
    for (let i = 0; i < code.length - 1; i++) {
      expect(unpackScores(code.slice(0, i), drawn()).ok, `cut at ${i}`).toBe(false);
      const other = code[i] === 'x' ? 'y' : 'x';
      expect(unpackScores(code.slice(0, i) + other + code.slice(i + 1), drawn()).ok, `changed at ${i}`).toBe(false);
    }
  });
});
