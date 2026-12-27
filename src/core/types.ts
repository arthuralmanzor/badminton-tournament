export type Side = 'a' | 'b';
export type Stage = 'group' | 'semi' | 'final';
export type DrawMode = 'random' | 'seeded';
export type Partners = 'fixed' | 'random';

export interface Pair {
  id: string;
  name: string;
}

export interface Player {
  id: string;
  name: string;
}

export interface Rules {
  target: number;
  changeEndsAt: number;
  minutes: number;
}

export interface Config {
  partners: Partners;
  /** For random partners. In a draw the first two are the first pair, and so on. Empty until needed. */
  players: Player[];
  /** In seed order. With random partners, every draw makes new ones. */
  pairs: Pair[];
  drawMode: DrawMode;
  groupCount: number;
  courts: number;
  /** Minutes after midnight. */
  startsAt: number;
  endsAt: number;
  group: Rules;
  knockout: Rules;
  breakAfterGroups: number;
  breakBeforeFinal: number;
}

export interface GroupMatch {
  id: string;
  group: number;
  a: string;
  b: string;
  /** Time slot, from 0. */
  slot: number;
  /** Court number, from 1. */
  court: number;
}

export interface Draw {
  /** Drawn at random, so phones can tell copies of one draw from another tournament. */
  id: string;
  groups: string[][];
  matches: GroupMatch[];
  /** Every pair in a random order, drawn once. The earlier pair wins a dead-level tie. */
  lots: string[];
  /** Knockout stages played in the other order. It only shows on one court, where they take turns. */
  reversed: ('semi' | 'final')[];
}

export interface Play {
  /** One letter per rally, oldest first, for the side that won it. */
  log: string;
  /** How many rallies had been played when the pairs changed ends. */
  changedEndsAfter: number | null;
  /** True when side b is on the first (top or left) half of the screen. */
  swapped: boolean;
  /** A final score typed in. It replaces the rally log. */
  typed: [number, number] | null;
  /** The pair that lost couldn't play, or couldn't finish. */
  byDefault: boolean;
}

export interface Tournament {
  config: Config;
  draw: Draw | null;
  /** Keyed by match id. A match with no score has no entry. */
  plays: Record<string, Play>;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(error: string): Result<T> => ({ ok: false, error });
