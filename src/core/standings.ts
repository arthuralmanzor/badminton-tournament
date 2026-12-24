export interface MatchResult {
  a: string;
  b: string;
  scoreA: number;
  scoreB: number;
}

export interface Row {
  pair: string;
  played: number;
  won: number;
  lost: number;
  scored: number;
  conceded: number;
  difference: number;
}

export type TieBreak = 'head-to-head' | 'points' | 'random draw';

export interface Tie {
  by: TieBreak;
  /** In their final order. */
  pairs: string[];
}

export interface Table {
  rows: Row[];
  /** How each set of pairs level on wins was split. */
  ties: Tie[];
}

function tally(pair: string, results: readonly MatchResult[]): Row {
  const row: Row = { pair, played: 0, won: 0, lost: 0, scored: 0, conceded: 0, difference: 0 };
  for (const { a, b, scoreA, scoreB } of results) {
    if (pair !== a && pair !== b) continue;
    const [mine, theirs] = pair === a ? [scoreA, scoreB] : [scoreB, scoreA];
    row.played++;
    if (mine > theirs) row.won++;
    else row.lost++;
    row.scored += mine;
    row.conceded += theirs;
  }
  row.difference = row.scored - row.conceded;
  return row;
}

/** Splits rows into runs that `level` calls equal. The rows must already be sorted that way. */
function runs(rows: readonly Row[], level: (x: Row, y: Row) => boolean): Row[][] {
  const result: Row[][] = [];
  for (const row of rows) {
    const last = result.at(-1);
    if (last && level(last[0]!, row)) last.push(row);
    else result.push([row]);
  }
  return result;
}

const byPoints = (x: Row, y: Row) => y.difference - x.difference || y.scored - x.scored;

export function rankGroup(
  pairs: readonly string[],
  results: readonly MatchResult[],
  lots: readonly string[],
): Table {
  const ties: Tie[] = [];
  const byLot = (x: Row, y: Row) => lots.indexOf(x.pair) - lots.indexOf(y.pair);
  const settle = (by: TieBreak, rows: Row[]) => {
    ties.push({ by, pairs: rows.map((row) => row.pair) });
    return rows;
  };

  const splitTwo = (x: Row, y: Row): Row[] => {
    const met = results.find((r) => (r.a === x.pair && r.b === y.pair) || (r.a === y.pair && r.b === x.pair));
    // Not played yet, so the group is still running and this order is only provisional.
    if (!met) return [x, y].sort((p, q) => byPoints(p, q) || byLot(p, q));
    const first = met.scoreA > met.scoreB ? met.a : met.b;
    return settle('head-to-head', x.pair === first ? [x, y] : [y, x]);
  };

  const splitMany = (tied: Row[]): Row[] => {
    const sorted = [...tied].sort((x, y) => byPoints(x, y) || byLot(x, y));
    const level = runs(sorted, (x, y) => byPoints(x, y) === 0);
    const first = ties.length;
    const ordered = level.flatMap((run) => {
      if (run.length === 1) return run;
      return run.length === 2 ? splitTwo(run[0]!, run[1]!) : settle('random draw', run);
    });
    if (level.length > 1) ties.splice(first, 0, { by: 'points', pairs: ordered.map((row) => row.pair) });
    return ordered;
  };

  const rows = pairs.map((pair) => tally(pair, results)).sort((x, y) => y.won - x.won);
  const ranked = runs(rows, (x, y) => x.won === y.won).flatMap((tied) => {
    if (tied.length === 1) return tied;
    return tied.length === 2 ? splitTwo(tied[0]!, tied[1]!) : splitMany(tied);
  });
  return { rows: ranked, ties };
}
