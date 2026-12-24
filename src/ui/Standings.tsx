import type { Tie } from '../core/standings';
import { advancing, groupTables, pairName, podium, type GroupTable } from '../core/tournament';
import type { Tournament } from '../core/types';
import { go } from './route';

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

function TieNote({ t, tie }: { t: Tournament; tie: Tie }) {
  const names = tie.pairs.map((pair) => pairName(t, pair));
  if (tie.by === 'random draw') {
    return (
      <li class="by-draw">
        <strong>Placed by random draw:</strong> {listFormat.format(names)} are level on wins, point difference and points scored. The order comes from
        lots drawn when the groups were made.
      </li>
    );
  }
  return (
    <li>
      {tie.by === 'head-to-head'
        ? `${names[0]} are above ${names[1]} because they won the match between them.`
        : `${listFormat.format(names)} have the same wins, so points decide: difference first, then points scored.`}
    </li>
  );
}

function GroupStandings({ t, table }: { t: Tournament; table: GroupTable }) {
  const through = advancing(t.config);
  const drawnPairs = new Set(table.complete ? table.ties.filter((tie) => tie.by === 'random draw').flatMap((tie) => tie.pairs) : []);
  return (
    <section class="group">
      <h2 class="section-title">
        {table.name}
        <span>{table.complete ? 'Final order' : `${table.played} of ${table.total} played`}</span>
      </h2>
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="hidden">Place</span></th>
            <th scope="col" class="pair-column">Pair</th>
            <th scope="col"><abbr title="Won">W</abbr></th>
            <th scope="col"><abbr title="Lost">L</abbr></th>
            <th scope="col"><abbr title="Point difference">+/−</abbr></th>
            <th scope="col"><abbr title="Points scored">Pts</abbr></th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => (
            <tr key={row.pair} class={i < through ? 'through' : undefined}>
              <td>{i + 1}{drawnPairs.has(row.pair) && '*'}</td>
              <th scope="row" class="pair-column">{pairName(t, row.pair)}</th>
              <td>{row.won}</td>
              <td>{row.lost}</td>
              <td>{row.difference > 0 ? `+${row.difference}` : String(row.difference).replace('-', '−')}</td>
              <td>{row.scored}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {table.complete && table.ties.length > 0 && (
        <ul class="ties">
          {table.ties.map((tie) => (
            <TieNote key={tie.by + tie.pairs.join()} t={t} tie={tie} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function Standings({ t }: { t: Tournament }) {
  if (!t.draw) {
    return (
      <div class="empty">
        <h2>No groups yet</h2>
        <p>Make the draw in Setup first. The tables fill in as scores come in.</p>
        <button type="button" class="button primary" onClick={() => go('setup')}>
          Go to Setup
        </button>
      </div>
    );
  }
  const result = podium(t);
  return (
    <div class="standings">
      {result && (
        <section class="podium">
          <p>Winners</p>
          <h2>{pairName(t, result.first)}</h2>
          <ol start={2}>
            {[result.second, result.third, result.fourth].map((pair) => (
              <li key={pair}>{pairName(t, pair)}</li>
            ))}
          </ol>
        </section>
      )}
      {groupTables(t).map((table) => (
        <GroupStandings key={table.name} t={t} table={table} />
      ))}
      <p class="footnote">The top {advancing(t.config)} {t.config.groupCount === 1 ? '' : 'of each group '}go to the semifinals.</p>
    </div>
  );
}
