import { useState } from 'preact/hooks';
import { scoreOf, winnerOf } from '../core/scoring';
import { formatDuration, formatTime } from '../core/time';
import { allMatches, boardOf, dayPlan, pairName, statusOf, unfinished, type Busy, type Entrant, type Match } from '../core/tournament';
import type { Side, Tournament } from '../core/types';
import { shareScores } from './files';
import { FinalScore } from './FinalScore';
import { Icon } from './Icon';
import { pickFiles } from './importFiles';
import { askToJoin, liveAvailable } from './live';
import { Page } from './Page';
import { go, openMatch } from './route';

const SIDES = ['a', 'b'] as const;

const entrantName = (t: Tournament, entrant: Entrant) => (entrant.pair ? pairName(t, entrant.pair) : entrant.place);

/** The match a court is on now. The only filled cards in the app, because they are what gets tapped. */
function CourtCard({ t, match, busy }: { t: Tournament; match: Match; busy: Busy | null }) {
  const live = statusOf(t, match) === 'live';
  const score = scoreOf(t.plays[match.id]);
  return (
    <button type="button" class="court-card" data-match={match.id} onClick={() => openMatch(match.id)}>
      <span class="court-card-head">
        <span>Court {match.court}{match.stage !== 'group' && `, ${match.title.toLowerCase()}`}</span>
        <span>{formatTime(match.startsAt)}</span>
      </span>
      <span class="court-card-pairs">
        {SIDES.map((side) => (
          <span key={side}>
            <span class="name">{entrantName(t, match[side])}</span>
            {live && <span class="points">{score[side]}</span>}
          </span>
        ))}
        {!live && <span class="start">Start</span>}
      </span>
      {busy && <span class="busy">{pairName(t, busy.pair)} play on court {busy.court} first.</span>}
    </button>
  );
}

function MatchRow({ t, match }: { t: Tournament; match: Match }) {
  const winner = winnerOf(t.plays[match.id], match.rules);
  const score = scoreOf(t.plays[match.id]);
  const line = (side: Side) => (
    <span class={winner === side ? 'winner' : undefined}>
      <span class="name">{entrantName(t, match[side])}</span>
      {winner && <span class="points">{score[side]}</span>}
    </span>
  );
  return (
    <button type="button" class="match" disabled={statusOf(t, match) === 'waiting'} data-match={match.id} onClick={() => openMatch(match.id)}>
      <span class="pairs">
        {line('a')}
        {line('b')}
      </span>
      {!winner && <span class="where">Court {match.court}</span>}
    </button>
  );
}

const STAGES = { group: null, semi: 'Semifinals', final: 'Final and 3rd place' };

function Schedule({ t, matches }: { t: Tournament; matches: Match[] }) {
  const slots = [...new Set(matches.map((match) => match.startsAt))];
  return (
    <ol class="schedule">
      {slots.map((startsAt) => {
        const together = matches.filter((match) => match.startsAt === startsAt);
        const stage = STAGES[together[0]!.stage];
        return (
          <li key={startsAt}>
            <h3>
              {formatTime(startsAt)}
              {stage && <span>{stage}</span>}
            </h3>
            {together.map((match) => (
              <MatchRow key={match.id} t={t} match={match} />
            ))}
          </li>
        );
      })}
    </ol>
  );
}

export function Matches({ t }: { t: Tournament }) {
  const [adding, setAdding] = useState(false);
  const plan = dayPlan(t);
  if (!plan) {
    return (
      <Page title="Matches">
        <div class="empty">
          <h2>No draw yet</h2>
          <p>Enter the pairs and make the draw. The matches show up here.</p>
          <button type="button" class="button primary" onClick={() => go('setup')}>Go to Setup</button>
          {liveAvailable && <button type="button" class="button plain" onClick={askToJoin}>Join live scores</button>}
          <button type="button" class="button plain" onClick={pickFiles}>Import from another phone</button>
        </div>
      </Page>
    );
  }

  const { now, later, done } = boardOf(t);
  const open = unfinished(t);
  const total = allMatches(t).length;

  return (
    <Page
      title="Matches"
      menu={[
        { label: 'Add a finished match', icon: 'plus', disabled: open.length === 0, run: () => setAdding(true) },
        { label: 'Share scores', icon: 'share', run: shareScores },
        { label: 'Import scores', icon: 'import', run: pickFiles },
      ]}
    >
      <div class="progress">
        <progress max={total} value={done.length} aria-label="Matches played" />
        <p>
          <span>{done.length} of {total} played</span>
          {done.length < total && <Finish finishesAt={plan.finishesAt} endsAt={t.config.endsAt} />}
        </p>
      </div>

      {now.length > 0 && (
        <section>
          <h2 class="section-title">On court</h2>
          <div class="court-cards">
            {now.map(({ match, busy }) => (
              <CourtCard key={match.id} t={t} match={match} busy={busy} />
            ))}
          </div>
        </section>
      )}

      {later.length > 0 && (
        <section>
          <h2 class="section-title">Next</h2>
          <Schedule t={t} matches={later} />
        </section>
      )}

      {done.length === total && (
        <div class="empty">
          <h2>All matches played</h2>
          <button type="button" class="button primary" onClick={() => go('standings')}>See the results</button>
        </div>
      )}

      {done.length > 0 && (
        <details class="finished">
          <summary>
            <span>Finished</span>
            <span class="value">{done.length}</span>
            <Icon name="down" />
          </summary>
          <Schedule t={t} matches={done} />
        </details>
      )}

      {adding && <FinalScore t={t} matches={open} pick onDone={() => setAdding(false)} />}
    </Page>
  );
}

/** When the day is planned to end, as a warning once that is past the booking. */
export function Finish({ finishesAt, endsAt }: { finishesAt: number; endsAt: number }) {
  if (finishesAt <= endsAt) return <span>Planned finish {formatTime(finishesAt)}</span>;
  return (
    <strong class="overrun" role="status">
      Planned finish {formatTime(finishesAt)}, {formatDuration(finishesAt - endsAt)} past the booking
    </strong>
  );
}
