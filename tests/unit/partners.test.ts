import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { packScores, unpackScores } from '../../src/core/compact';
import { combine } from '../../src/core/live';
import { mergeScores } from '../../src/core/merge';
import { seededRandom } from '../../src/core/random';
import {
  addPlayer,
  changeFormat,
  changePairs,
  changePartners,
  drawPairs,
  drawProblem,
  newTournament,
  pairName,
  pairsWithScores,
  removeDraw,
  removePlayer,
  renamePair,
  renamePlayer,
  scoredCount,
} from '../../src/core/tournament';
import type { Tournament } from '../../src/core/types';
import { errorOf, must, win } from './helpers';

function withPlayers(count = 16): Tournament {
  let t = must(changePartners(newTournament(), 'random'));
  while (t.config.players.length < count) t = must(addPlayer(t));
  while (t.config.players.length > count) t = must(removePlayer(t, t.config.players.at(-1)!.id));
  return t;
}

const drawnWith = (count?: number, seed = 1) => drawPairs(withPlayers(count), seededRandom(seed));
const names = (list: { name: string }[]) => list.map(({ name }) => name);
const inPairs = (t: Tournament) => t.config.pairs.map(({ name }) => name.split(' & '));
const file = (t: Tournament) => JSON.parse(makeBackup(t, new Date(0)));

describe('entering players', () => {
  test('pairs already entered become players, and the rest get a number', () => {
    let t = newTournament();
    for (const [id, name] of [['p1', 'Ana & Ben'], ['p2', 'Chloe / Dan'], ['p3', 'Eva and Finn'], ['p4', 'Ana & Gia'], ['p5', 'Andy & Sandy']] as const) {
      t = must(renamePair(t, id, name));
    }
    const { players } = must(changePartners(t, 'random')).config;
    expect(names(players)).toEqual([
      'Ana', 'Ben', 'Chloe', 'Dan', 'Eva', 'Finn', 'Player 7', 'Gia', 'Andy', 'Sandy',
      'Player 11', 'Player 12', 'Player 13', 'Player 14', 'Player 15', 'Player 16',
    ]);
  });

  test('changing between fixed and random loses nothing', () => {
    const pairs = must(renamePair(newTournament(), 'p1', 'Ana & Ben'));
    const players = must(renamePlayer(must(changePartners(pairs, 'random')), 'n3', 'Chloe'));
    const back = must(changePartners(players, 'fixed'));
    expect(back.config.pairs).toEqual(pairs.config.pairs);
    expect(must(changePartners(back, 'random'))).toEqual(players);
  });

  test('takes 8 to 24 players, each with a name of their own', () => {
    expect(errorOf(removePlayer(withPlayers(8), 'n1'))).toBe('A tournament needs 8 to 24 players.');
    expect(errorOf(addPlayer(withPlayers(24)))).toBe('A tournament needs 8 to 24 players.');
    const t = withPlayers();
    expect(errorOf(renamePlayer(t, 'n1', ' '))).toBe('Every player needs a name.');
    expect(errorOf(renamePlayer(t, 'n1', 'player 2'))).toBe('Two players are called "Player 2".');
    expect(errorOf(renamePlayer(t, 'n1', 'x'.repeat(19)))).toMatch('up to 18 characters');
    expect(errorOf(renamePlayer(t, 'n1', 'Ana & Ben'))).toBe('Enter one player here, not a pair.');
    expect(names(must(renamePlayer(t, 'n1', ' Ana ')).config.players)[0]).toBe('Ana');
  });

  test('an odd number of players waits for one more', () => {
    const t = withPlayers(17);
    expect(drawProblem(t.config)).toMatch('one has no partner');
    expect(drawPairs(t, seededRandom(1))).toBe(t);
    expect(drawProblem(must(addPlayer(t)).config)).toBeNull();
  });
});

