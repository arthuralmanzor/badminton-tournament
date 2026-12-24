import { useEffect, useRef, useState } from 'preact/hooks';
import { scoreOf, winnerOf } from '../core/scoring';
import { formatDuration, formatTime } from '../core/time';
import { allMatches, dayPlan, pairName, statusOf, unfinished, type Entrant, type Match } from '../core/tournament';
import type { Side, Tournament } from '../core/types';
import { shareScores } from './files';
import { FinalScore } from './FinalScore';
import { ImportButton } from './importFiles';
import { go, openMatch } from './route';

const entrantName = (t: Tournament, entrant: Entrant) => (entrant.pair ? pairName(t, entrant.pair) : entrant.place);

function MatchCard({ t, match }: { t: Tournament; match: Match }) {
  const status = statusOf(t, match);
  const play = t.plays[match.id];
  const score = scoreOf(play);
  const winner = winnerOf(play, match.rules);
  const line = (side: Side) => (
    <span class={`line${winner === side ? ' winner' : ''}${match[side].pair ? '' : ' unknown'}`}>
      <span class="name">{entrantName(t, match[side])}</span>
      {(status === 'live' || status === 'done') && <span class="points">{score[side]}</span>}
    </span>
  );
  return (
    <button type="button" class={`match ${status}`} disabled={status === 'waiting'} data-match={match.id} onClick={() => openMatch(match.id)}>
      <span class="match-head">
        <span>Court {match.court}</span>
        <span>{status === 'live' ? <strong class="live-tag">Playing</strong> : match.title}</span>
      </span>
      {line('a')}
      {line('b')}
    </button>
  );
}

interface Slot {
  startsAt: number;
  matches: Match[];
}

function slotsOf(matches: Match[]): Slot[] {
  const slots: Slot[] = [];
  for (const match of matches) {
    const slot = slots.find((s) => s.startsAt === match.startsAt);
    if (slot) slot.matches.push(match);
    else slots.push({ startsAt: match.startsAt, matches: [match] });
  }
  return slots;
}

function Actions({ t }: { t: Tournament }) {
  const [adding, setAdding] = useState(false);
  const open = unfinished(t);
  return (
    <div class="actions">
      <button type="button" class="button" onClick={shareScores}>Share scores</button>
      <ImportButton>Import scores</ImportButton>
      <button type="button" class="button" disabled={open.length === 0} onClick={() => setAdding(true)}>Add a finished match</button>
      {adding && <FinalScore t={t} matches={open} pick onDone={() => setAdding(false)} />}
    </div>
  );
}

export function Matches({ t }: { t: Tournament }) {
  const next = useRef<HTMLElement>(null);
  useEffect(() => next.current?.scrollIntoView({ block: 'start' }), []);

  const plan = dayPlan(t);
  if (!plan) {
    return (
      <div class="empty">
        <h2>No draw yet</h2>
        <p>Enter the pairs in Setup and make the draw. The matches and their times show up here.</p>
        <button type="button" class="button primary" onClick={() => go('setup')}>
          Go to Setup
        </button>
        <p>Is it already drawn on another phone? Import the file shared from there.</p>
        <ImportButton>Import the tournament</ImportButton>
      </div>
    );
  }

  const matches = allMatches(t);
  const sections = [
    { title: 'Group matches', note: null, stage: 'group' },
    { title: 'Semifinals', note: t.config.breakAfterGroups, stage: 'semi' },
    { title: 'Final and 3rd place', note: t.config.breakBeforeFinal, stage: 'final' },
  ].map((section) => ({ ...section, slots: slotsOf(matches.filter((match) => match.stage === section.stage)) }));
  // The first slot that still has a match to finish.
  const isOpen = (slot: Slot) => slot.matches.some((match) => statusOf(t, match) !== 'done');
  const firstOpen = sections.flatMap((section) => section.slots).find(isOpen);
  const startOfDay = sections[0]!.slots[0];

  return (
    <div class="matches">
      <Actions t={t} />
      {plan.overrun > 0 && <OverrunWarning finishesAt={plan.finishesAt} endsAt={t.config.endsAt} />}
      {sections.map((section) => (
        <section key={section.stage}>
          <h2 class="section-title">
            {section.title}
            {section.note !== null && section.note > 0 && <span>after a {section.note} min break</span>}
          </h2>
          {section.slots.map((slot) => (
            <section
              key={slot.startsAt}
              class={slot === firstOpen ? 'slot next' : 'slot'}
              ref={slot === firstOpen && slot !== startOfDay ? next : undefined}
            >
              <h3 class="slot-time">
                {formatTime(slot.startsAt)}
                {slot === firstOpen && <span>{slot.matches.some((match) => statusOf(t, match) !== 'ready') ? 'Now' : 'Up next'}</span>}
              </h3>
              <div class="slot-courts">
                {slot.matches.map((match) => (
                  <MatchCard key={match.id} t={t} match={match} />
                ))}
              </div>
            </section>
          ))}
        </section>
      ))}
    </div>
  );
}

export function OverrunWarning({ finishesAt, endsAt }: { finishesAt: number; endsAt: number }) {
  return (
    <p class="warning" role="status">
      <strong>Runs past the booking.</strong> The planned finish is {formatTime(finishesAt)} and the courts are booked until{' '}
      {formatTime(endsAt)}. That's {formatDuration(finishesAt - endsAt)} too long.
    </p>
  );
}
