import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import { LIMITS } from '../core/config';
import { groupSizes } from '../core/draw';
import { fewestSlots, timetable } from '../core/schedule';
import { formatTime, fromTimeInput, toTimeInput } from '../core/time';
import {
  addPair,
  canAddPair,
  canRemovePair,
  changeCourts,
  changeFormat,
  changeRules,
  changeTimes,
  clearScores,
  drawPairs,
  movePairUp,
  pointsLocked,
  removeDraw,
  removePair,
  renamePair,
  scoredCount,
} from '../core/tournament';
import type { Result, Tournament } from '../core/types';
import { Choice } from './Choice';
import { ask } from './dialog';
import { exportBackup, shareScores } from './files';
import { ImportButton, scores } from './importFiles';
import { OverrunWarning } from './Matches';
import { useOfflineStatus } from './offline';
import { go } from './route';
import { update } from './store';

type Change = (t: Tournament) => Result<Tournament>;

/** Applies a change if it's valid, and returns what's wrong with it if not. */
function apply(change: Change): string | null {
  let error: string | null = null;
  update((t) => {
    const result = change(t);
    if (result.ok) return result.value;
    error = result.error;
    return t;
  });
  return error;
}

interface FieldProps {
  label: string;
  value: string;
  type?: 'number' | 'time' | 'text';
  unit?: string;
  hideLabel?: boolean;
  disabled?: boolean;
  /** Returns an error to show, or null once the value is saved. */
  onSave: (value: string) => string | null | Promise<string | null>;
}