describe('random partners', () => {
  test.each([8, 10, 12, 14, 16, 18, 20, 22, 24])('%i players: everyone has one partner', (count) => {
    const t = drawnWith(count);
    expect(t.config.pairs).toHaveLength(count / 2);
    expect(inPairs(t).flat().sort()).toEqual(names(withPlayers(count).config.players).sort());
    expect(t.draw!.groups.flat().sort()).toEqual(t.config.pairs.map(({ id }) => id).sort());
    expect(must(readBackup(makeBackup(t, new Date(0)))).tournament).toEqual(t);
  });

  test('every partner is about as likely', () => {
    const random = seededRandom(7);
    const times: Record<string, number> = {};
    for (let i = 0; i < 1400; i++) {
      const pair = inPairs(drawPairs(withPlayers(8), random)).find((players) => players.includes('Player 1'))!;
      const partner = pair.find((name) => name !== 'Player 1')!;
      times[partner] = (times[partner] ?? 0) + 1;
    }
    // 200 each on average. Outside this range is less likely than 1 in 1,000 for a fair draw.
    expect(Object.keys(times)).toHaveLength(7);
    for (const count of Object.values(times)) expect(Math.abs(count - 200)).toBeLessThan(50);
  });

  test('the groups are random too, whatever order was picked for fixed pairs', () => {
    const t = must(changePartners(must(changeFormat(newTournament(), { drawMode: 'seeded' })), 'random'));
    const groups = [1, 2, 3].map((seed) => drawPairs(t, seededRandom(seed)).draw!.groups.join('/'));
    expect(new Set(groups).size).toBe(3);
  });

  test('a new name changes the pair too, and keeps the scores', () => {
    const t = drawnWith();
    const scored = win(t, t.draw!.matches[0]!.id, 'a');
    const [first, second] = scored.config.players;
    const renamed = must(renamePlayer(scored, first!.id, 'Ana'));
    expect(pairName(renamed, 'p1')).toBe(`Ana & ${second!.name}`);
    expect(renamed.plays).toEqual(scored.plays);
  });

  test('the draw can be made again, or taken back with every player still there', () => {
    const t = drawnWith();
    const again = drawPairs(win(t, t.draw!.matches[0]!.id, 'a'), seededRandom(2));
    expect(names(again.config.pairs)).not.toEqual(names(t.config.pairs));
    expect(scoredCount(again)).toBe(0);
    const removed = removeDraw(t);
    expect(names(removed.config.players).sort()).toEqual(names(withPlayers().config.players).sort());
    expect(names(must(changePartners(removed, 'fixed')).config.pairs)).toEqual(names(t.config.pairs));
  });

  test('partners and players are fixed while there is a draw', () => {
    const t = drawnWith();
    for (const result of [changePartners(t, 'fixed'), addPlayer(t), removePlayer(t, 'n1')]) {
      expect(errorOf(result)).toBe('Remove the draw before changing this.');
    }
  });

  test('a new name on one phone and a score on another both stay', () => {
    const base = drawnWith();
    const id = base.draw!.matches[0]!.id;
    const mine = must(renamePlayer(base, base.config.players[0]!.id, 'Ana'));
    const { tournament, left } = combine(base, mine, win(base, id, 'a'), () => false);
    expect(left).toEqual([]);
    expect(tournament.config).toEqual(mine.config);
    expect(scoredCount(tournament)).toBe(1);
  });
});

/** Swaps the players in two places, counted from 0. */
function swapped(t: Tournament, x: number, y: number): Tournament {
  const order = t.config.players.map(({ id }) => id);
  [order[x], order[y]] = [order[y]!, order[x]!];
  return must(changePairs(t, order));
}

