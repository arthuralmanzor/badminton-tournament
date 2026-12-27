import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { onlyWatches, same, scoredElsewhere } from '../core/live';
import { hasScore, mustChangeEnds, scoreOf, winnerOf } from '../core/scoring';
import { lockedBy, pairName, playMatch, type Match, type MatchAction } from '../core/tournament';
import type { Play, Side, Tournament } from '../core/types';
import { useCourtLayout } from './courtLayout';
import { askDefault } from './DefaultForm';
import { askDelay } from './DelayForm';
import { ask, MenuButton } from './dialog';
import { exportBackup } from './files';
import { FinalScore } from './FinalScore';
import { Icon } from './Icon';
import { keepScore } from './live';
import { closeMatch } from './route';
import { update, useAppState } from './store';
import { useWakeLock } from './wakeLock';

/** Takes the court's colour up into the phone's status bar while scoring. */
function useCourtStatusBar() {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!;
    const before = meta.content;
    meta.content = '#084a37';
    return () => void (meta.content = before);
  }, []);
}

/** A message over the net that has to be answered before play goes on. */
function Panel({ label, tone, children }: { label: string; tone: 'call' | 'result'; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  // The side that was tapped is disabled now, so the focus needs a new place.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div class={`panel ${tone}`} role="alertdialog" aria-label={label} tabIndex={-1} ref={ref}>
      {children}
    </div>
  );
}

export function Score({ t, match }: { t: Tournament; match: Match }) {
  useWakeLock();
  useCourtStatusBar();
  const { layout, turn } = useCourtLayout();
  const { live, unsaved } = useAppState();
  const [typing, setTyping] = useState(false);
  // The score as it stood when someone chose to go on here. A new point from the other phone ends that.
  const [taken, setTaken] = useState<Play | null>(null);
  const act = (action: MatchAction) => update((latest) => playMatch(latest, match.id, action));

  const play = t.plays[match.id];
  const score = scoreOf(play);
  const winner = winnerOf(play, match.rules);
  const locked = lockedBy(t, match.stage);
  const spectator = onlyWatches(live);
  const elsewhere = !!live && !spectator && !locked && scoredElsewhere(live, t, match.id) && !same(taken, play);
  const watching = spectator || elsewhere;
  const changing = mustChangeEnds(play, match.rules) && !locked && !watching;
  const names: Record<Side, string> = { a: pairName(t, match.a.pair!), b: pairName(t, match.b.pair!) };
  const sides: Side[] = play?.swapped ? ['b', 'a'] : ['a', 'b'];
  const leader: Side = score.a >= score.b ? 'a' : 'b';
  const highFirst = `${score[leader]}–${score[leader === 'a' ? 'b' : 'a']}`;
  const canUndo = !!play?.log && !locked && !watching;

  const clear = async () => {
    const yes = await ask({
      title: 'Clear this score?',
      body: `${names[leader]} ${winner ? 'won' : 'lead'} ${highFirst}. The match goes back to 0–0.`,
      confirm: 'Clear score',
      danger: true,
    });
    if (yes) act({ type: 'clear' });
  };

  const delay = async () => {
    if (await askDelay(match.id)) closeMatch();
  };

  const undo = spectator ? (
    <button type="button" class="undo" onClick={keepScore}>Only watching. Keep score?</button>
  ) : (
    <button type="button" class="undo" disabled={!canUndo} onClick={() => act({ type: 'undo' })}>
      <Icon name="undo" />
      Undo
    </button>
  );

  return (
    <main class={`score ${layout}`}>
      <header>
        <button type="button" class="icon-button" aria-label="Back to matches" onClick={closeMatch}>
          <Icon name="back" />
        </button>
        <h1>
          Court {match.court}
          <span>{match.title}, to {match.rules.target}</span>
        </h1>
        {layout === 'wide' && undo}
        {!spectator && (
          <button type="button" class="icon-button" aria-label="Swap sides" disabled={!!winner || !!locked || changing || watching} onClick={() => act({ type: 'swap' })}>
            <Icon name="swap" />
          </button>
        )}
        <button type="button" class="icon-button" aria-label="Turn the court" onClick={turn}>
          <Icon name="rotate" />
        </button>
        {!spectator && (
          <MenuButton
            label="Match options"
            actions={[
              { label: 'Enter final score', icon: 'edit', disabled: !!locked || watching, run: () => setTyping(true) },
              { label: 'Delay this match', icon: 'later', disabled: hasScore(play) || !!locked || watching, run: delay },
              { label: 'Default a team', icon: 'absent', disabled: !!locked || watching, run: () => askDefault(match.id) },
              { label: 'Clear score', icon: 'close', danger: true, disabled: !hasScore(play) || !!locked || watching, run: clear },
            ]}
          />
        )}
      </header>

      {unsaved && (
        <button type="button" class="unsaved" onClick={exportBackup}>
          Scores aren't being saved. Tap to export a backup.
        </button>
      )}

      {elsewhere && (
        <button type="button" class="watching" onClick={() => setTaken(play!)}>
          {winner ? 'Scored on another phone. Change it here?' : 'Another phone is scoring. Take over?'}
        </button>
      )}

      <div class={`court first-${sides[0]}`}>
        {sides.map((side) => (
          <button
            key={side}
            type="button"
            class="half"
            aria-label={`Point for ${names[side]}, now ${score[side]}`}
            data-side={side}
            disabled={winner !== null || locked !== null || changing || watching}
            onClick={() => act({ type: 'point', side })}
          >
            <span class="half-name">{names[side]}</span>
            <span class="half-score">{score[side]}</span>
          </button>
        ))}

        {changing && (
          <Panel label="Change ends" tone="call">
            <h2>Change ends</h2>
            <p>{names[leader]} lead {highFirst}.</p>
            <button type="button" class="button primary" onClick={() => act({ type: 'change ends' })}>Ends changed</button>
          </Panel>
        )}

        {winner && (
          <Panel label="Match finished" tone="result">
            <h2>{names[winner]} won {highFirst}</h2>
            {play!.byDefault && <p>{names[winner === 'a' ? 'b' : 'a']} defaulted.</p>}
            {locked && !spectator && <p>Locked, because the {locked} have started. Clear their scores to change this one.</p>}
            <button type="button" class="button primary" onClick={closeMatch}>Done</button>
          </Panel>
        )}
      </div>

      {layout === 'tall' && <footer>{undo}</footer>}
      {typing && <FinalScore t={t} matches={[match]} onDone={() => setTyping(false)} />}
    </main>
  );
}
