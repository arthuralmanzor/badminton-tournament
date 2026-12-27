import { seededRandom, type Random } from './random';
import type { Config, Draw, GroupMatch } from './types';

export interface Fixture {
  id: string;
  group: number;
  a: string;
  b: string;
}

/** Round robin by the circle method: each inner list is a round in which no pair plays twice. */
export function roundRobin(pairs: readonly string[], group: number): Fixture[][] {
  const circle: (string | null)[] = pairs.length % 2 === 0 ? [...pairs] : [...pairs, null];
  const rounds: Fixture[][] = [];
  for (let round = 0; round < circle.length - 1; round++) {
    const fixtures: Fixture[] = [];
    for (let i = 0; i < circle.length / 2; i++) {
      const a = circle[i];
      const b = circle[circle.length - 1 - i];
      if (a && b) fixtures.push({ id: `${a}-${b}`, group, a, b });
    }
    rounds.push(fixtures);
    circle.splice(1, 0, circle.pop()!);
  }
  return rounds;
}

/**
 * The fewest slots that can hold every group match. A pair plays once per slot, so a group needs
 * its own number of rounds, and the courts have to hold every match.
 */
export function fewestSlots(groupSizes: readonly number[], courts: number): number {
  const rounds = groupSizes.map((size) => (size < 2 ? 0 : size % 2 === 0 ? size - 1 : size));
  const matches = groupSizes.reduce((sum, size) => sum + (size * (size - 1)) / 2, 0);
  return Math.max(...rounds, Math.ceil(matches / courts));
}

const shares = (x: Fixture, y: Fixture) => x.a === y.a || x.a === y.b || x.b === y.a || x.b === y.b;

interface Chain {
  left: Fixture[];
  right: Fixture[];
}

/** Matches linked through shared pairs across two slots. Each chain can trade slots as a whole. */
function chains(left: Fixture[], right: Fixture[]): Chain[] {
  const waiting = new Set([...left, ...right]);
  const inLeft = new Set(left);
  const result: Chain[] = [];
  for (const first of waiting) {
    waiting.delete(first);
    const chain = [first];
    for (const fixture of chain) {
      for (const other of waiting) {
        if (shares(fixture, other)) {
          waiting.delete(other);
          chain.push(other);
        }
      }
    }
    result.push({ left: chain.filter((f) => inLeft.has(f)), right: chain.filter((f) => !inLeft.has(f)) });
  }
  return result;
}

function trade(left: Fixture[], right: Fixture[], chain: Chain): Chain {
  return {
    left: [...left.filter((f) => !chain.left.includes(f)), ...chain.right],
    right: [...right.filter((f) => !chain.right.includes(f)), ...chain.left],
  };
}

/** A valid plan in the fewest slots: rounds side by side, then evened out until every slot fits. */
function fillSlots(groups: readonly (readonly string[])[], courts: number): Fixture[][] {
  const count = fewestSlots(groups.map((group) => group.length), courts);
  const slots: Fixture[][] = Array.from({ length: count }, () => []);
  groups.forEach((pairs, group) =>
    roundRobin(pairs, group).forEach((round, i) => slots[i]!.push(...round)),
  );
  for (;;) {
    const sizes = slots.map((slot) => slot.length);
    const most = sizes.indexOf(Math.max(...sizes));
    if (sizes[most]! <= courts) return slots;
    const least = sizes.indexOf(Math.min(...sizes));
    // The fuller slot always owns a chain with one match more than the emptier slot has in it.
    const chain = chains(slots[most]!, slots[least]!).find((c) => c.left.length > c.right.length)!;
    const traded = trade(slots[most]!, slots[least]!, chain);
    slots[most] = traded.left;
    slots[least] = traded.right;
  }
}

/** How many times a pair plays in two slots running, counted over all pairs. */
export function backToBackCount(matches: readonly Pick<GroupMatch, 'a' | 'b' | 'slot'>[]): number {
  const playing = new Set(matches.flatMap((m) => [`${m.a}@${m.slot}`, `${m.b}@${m.slot}`]));
  return matches
    .flatMap((m) => [m.a, m.b].map((pair) => `${pair}@${m.slot + 1}`))
    .filter((key) => playing.has(key)).length;
}

const RUNS = 4;
const STEPS = 30_000;
// One more back-to-back always outweighs how evenly they are shared out.
const PER_BACK_TO_BACK = 10_000;

type Cost = (slots: readonly Fixture[][]) => number;

/** Counts back-to-backs first, then how unevenly the pairs share them. */
function restCost(pairs: readonly string[]): Cost {
  const bit = new Map(pairs.map((pair, i) => [pair, 1 << i]));
  return (slots) => {
    const perPair = new Array<number>(pairs.length).fill(0);
    let total = 0;
    let before = 0;
    for (const slot of slots) {
      let now = 0;
      for (const fixture of slot) now |= bit.get(fixture.a)! | bit.get(fixture.b)!;
      for (let both = before & now; both; both &= both - 1) {
        perPair[31 - Math.clz32(both & -both)]!++;
        total++;
      }
      before = now;
    }
    return total * PER_BACK_TO_BACK + perPair.reduce((sum, n) => sum + n * n, 0);
  };
}

