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
import { Icon } from './Icon';
import { pickFiles, scores } from './importFiles';
import { Finish } from './Matches';
import { useOfflineStatus } from './offline';
import { Page } from './Page';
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

/** One line that shows a setting's value, and opens to change it. Opening one closes the others. */
function Row({ title, value, children }: { title: string; value?: string; children: ComponentChildren }) {
  return (
    <details class="row" name="setup">
      <summary>
        <span>{title}</span>
        <span class="value">{value}</span>
        <Icon name="down" />
      </summary>
      <div class="row-body">{children}</div>
    </details>
  );
}

function PairList({ t }: { t: Tournament }) {
  const { pairs, drawMode } = t.config;
  const fixed = t.draw !== null;
  return (
    <ol class="pairs">
      {pairs.map((pair, i) => (
        <li key={pair.id}>
          <span class="seed">{i + 1}</span>
          <Field label={`Pair ${i + 1} name`} hideLabel type="text" value={pair.name} onSave={(value) => apply((now) => renamePair(now, pair.id, value))} />
          {!fixed && drawMode === 'seeded' && (
            <button type="button" class="icon-button" aria-label={`Move ${pair.name} up`} disabled={i === 0} onClick={() => apply((now) => movePairUp(now, pair.id))}>
              <Icon name="up" />
            </button>
          )}
          {!fixed && (
            <button type="button" class="icon-button" aria-label={`Remove ${pair.name}`} disabled={!canRemovePair(t)} onClick={() => apply((now) => removePair(now, pair.id))}>
              <Icon name="close" />
            </button>
          )}
        </li>
      ))}
    </ol>
  );
}

async function draw(count: number) {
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
}

async function remove(count: number) {
  const yes =
    count === 0 ||
    (await ask({
      title: 'Remove the draw?',
      body: `This clears ${scores(count)}. The pairs and settings stay.`,
      confirm: 'Clear scores and remove draw',
      danger: true,
    }));
  if (yes) update(removeDraw);
}

async function clear(count: number) {
  const yes = await ask({
    title: 'Clear all scores?',
    body: `This clears ${scores(count)}. The groups and the schedule stay.`,
    confirm: 'Clear all scores',
    danger: true,
  });
  if (yes) update(clearScores);
}

function DrawRow({ t }: { t: Tournament }) {
  const { groupCount, drawMode } = t.config;
  const count = scoredCount(t);
  return (
    <Row title="Draw" value={`${drawMode === 'random' ? 'Random' : 'Seeded'}, ${groupCount === 1 ? '1 group' : `${groupCount} groups`}`}>
      {t.draw ? (
        <>
          <p class="note">To change the pairs or the groups, remove the draw first.</p>
          <button type="button" class="button" onClick={() => remove(count)}>Remove draw</button>
          <button type="button" class="button" onClick={() => draw(count)}>Draw again</button>
          {count > 0 && <button type="button" class="button danger" onClick={() => clear(count)}>Clear all scores</button>}
        </>
      ) : (
        <>
          <Choice
            legend="Order"
            value={drawMode}
            options={[{ value: 'random', label: 'Random' }, { value: 'seeded', label: 'Seeded by list order' }]}
            onPick={(mode) => apply((now) => changeFormat(now, { drawMode: mode }))}
          />
          <Choice
            legend="Groups"
            value={groupCount}
            options={[{ value: 1, label: 'One, top 4 advance' }, { value: 2, label: 'Two, top 2 advance' }]}
            onPick={(groups) => apply((now) => changeFormat(now, { groupCount: groups }))}
          />
        </>
      )}
    </Row>
  );
}