describe('pairs changed by hand', () => {
  test('two players swap, and everything else stays', () => {
    const drawn = drawnWith(14);
    const t = win(drawn, drawn.draw!.matches[0]!.id, 'a');
    const changed = swapped(t, 1, 4);
    const [before, after] = [inPairs(t), inPairs(changed)];
    expect(after[0]).toEqual([before[0]![0], before[2]![0]]);
    expect(after[2]).toEqual([before[0]![1], before[2]![1]]);
    expect(after.filter((_, i) => i !== 0 && i !== 2)).toEqual(before.filter((_, i) => i !== 0 && i !== 2));
    expect({ draw: changed.draw, plays: changed.plays }).toEqual({ draw: t.draw, plays: t.plays });
    expect(must(readBackup(makeBackup(changed, new Date(0)))).tournament).toEqual(changed);
    expect(swapped(changed, 1, 4)).toEqual(t);
  });

  test('says which pairs have scores', () => {
    const t = drawnWith();
    const { id, a, b } = t.draw!.matches[0]!;
    expect(pairsWithScores(t).size).toBe(0);
    expect([...pairsWithScores(win(t, id, 'b'))].sort()).toEqual([a, b].sort());
  });

  test('needs a random draw, and every player exactly once', () => {
    const t = drawnWith(8);
    const order = t.config.players.map(({ id }) => id);
    const fixed = drawPairs(newTournament(), seededRandom(1));
    for (const result of [
      changePairs(t, order.slice(2)),
      changePairs(t, [...order.slice(1), order[1]!]),
      changePairs(t, [...order.slice(1), 'n99']),
      changePairs(t, [...order, order[0]!]),
      changePairs(removeDraw(t), order),
      changePairs(fixed, []),
    ]) {
      expect(errorOf(result)).toBe('The players or the draw have changed.');
    }
  });

  test('on one phone, and a score on another, both stay', () => {
    const base = drawnWith();
    const mine = swapped(base, 0, 5);
    const { tournament, left } = combine(base, mine, win(base, base.draw!.matches[0]!.id, 'a'), () => false);
    expect(left).toEqual([]);
    expect(tournament.config).toEqual(mine.config);
    expect(scoredCount(tournament)).toBe(1);
  });

  test('phones with other pairs take no scores from each other', () => {
    const here = drawnWith();
    const there = win(swapped(here, 0, 5), here.draw!.matches[0]!.id, 'a');
    expect(errorOf(mergeScores(here, there))).toMatch('paired differently');
    expect(errorOf(unpackScores(packScores(there), here))).toMatch('paired differently');
    const same = swapped(here, 0, 5);
    expect(scoredCount(must(mergeScores(same, there)).tournament)).toBe(1);
    expect(must(unpackScores(packScores(there), same)).plays).toEqual(there.plays);
    // Who comes first in a pair makes no difference, and neither does a new name.
    const renamed = must(renamePlayer(swapped(here, 0, 1), here.config.players[0]!.id, 'Ana'));
    expect(must(unpackScores(packScores(renamed), here)).plays).toEqual({});
    expect(errorOf(unpackScores(packScores(drawnWith(16, 2)), here))).toBe('The other phone has a different draw.');
  });

  test('a QR code from before the pairs could change asks for an update', () => {
    const t = drawnWith();
    const bytes = [...atob(packScores(t).replace(/-/g, '+').replace(/_/g, '/'))].map((letter) => letter.charCodeAt(0));
    const mark = (list: number[]) => list.reduce((hash, byte) => Math.imul(hash ^ byte, 0x01000193), 0x811c9dc5);
    const old = [1, ...bytes.slice(1, -2)];
    const code = btoa(String.fromCharCode(...old, (mark(old) >>> 8) & 255, mark(old) & 255)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(errorOf(unpackScores(code, t))).toMatch('older version');
  });
});

describe('in a file', () => {
  test('an older app can still read a tournament with fixed pairs', () => {
    expect(file(newTournament()).version).toBe(2);
    expect(file(must(changePartners(withPlayers(), 'fixed'))).version).toBe(2);
    expect(file(withPlayers()).version).toBe(3);
  });

  test('a file from before random partners has fixed pairs', () => {
    const old = file(newTournament());
    delete old.tournament.config.partners;
    delete old.tournament.config.players;
    expect(must(readBackup(JSON.stringify(old))).tournament).toEqual(newTournament());
  });

  test.each<[string, (config: any) => void]>([
    ['a pair that is not its players', (c) => (c.pairs[0].name = 'Ana & Ben')],
    ['one player too few', (c) => c.players.pop()],
    ['two players too many', (c) => c.players.push({ id: 'n90', name: 'Ana' }, { id: 'n91', name: 'Ben' })],
    ['a repeated player id', (c) => (c.players[1].id = c.players[0].id)],
    ['a damaged player id', (c) => (c.players[1].id = 'p1')],
    ['no players', (c) => delete c.players],
    ['no partner setting', (c) => delete c.partners],
  ])('refuses %s', (_, damage) => {
    const copy = file(drawnWith());
    damage(copy.tournament.config);
    expect(errorOf(readBackup(JSON.stringify(copy)))).not.toBeNull();
  });
});