/** Exchanges a chain of matches between two slots, or returns null when the courts can't hold it. */
function tradeSome(x: Fixture[], y: Fixture[], courts: number, pick: (n: number) => number): Chain | null {
  const options = chains(x, y);
  const chosen = options[pick(options.length)]!;
  const traded = trade(x, y, chosen);
  if (traded.left.length <= courts && traded.right.length <= courts) return traded;
  // Full slots can only trade evenly, so a second chain goes the other way.
  const surplus = chosen.left.length - chosen.right.length;
  const returns = options.filter((chain) => chain.right.length - chain.left.length === surplus);
  return returns.length === 0 ? null : trade(traded.left, traded.right, returns[pick(returns.length)]!);
}

/** One run of simulated annealing over slot order and trades. Every step keeps the plan valid. */
function anneal(start: Fixture[][], courts: number, cost: Cost, random: Random): Fixture[][] {
  const pick = (n: number) => Math.floor(random() * n);
  let slots = start;
  let current = cost(slots);
  let best = slots;
  let bestCost = current;
  for (let step = 0; step < STEPS && bestCost > 0; step++) {
    const i = pick(slots.length);
    const j = (i + 1 + pick(slots.length - 1)) % slots.length;
    const swapped = random() < 0.5 ? { left: slots[j]!, right: slots[i]! } : tradeSome(slots[i]!, slots[j]!, courts, pick);
    if (!swapped) continue;
    const next = [...slots];
    next[i] = swapped.left;
    next[j] = swapped.right;
    const nextCost = cost(next);
    const heat = PER_BACK_TO_BACK * 0.3 * (1 - step / STEPS);
    if (nextCost > current && random() >= Math.exp((current - nextCost) / heat)) continue;
    slots = next;
    current = nextCost;
    if (current < bestCost) {
      best = slots;
      bestCost = current;
    }
  }
  return best;
}

/** Puts as much rest as it can between each pair's matches, keeping the same number of slots. */
function spreadOut(start: Fixture[][], courts: number): Fixture[][] {
  if (start.length < 2) return start;
  const pairs = [...new Set(start.flat().flatMap((f) => [f.a, f.b]))];
  const cost = restCost(pairs);
  // A pair with n matches in s slots repeats at least 2n - s - 1 times.
  const fewest = pairs.reduce((sum, pair) => {
    const played = start.flat().filter((f) => f.a === pair || f.b === pair).length;
    return sum + Math.max(0, 2 * played - start.length - 1);
  }, 0);
  const random = seededRandom(start.length * 31 + courts);
  let best = start;
  for (let run = 0; run < RUNS && cost(best) >= (fewest + 1) * PER_BACK_TO_BACK; run++) {
    const found = anneal(start, courts, cost, random);
    if (cost(found) < cost(best)) best = found;
  }
  return best;
}

export function scheduleGroups(groups: readonly (readonly string[])[], courts: number): GroupMatch[] {
  return spreadOut(fillSlots(groups, courts), courts).flatMap((fixtures, slot) =>
    fixtures.map((fixture, i) => ({ ...fixture, slot, court: i + 1 })),
  );
}

export interface KnockoutTime {
  court: number;
  startsAt: number;
}

export interface Timetable {
  groupsEndAt: number;
  semis: [KnockoutTime, KnockoutTime];
  final: KnockoutTime;
  third: KnockoutTime;
  finishesAt: number;
  /** Minutes past the end of the booking, 0 when the day fits. */
  overrun: number;
}

export function timetable(config: Config, slots: number, reversed: Draw['reversed'] = []): Timetable {
  const { startsAt, endsAt, group, knockout, breakAfterGroups, breakBeforeFinal } = config;
  const together = config.courts >= 2;
  const groupsEndAt = startsAt + slots * group.minutes;
  const semisAt = groupsEndAt + breakAfterGroups;
  /** Side by side on two courts, or one after the other on a single court. */
  const two = (from: number): [KnockoutTime, KnockoutTime] => [
    { court: 1, startsAt: from },
    together ? { court: 2, startsAt: from } : { court: 1, startsAt: from + knockout.minutes },
  ];
  const semis = two(semisAt);
  const finalsAt = semis[1].startsAt + knockout.minutes + breakBeforeFinal;
  const finals = two(finalsAt);
  const finishesAt = finals[1].startsAt + knockout.minutes;
  if (!together && reversed.includes('semi')) semis.reverse();
  // On one court the 3rd place match goes first, so the final ends the day.
  if (!together && !reversed.includes('final')) finals.reverse();
  return {
    groupsEndAt,
    semis,
    final: finals[0],
    third: finals[1],
    finishesAt,
    overrun: Math.max(0, finishesAt - endsAt),
  };
}
