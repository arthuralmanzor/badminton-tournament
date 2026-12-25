import { describe, expect, test } from 'vitest';
import { makeBackup, readBackup } from '../../src/core/backup';
import { combine } from '../../src/core/live';
import { seededRandom } from '../../src/core/random';
import {
  addPlayer,
  changeFormat,
  changePartners,
  drawPairs,
  drawProblem,
  newTournament,
  pairName,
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
