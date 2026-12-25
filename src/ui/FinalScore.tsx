import { useState } from 'preact/hooks';
import { finalScoreError, hasScore, scoreOf } from '../core/scoring';
import { formatTime } from '../core/time';
import { matchName, pairName, playMatch, type Match } from '../core/tournament';
import type { Side, Tournament } from '../core/types';
import { ask, Modal } from './dialog';
import { Icon } from './Icon';
import { selectAll } from './selectAll';
import { update } from './store';

const SIDES = ['a', 'b'] as const;

interface FinalScoreProps {
  t: Tournament;
  matches: Match[];
  /** Shows which of the matches the score is for, and lets it be changed. */
  pick?: boolean;
  onDone: () => void;
}

export function FinalScore({ t, matches, pick, onDone }: FinalScoreProps) {
  const [id, setId] = useState(matches.length === 1 ? matches[0]!.id : '');
  const [values, setValues] = useState<Record<Side, string>>({ a: '', b: '' });
  const [error, setError] = useState<string | null>(null);
  const match = matches.find((m) => m.id === id);
  const names = match && { a: pairName(t, match.a.pair!), b: pairName(t, match.b.pair!) };
  const play = match && t.plays[match.id];
  const { a, b } = scoreOf(play);
  const existing = hasScore(play) ? `${Math.max(a, b)}–${Math.min(a, b)}` : null;

  const save = (x: number, y: number) => {
    if (!match) return setError('Choose the match first.');
    const problem = finalScoreError(x, y, match.rules);
    if (problem) return setError(problem);
    update((latest) => playMatch(latest, match.id, { type: 'type final', a: x, b: y }));
    onDone();
  };

  const noShow = async (absent: Side) => {
    if (!match || !names) return;
    const { target } = match.rules;
    const present = absent === 'a' ? 'b' : 'a';
    const yes =
      !existing ||
      (await ask({
        title: 'Replace the score?',
        body: `This clears the ${existing} this match has and gives it to ${names[present]}, ${target}–0.`,
        confirm: 'Replace score',
        danger: true,
      }));
    if (yes) save(absent === 'a' ? 0 : target, absent === 'b' ? 0 : target);
  };

  const number = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
  const title = pick ? 'Add a finished match' : 'Final score';

  return (
    <Modal label={title} upright onCancel={onDone}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(number(values.a), number(values.b));
        }}
      >
        <h2>{title}</h2>
        {pick && (
          <label class="match-picker">
            <span>Match</span>
            <select
              value={id}
              onChange={(event) => {
                setId(event.currentTarget.value);
                setValues({ a: '', b: '' });
                setError(null);
              }}
            >
              <option value="" disabled>Choose a match</option>
              {matches.map((m) => (
                <option key={m.id} value={m.id}>{`${formatTime(m.startsAt)}, ${matchName(t, m)}`}</option>
              ))}
            </select>
          </label>
        )}
        {match && names && (
          <>
            <p>
              The winner has {match.rules.target}.{existing && ` Saving replaces the ${existing} this match has now.`}
            </p>
            {SIDES.map((side) => (
              <label key={side} class="score-field">
                <span>{names[side]}</span>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={2}
                  value={values[side]}
                  {...selectAll}
                  onInput={(event) => {
                    setValues({ ...values, [side]: event.currentTarget.value });
                    setError(null);
                  }}
                />
              </label>
            ))}
          </>
        )}
        {error && <p class="field-error" role="alert">{error}</p>}
        <div class="modal-actions">
          <button type="button" class="button" onClick={onDone}>Cancel</button>
          <button type="submit" class="button primary" disabled={!match}>{existing ? 'Replace score' : 'Save score'}</button>
        </div>
        {names && (
          <details class="no-show">
            <summary>
              Someone didn't show up
              <Icon name="down" />
            </summary>
            {SIDES.map((side) => (
              <button key={side} type="button" class="button" onClick={() => noShow(side)}>
                {names[side]} didn't show up
              </button>
            ))}
          </details>
        )}
      </form>
    </Modal>
  );
}
