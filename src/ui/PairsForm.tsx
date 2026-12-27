import { useState } from 'preact/hooks';
import { groupName, pairsWithScores } from '../core/tournament';
import type { Tournament } from '../core/types';
import { Modal } from './dialog';

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

interface PairsFormProps {
  t: Tournament;
  /** Gets the ids of the players, two for each pair, or null when nothing should change. */
  onDone: (order: string[] | null) => void;
}

/** Two taps swap two players. Nothing changes until it's saved. */
export function PairsForm({ t, onDone }: PairsFormProps) {
  const { players, pairs } = t.config;
  const [order, setOrder] = useState(players.map((player) => player.id));
  const [picked, setPicked] = useState<number | null>(null);
  const nameAt = (place: number) => players.find((player) => player.id === order[place])!.name;
  const pairAt = (place: number) => Math.floor(place / 2);
  const moved = (place: number) => pairAt(players.findIndex((player) => player.id === order[place])) !== pairAt(place);

  const tap = (place: number) => {
    if (picked === place) return setPicked(null);
    // Partners have nothing to swap, so this picks the other one instead.
    if (picked === null || pairAt(picked) === pairAt(place)) return setPicked(place);
    setOrder(order.map((id, i) => (i === picked ? order[place]! : i === place ? order[picked]! : id)));
    setPicked(null);
  };

  const scored = pairsWithScores(t);
  const changed = pairs.map((_, i) => i).filter((i) => moved(2 * i) || moved(2 * i + 1));
  const withScores = changed.filter((i) => scored.has(pairs[i]!.id)).map((i) => `Pair ${i + 1}`);

  return (
    <Modal label="Change pairs" onCancel={() => onDone(null)}>
      <h2>Change pairs</h2>
      <p role="status">{picked === null ? 'Tap two players to swap them.' : `Now tap who swaps with ${nameAt(picked)}.`}</p>
      {t.draw!.groups.map((group, index) => (
        <section key={index} class="swap-group">
          <h3>{groupName(t, index)}</h3>
          <ol>
            {pairs.map((pair, i) => group.includes(pair.id) && (
              <li key={pair.id}>
                <span class="seed">{i + 1}</span>
                {[2 * i, 2 * i + 1].map((place) => (
                  <button key={place} type="button" class={moved(place) ? 'moved' : undefined} aria-pressed={picked === place} onClick={() => tap(place)}>
                    {nameAt(place)}
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <div class="swap-end">
        {withScores.length > 0 && (
          <p class="swap-note" role="status">
            {listFormat.format(withScores)} already {withScores.length === 1 ? 'has' : 'have'} scores. Those stay, and count for the new partners.
          </p>
        )}
        <div class="modal-actions">
          <button type="button" class="button" onClick={() => onDone(null)}>Cancel</button>
          <button type="button" class="button primary" disabled={changed.length === 0} onClick={() => onDone(order)}>Save pairs</button>
        </div>
      </div>
    </Modal>
  );
}
