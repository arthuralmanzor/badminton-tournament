import { useEffect, useState } from 'preact/hooks';
import { hasScore, scoreOf } from '../core/scoring';
import { allMatches, pairName, playMatch } from '../core/tournament';
import type { Side } from '../core/types';
import { Choice } from './Choice';
import { Modal, openDialog } from './dialog';
import { update, useAppState } from './store';

/** Reads the tournament as it is now, because a point can come in from another phone meanwhile. */
function DefaultForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { tournament: t } = useAppState();
  const [side, setSide] = useState<Side | null>(null);
  const match = allMatches(t).find((m) => m.id === id);
  const known = !!match?.a.pair && !!match.b.pair;
  useEffect(() => void (known || onDone()), [known]);
  if (!match || !known) return null;

  const names: Record<Side, string> = { a: pairName(t, match.a.pair!), b: pairName(t, match.b.pair!) };
  const highFirst = ({ a, b }: Record<Side, number>) => `${Math.max(a, b)}–${Math.min(a, b)}`;
  const change = side && playMatch(t, id, { type: 'default', side });
  const now = t.plays[id];

  return (
    <Modal label="Default a team" onCancel={onDone}>
      <h2>Default a team</h2>
      <p>For a team that can't play, or can't go on. The other team wins this match.</p>
      <div class="either">
        <Choice
          legend="Who can't play?"
          value={side}
          options={(['a', 'b'] as const).map((value) => ({ value, label: names[value] }))}
          onPick={setSide}
        />
      </div>
      <p class="outcome" role="status">
        {side && change
          ? `${names[side === 'a' ? 'b' : 'a']} win ${highFirst(scoreOf(change.plays[id]))}.${hasScore(now) ? ` The score is ${highFirst(scoreOf(now))} now.` : ''}`
          : ' '}
      </p>
      <div class="modal-actions">
        <button type="button" class="button" onClick={onDone}>Cancel</button>
        <button
          type="button"
          class="button primary"
          disabled={!side || change === t}
          onClick={() => {
            update((latest) => playMatch(latest, id, { type: 'default', side: side! }));
            onDone();
          }}
        >
          Default team
        </button>
      </div>
    </Modal>
  );
}

export const askDefault = (id: string) => openDialog<void>((done) => <DefaultForm id={id} onDone={done} />);