/** Saves when the field is left. A value that can't be used goes back to the last good one. */
function Field({ label, value, type = 'number', unit, hideLabel, disabled, onSave }: FieldProps) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <div class={`field ${type}`}>
      <label for={id} class={hideLabel ? 'hidden' : undefined}>{label}</label>
      <span class="control">
        <input
          id={id}
          type={(type === 'time' ? 'time' : 'text') as 'text'}
          inputMode={type === 'number' ? 'numeric' : undefined}
          maxLength={type === 'text' ? LIMITS.nameLength : undefined}
          autoComplete="off"
          value={value}
          disabled={disabled}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => type === 'text' && event.currentTarget.select()}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          onChange={async (event) => {
            const input = event.currentTarget;
            const problem = await onSave(input.value);
            setError(problem);
            if (problem !== null) input.value = value;
          }}
        />
        {unit && <span class="unit">{unit}</span>}
      </span>
      {error && <p class="field-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

const whole = (value: string) => (/^\s*\d+\s*$/.test(value) ? Number(value) : Number.NaN);

function Section({ title, note, children }: { title: string; note?: string | null; children: ComponentChildren }) {
  return (
    <section class="setup-section">
      <h2 class="section-title">{title}</h2>
      {note && <p class="note">{note}</p>}
      {children}
    </section>
  );
}

function Pairs({ t }: { t: Tournament }) {
  const { pairs, drawMode } = t.config;
  const fixed = t.draw !== null;
  const seeded = drawMode === 'seeded';
  return (
    <Section
      title={`Pairs (${pairs.length})`}
      note={fixed ? 'Names can still change. To add, remove or reorder pairs, remove the draw first.' : seeded ? 'Strongest pair first. The order here is the seeding.' : null}
    >
      <ol class="pairs">
        {pairs.map((pair, i) => (
          <li key={pair.id}>
            <span class="seed">{i + 1}</span>
            <Field label={`Pair ${i + 1} name`} hideLabel type="text" value={pair.name} onSave={(value) => apply((now) => renamePair(now, pair.id, value))} />
            {!fixed && seeded && (
              <button type="button" class="icon-button" aria-label={`Move ${pair.name} up`} disabled={i === 0} onClick={() => apply((now) => movePairUp(now, pair.id))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              </button>
            )}
            {!fixed && (
              <button type="button" class="icon-button" aria-label={`Remove ${pair.name}`} disabled={!canRemovePair(t)} onClick={() => apply((now) => removePair(now, pair.id))}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            )}
          </li>
        ))}
      </ol>
      {!fixed && (
        <button type="button" class="button" disabled={!canAddPair(t)} onClick={() => apply(addPair)}>
          {canAddPair(t) ? 'Add a pair' : `${LIMITS.pairs[1]} pairs is the most`}
        </button>
      )}
    </Section>
  );
}

function DrawSection({ t }: { t: Tournament }) {
  const { groupCount, drawMode } = t.config;
  const fixed = t.draw !== null;
  const count = scoredCount(t);

  const draw = async () => {
    if (count > 0) {
      const yes = await ask({
        title: 'Draw again?',
        body: `This makes new groups and clears ${scores(count)}. Export a backup first if you may need them.`,
        confirm: 'Clear scores and draw again',
        danger: true,
      });
      if (!yes) return;
    }
    update((now) => drawPairs(now, () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32));
    // Asks the browser to keep the scores when the phone runs low on space.
    void navigator.storage?.persist?.();
    go('matches');
  };

  const remove = async () => {
    const yes =
      count === 0 ||
      (await ask({
        title: 'Remove the draw?',
        body: `This clears ${scores(count)}. The pairs and settings stay.`,
        confirm: 'Clear scores and remove draw',
        danger: true,
      }));
    if (yes) update(removeDraw);
  };

  return (
    <Section title="Draw" note={fixed ? 'The groups are drawn. Remove the draw to change these.' : null}>
      <Choice
        legend="Order"
        disabled={fixed}
        value={drawMode}
        options={[{ value: 'random', label: 'Random' }, { value: 'seeded', label: 'Seeded by list order' }]}
        onPick={(mode) => apply((now) => changeFormat(now, { drawMode: mode }))}
      />
      <Choice
        legend="Groups"
        disabled={fixed}
        value={groupCount}
        options={[{ value: 1, label: 'One, top 4 advance' }, { value: 2, label: 'Two, top 2 advance' }]}
        onPick={(groups) => apply((now) => changeFormat(now, { groupCount: groups }))}
      />
      {fixed ? (
        <div class="button-row">
          <button type="button" class="button" onClick={remove}>Remove draw</button>
          <button type="button" class="button" onClick={draw}>Draw again</button>
        </div>
      ) : (
        <button type="button" class="button primary" onClick={draw}>Make the draw</button>
      )}
    </Section>
  );
}

function RulesSection({ t, which, title }: { t: Tournament; which: 'group' | 'knockout'; title: string }) {
  const rules = t.config[which];
  const locked = pointsLocked(t, which);
  const save = (key: keyof typeof rules) => (value: string) => apply((now) => changeRules(now, which, { [key]: whole(value) }));
  return (
    <Section title={title} note={locked ? 'The points are fixed while these matches have scores.' : null}>
      <Field label="Points to win" value={String(rules.target)} disabled={locked} onSave={save('target')} />
      <Field label="Change ends at" value={String(rules.changeEndsAt)} disabled={locked} onSave={save('changeEndsAt')} />
      <Field label="Time per match" unit="min" value={String(rules.minutes)} onSave={save('minutes')} />
    </Section>
  );
}

function Files({ t }: { t: Tournament }) {
  return (
    <Section
      title="Other phones and backup"
      note={
        t.draw
          ? "To score on more phones, share this tournament and import it on each of them. Later, import every phone's file here. Importing adds scores and never deletes one."
          : 'To score on more than one phone, make the draw on one of them first and share it from there.'
      }
    >
      <div class="button-row">
        {t.draw && <button type="button" class="button" onClick={shareScores}>Share scores</button>}
        <ImportButton>Import a file</ImportButton>
        <button type="button" class="button" onClick={exportBackup}>Export backup</button>
      </div>
    </Section>
  );
}

const OFFLINE_TEXT = {
  ready: 'Ready to use without a connection.',
  saving: 'Getting ready to work without a connection…',
  unavailable: "This browser can't keep the app for use without a connection.",
};

export function Setup({ t }: { t: Tournament }) {
  const { config } = t;
  const plan = timetable(config, fewestSlots(groupSizes(config), config.courts));
  const count = scoredCount(t);
  const offline = useOfflineStatus();

  const saveTime = (key: 'startsAt' | 'endsAt') => (value: string) => {
    const minutes = fromTimeInput(value);
    return minutes === null ? 'Enter a time.' : apply((now) => changeTimes(now, { [key]: minutes }));
  };
  const saveBreak = (key: 'breakAfterGroups' | 'breakBeforeFinal') => (value: string) =>
    apply((now) => changeTimes(now, { [key]: whole(value) }));

  const saveCourts = async (value: string) => {
    if (count > 0 && whole(value) !== config.courts) {
      const yes = await ask({
        title: 'Plan the group matches again?',
        body: 'A different number of courts gives every group match a new time and court. The scores stay.',
        confirm: 'Change courts',
      });
      if (!yes) return `Kept at ${config.courts}.`;
    }
    return apply((now) => changeCourts(now, whole(value)));
  };

  const clear = async () => {
    const yes = await ask({
      title: 'Clear all scores?',
      body: `This clears ${scores(count)}. The groups and the schedule stay.`,
      confirm: 'Clear all scores',
      danger: true,
    });
    if (yes) update(clearScores);
  };

  return (
    <div class="setup">
      {plan.overrun > 0 ? (
        <OverrunWarning finishesAt={plan.finishesAt} endsAt={config.endsAt} />
      ) : (
        // With a draw, the header shows it.
        !t.draw && (
          <p>
            Planned finish <strong>{formatTime(plan.finishesAt)}</strong>
          </p>
        )
      )}
      {!t.draw && (
        <div class="join">
          <p>Already drawn on another phone? Don't draw again here.</p>
          <ImportButton>Import the tournament</ImportButton>
        </div>
      )}
      <Pairs t={t} />
      <DrawSection t={t} />
      <Section title="Courts and time">
        <Field label="Courts" value={String(config.courts)} onSave={saveCourts} />
        <Field label="Start" type="time" value={toTimeInput(config.startsAt)} onSave={saveTime('startsAt')} />
        <Field label="Booked until" type="time" value={toTimeInput(config.endsAt)} onSave={saveTime('endsAt')} />
        <Field label="Break after the groups" unit="min" value={String(config.breakAfterGroups)} onSave={saveBreak('breakAfterGroups')} />
        <Field label="Break before the final" unit="min" value={String(config.breakBeforeFinal)} onSave={saveBreak('breakBeforeFinal')} />
      </Section>
      <RulesSection t={t} which="group" title="Group matches" />
      <RulesSection t={t} which="knockout" title="Semifinals, final, 3rd place" />
      <Files t={t} />
      {count > 0 && (
        <Section title="Scores">
          <button type="button" class="button danger" onClick={clear}>Clear all scores</button>
        </Section>
      )}
      <p class="footnote">{OFFLINE_TEXT[offline]}</p>
    </div>
  );
}
