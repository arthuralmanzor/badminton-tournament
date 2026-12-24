import { useState } from 'preact/hooks';
import type { Choice as Side, Conflict } from '../core/merge';
import { scoreOf, winnerOf } from '../core/scoring';
import { matchName } from '../core/tournament';
import type { Play } from '../core/types';
import { Choice } from './Choice';
import { Modal } from './dialog';
import { current } from './store';

interface ConflictFormProps {
  conflicts: Conflict[];
  /** What to call the other score: "The file". */
  other: string;
  note: string;
  confirm: string;
  onDone: (choices: Record<string, Side>) => void;
  /** Left out when the choice can't be put off. */
  onCancel?: () => void;
}

export function ConflictForm({ conflicts, other, note, confirm, onDone, onCancel }: ConflictFormProps) {
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const t = current();
  const label = (conflict: Conflict, play: Play) => {
    const { a, b } = scoreOf(play);
    return `${a}–${b}${winnerOf(play, conflict.match.rules) ? '' : ', not finished'}`;
  };
  return (
    <Modal label="Which score is right?" onCancel={() => onCancel?.()}>
      <h2>Which score is right?</h2>
      <p>
        {conflicts.length === 1 ? 'This match has' : 'These matches have'} a different score on each phone. {note}
      </p>
      <div class="conflicts">
        {conflicts.map((conflict) => (
          <Choice
            key={conflict.match.id}
            legend={matchName(t, conflict.match)}
            value={choices[conflict.match.id] ?? null}
            options={[
              { value: 'mine', label: `This phone:\n${label(conflict, conflict.mine)}` },
              { value: 'theirs', label: `${other}:\n${label(conflict, conflict.theirs)}` },
            ]}
            onPick={(side) => setChoices({ ...choices, [conflict.match.id]: side })}
          />
        ))}
      </div>
      <div class="modal-actions">
        {onCancel && <button type="button" class="button" onClick={onCancel}>Cancel</button>}
        <button type="button" class="button primary" disabled={conflicts.some(({ match }) => !choices[match.id])} onClick={() => onDone(choices)}>
          {confirm}
        </button>
      </div>
    </Modal>
  );
}
