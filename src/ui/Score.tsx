import { useEffect, useRef, useState } from 'preact/hooks';
import { hasScore, mustChangeEnds, scoreOf, winnerOf } from '../core/scoring';
import { lockedBy, pairName, playMatch, type Match, type MatchAction } from '../core/tournament';
import type { Side, Tournament } from '../core/types';
import { ask } from './dialog';
import { exportBackup } from './files';
import { FinalScore } from './FinalScore';
import { closeMatch } from './route';
import { update } from './store';
import { useWakeLock } from './wakeLock';

/** Court lines in decimetres, 134 long and 61 wide, with the net across the middle. */
function CourtLines({ upright }: { upright: boolean }) {
  const line = (x1: number, y1: number, x2: number, y2: number, net = false) =>
    upright ? (
      <line x1={y1} y1={x1} x2={y2} y2={x2} class={net ? 'net' : undefined} />
    ) : (
      <line x1={x1} y1={y1} x2={x2} y2={y2} class={net ? 'net' : undefined} />
    );
  return (
    <svg class={upright ? 'lines upright' : 'lines flat'} viewBox={upright ? '-4 -5 69 144' : '-5 -4 144 69'} preserveAspectRatio="none" aria-hidden="true">
      {line(0, 0, 134, 0)}
      {line(0, 61, 134, 61)}
      {line(0, 4.6, 134, 4.6)}
      {line(0, 56.4, 134, 56.4)}
      {line(0, 0, 0, 61)}
      {line(134, 0, 134, 61)}
      {line(7.6, 0, 7.6, 61)}
      {line(126.4, 0, 126.4, 61)}
      {line(47.2, 0, 47.2, 61)}
      {line(86.8, 0, 86.8, 61)}
      {line(0, 30.5, 47.2, 30.5)}
      {line(86.8, 30.5, 134, 30.5)}
      {line(67, -4, 67, 65, true)}
    </svg>
  );
}

function ChangeEnds({ text, onConfirm, onUndo }: { text: string; onConfirm: () => void; onUndo: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // The button that was tapped is disabled now, so the focus needs a new place.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div class="change-ends" role="alertdialog" aria-label="Change ends" aria-describedby="change-ends-score" tabIndex={-1} ref={ref}>
      <h2>Change ends</h2>
      <p id="change-ends-score">{text}</p>
      <button type="button" class="button primary" onClick={onConfirm}>Ends changed</button>
      <button type="button" class="button" onClick={onUndo}>Undo that point</button>
    </div>
  );
}

export function Score({ t, match, unsaved }: { t: Tournament; match: Match; unsaved: boolean }) {
  useWakeLock();
  const [typing, setTyping] = useState(false);
  const act = (action: MatchAction) => update((latest) => playMatch(latest, match.id, action));

  const play = t.plays[match.id];
  const score = scoreOf(play);
  const winner = winnerOf(play, match.rules);
  const locked = lockedBy(t, match.stage);
  const changing = mustChangeEnds(play, match.rules);
  const names: Record<Side, string> = { a: pairName(t, match.a.pair!), b: pairName(t, match.b.pair!) };
  const sides: Side[] = play?.swapped ? ['b', 'a'] : ['a', 'b'];
  const leader: Side = score.a >= score.b ? 'a' : 'b';
  const highFirst = (side: Side) => `${score[side]}–${score[side === 'a' ? 'b' : 'a']}`;

  const clear = async () => {
    const yes = await ask({
      title: 'Clear this score?',
      body: `${names[leader]} ${winner ? 'won' : 'lead'} ${highFirst(leader)}. The match goes back to 0–0.`,
      confirm: 'Clear score',
      danger: true,
    });
    if (yes) act({ type: 'clear' });
  };

  return (
    <main class="score">
      <header>
        <button type="button" class="back" onClick={closeMatch}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
          Matches
        </button>
        <h1>
          {match.title} <span>Court {match.court}, first to {match.rules.target}</span>
        </h1>
      </header>
      {unsaved && (
        <button type="button" class="unsaved" onClick={exportBackup}>
          Scores aren't being saved. Tap to export a backup.
        </button>
      )}
      {(winner || locked) && (
        <p class="outcome" role="status">
          {winner && <strong>{names[winner]} won {highFirst(winner)}</strong>}
          {locked && <span>Locked, because the {locked} have started. Clear their scores to change this one.</span>}
        </p>
      )}
      <div class={`court first-${sides[0]}`}>
        <CourtLines upright />
        <CourtLines upright={false} />
        {sides.map((side) => (
          <button
            key={side}
            type="button"
            class={`half${winner && winner !== side ? ' lost' : ''}`}
            aria-label={`Point for ${names[side]}, now ${score[side]}`}
            data-side={side}
            disabled={winner !== null || locked !== null || changing}
            onClick={() => act({ type: 'point', side })}
          >
            <span class="half-name"><span>{names[side]}</span></span>
            <span class="half-score">{score[side]}</span>
          </button>
        ))}
        {changing && !locked && (
          <ChangeEnds text={`${names[leader]} lead ${highFirst(leader)}.`} onConfirm={() => act({ type: 'change ends' })} onUndo={() => act({ type: 'undo' })} />
        )}
      </div>
      <footer>
        <button type="button" disabled={!play?.log || !!locked} onClick={() => act({ type: 'undo' })}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H8" /></svg>
          Undo
        </button>
        <button type="button" disabled={!!winner || !!locked || changing} onClick={() => act({ type: 'swap' })}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v15l-3-3M17 20V5l3 3" /></svg>
          Swap sides
        </button>
        <button type="button" disabled={!hasScore(play) || !!locked} onClick={clear}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          Clear
        </button>
        <button type="button" disabled={!!locked} onClick={() => setTyping(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
          Final score
        </button>
      </footer>
      {typing && <FinalScore t={t} matches={[match]} onDone={() => setTyping(false)} />}
    </main>
  );
}
