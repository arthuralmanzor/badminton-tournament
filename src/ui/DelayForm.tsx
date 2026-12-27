import { useState } from 'preact/hooks';
import { delayMatch, waysToDelay } from '../core/delay';
import { formatTime } from '../core/time';
import { allMatches, dayPlan, matchName, pairName, statusOf } from '../core/tournament';
import { askDefault } from './DefaultForm';
import { Modal, openDialog } from './dialog';
import { update, useAppState } from './store';

const FIRST = 4;
const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

type Answer = 'delayed' | 'default' | null;

/** Reads the tournament as it is now, because another phone can start or finish a match meanwhile. */
function DelayForm({ id, onDone }: { id: string; onDone: (answer: Answer) => void }) {
  const { tournament: t } = useAppState();
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const match = allMatches(t).find((m) => m.id === id);
  const ways = waysToDelay(t, id);

  if (!match || ways.length === 0) {
    const started = !match || statusOf(t, match) !== 'ready';
    return (
      <Modal label="Delay this match" onCancel={() => onDone(null)}>
        <h2>{started ? 'This match has started' : 'No other match can go first'}</h2>
        <p>
          {started
            ? 'Another phone changed it, so there is nothing to delay.'
            : "The teams in the matches that are left are playing now or next, or aren't known yet. Give this team more time, or default it."}
        </p>
        <div class="modal-actions">
          <button type="button" class="button" onClick={() => onDone(null)}>Close</button>
          {!started && <button type="button" class="button primary" onClick={() => onDone('default')}>Default a team</button>}
        </div>
      </Modal>
    );
  }

  const chosen = ways.find((way) => way.instead.id === picked) ?? ways[0]!;
  const shown = all || ways.length <= FIRST + 1 ? ways : ways.filter((way, i) => i < FIRST || way === chosen);
  const [finish, before] = [dayPlan(chosen.tournament)!.finishesAt, dayPlan(t)!.finishesAt];

  return (
    <Modal label="Delay this match" onCancel={() => onDone(null)}>
      <h2>Delay this match</h2>
      <p>{matchName(t, match)}</p>
      <fieldset class="instead">
        <legend>Play this one first</legend>
        {shown.map(({ instead, tired }) => (
          <label key={instead.id}>
            <input type="radio" name="instead" checked={instead.id === chosen.instead.id} onChange={() => setPicked(instead.id)} />
            <span>
              <span>{pairName(t, instead.a.pair!)}</span>
              <span>{pairName(t, instead.b.pair!)}</span>
              {tired.length > 0 && <small>{listFormat.format(tired.map((pair) => pairName(t, pair)))} just played.</small>}
            </span>
            <span class="time">{formatTime(instead.startsAt)}</span>
          </label>
        ))}
      </fieldset>
      {shown.length < ways.length && (
        <button type="button" class="button plain" onClick={() => setAll(true)}>Show {ways.length - shown.length} more</button>
      )}
      <div class="swap-end">
        <div role="status">
          {chosen.moved.map((moved) => (
            <p key={moved.id}>
              {moved.id === id ? 'It moves' : `${matchName(t, moved)} also moves`} to <strong>{formatTime(moved.startsAt)}, court {moved.court}</strong>.
            </p>
          ))}
          {finish > before && <p class="swap-note">The day then ends at {formatTime(finish)} instead of {formatTime(before)}.</p>}
        </div>
        <div class="modal-actions">
          <button type="button" class="button" onClick={() => onDone(null)}>Cancel</button>
          <button
            type="button"
            class="button primary"
            onClick={() => {
              update((latest) => delayMatch(latest, id, chosen.instead.id));
              onDone('delayed');
            }}
          >
            Delay match
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** True when the match was delayed. */
export async function askDelay(id: string): Promise<boolean> {
  const answer = await openDialog<Answer>((done) => <DelayForm id={id} onDone={done} />);
  if (answer === 'default') void askDefault(id);
  return answer === 'delayed';
}