function TimesRow({ t }: { t: Tournament }) {
  const { config } = t;
  const saveTime = (key: 'startsAt' | 'endsAt') => (value: string) => {
    const minutes = fromTimeInput(value);
    return minutes === null ? 'Enter a time.' : apply((now) => changeTimes(now, { [key]: minutes }));
  };
  const saveBreak = (key: 'breakAfterGroups' | 'breakBeforeFinal') => (value: string) =>
    apply((now) => changeTimes(now, { [key]: whole(value) }));
  const saveCourts = async (value: string) => {
    if (scoredCount(t) > 0 && whole(value) !== config.courts) {
      const yes = await ask({
        title: 'Plan the group matches again?',
        body: 'A different number of courts gives every group match a new time and court. The scores stay.',
        confirm: 'Change courts',
      });
      if (!yes) return `Kept at ${config.courts}.`;
    }
    return apply((now) => changeCourts(now, whole(value)));
  };
  const courts = config.courts === 1 ? '1 court' : `${config.courts} courts`;
  return (
    <Row title="Courts and time" value={`${courts}, ${formatTime(config.startsAt)}`}>
      <Field label="Courts" value={String(config.courts)} onSave={saveCourts} />
      <Field label="Start" type="time" value={toTimeInput(config.startsAt)} onSave={saveTime('startsAt')} />
      <Field label="Booked until" type="time" value={toTimeInput(config.endsAt)} onSave={saveTime('endsAt')} />
      <Field label="Break after the groups" unit="min" value={String(config.breakAfterGroups)} onSave={saveBreak('breakAfterGroups')} />
      <Field label="Break before the final" unit="min" value={String(config.breakBeforeFinal)} onSave={saveBreak('breakBeforeFinal')} />
    </Row>
  );
}

function RulesRow({ t, which, title }: { t: Tournament; which: 'group' | 'knockout'; title: string }) {
  const rules = t.config[which];
  const locked = pointsLocked(t, which);
  const save = (key: keyof typeof rules) => (value: string) => apply((now) => changeRules(now, which, { [key]: whole(value) }));
  return (
    <Row title={title} value={`To ${rules.target}, ${rules.minutes} min`}>
      {locked && <p class="note">The points are fixed while these matches have scores.</p>}
      <Field label="Points to win" value={String(rules.target)} disabled={locked} onSave={save('target')} />
      <Field label="Change ends at" value={String(rules.changeEndsAt)} disabled={locked} onSave={save('changeEndsAt')} />
      <Field label="Time per match" unit="min" value={String(rules.minutes)} onSave={save('minutes')} />
    </Row>
  );
}

const OFFLINE_TEXT = {
  ready: 'Ready to use without a connection.',
  saving: 'Getting ready to work without a connection…',
  unavailable: "This browser can't keep the app for use without a connection.",
};

export function Setup({ t }: { t: Tournament }) {
  const { config } = t;
  const drawn = t.draw !== null;
  const plan = timetable(config, fewestSlots(groupSizes(config), config.courts));
  const offline = useOfflineStatus();

  return (
    <Page title="Setup">
      {!drawn && (
        <section>
          <h2 class="section-title">
            Pairs
            <span>{config.drawMode === 'seeded' ? 'Strongest first' : config.pairs.length}</span>
          </h2>
          <PairList t={t} />
          <button type="button" class="button plain" disabled={!canAddPair(t)} onClick={() => apply(addPair)}>
            <Icon name="plus" />
            {canAddPair(t) ? 'Add a pair' : `${LIMITS.pairs[1]} pairs is the most`}
          </button>
        </section>
      )}

      <section class="rows">
        {drawn && (
          <Row title="Pairs" value={String(config.pairs.length)}>
            <PairList t={t} />
          </Row>
        )}
        <DrawRow t={t} />
        <TimesRow t={t} />
        <RulesRow t={t} which="group" title="Group matches" />
        <RulesRow t={t} which="knockout" title="Knockouts" />
        {drawn && (
          <Row title="Other phones and backup">
            <p class="note">Share this with everyone who keeps score. Later, import their files here. Importing adds scores and never deletes one.</p>
            <button type="button" class="button" onClick={shareScores}>Share scores</button>
            <button type="button" class="button" onClick={pickFiles}>Import a file</button>
            <button type="button" class="button" onClick={exportBackup}>Export backup</button>
          </Row>
        )}
      </section>

      <p class="finish"><Finish finishesAt={plan.finishesAt} endsAt={config.endsAt} /></p>

      {!drawn && (
        <div class="start-draw">
          <button type="button" class="button primary wide" onClick={() => draw(0)}>Make the draw</button>
          <p class="note">Already drawn on another phone?</p>
          <button type="button" class="button plain" onClick={pickFiles}>Import the tournament</button>
        </div>
      )}

      <p class="footnote">{OFFLINE_TEXT[offline]}</p>
    </Page>
  );
}
