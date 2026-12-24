import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import { LIMITS } from '../core/config';
import { groupSizes } from '../core/draw';
import { showCode } from '../core/codes';
import { onlyWatches } from '../core/live';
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
import { askToJoin, goLive, leaveLive, liveAvailable, shareLink, useConnection } from './live';
import { Finish } from './Matches';
import { useOfflineStatus } from './offline';
import { Page } from './Page';
import { go } from './route';
import { currentLive, update, useAppState } from './store';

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
  // What's being typed, so a score coming in from another phone doesn't wipe it.
  const [draft, setDraft] = useState<string | null>(null);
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
          value={draft ?? value}
          disabled={disabled}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          onFocus={(event) => type === 'text' && event.currentTarget.select()}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onChange={async (event) => {
            setError(await onSave(event.currentTarget.value));
            setDraft(null);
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

const everywhere = () => (currentLive() ? ' on every phone' : '');

async function draw(count: number) {
  if (count > 0) {
    const yes = await ask({
      title: 'Draw again?',
      body: `This makes new groups and clears ${scores(count)}${everywhere()}. Export a backup first if you may need them.`,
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
    (count === 0 && !currentLive()) ||
    (await ask({
      title: 'Remove the draw?',
      body: `This ${count > 0 ? `clears ${scores(count)}` : 'takes the matches away'}${everywhere()}. The pairs and settings stay.`,
      confirm: count > 0 ? 'Clear scores and remove draw' : 'Remove draw',
      danger: true,
    }));
  if (yes) update(removeDraw);
}

async function clear(count: number) {
  const yes = await ask({
    title: 'Clear all scores?',
    body: `This clears ${scores(count)}${everywhere()}. The groups and the schedule stay.`,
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

const LIVE_TEXT = {
  connecting: 'Connecting…',
  live: 'Every phone that joined sees the scores as they happen.',
  offline: 'No connection right now. Scoring works as usual, and the scores go out once there is one.',
  gone: 'These live scores have ended. All scores are still on this phone.',
  outdated: 'Another phone uses a newer version of the app. Close the app and open it again to update it.',
};

function Invite({ title, code }: { title: string; code: string }) {
  return (
    <div class="invite">
      <p>
        {title}
        <span class="code">{showCode(code)}</span>
      </p>
      <button type="button" class="icon-button" aria-label={`Share the link: ${title.toLowerCase()}`} onClick={() => shareLink(code, `Badminton: ${title.toLowerCase()}`)}>
        <Icon name="share" />
      </button>
    </div>
  );
}

const WATCH_TEXT = {
  ...LIVE_TEXT,
  live: 'The scores show up here as they happen. This phone can\'t change them.',
  offline: 'No connection right now. The scores catch up once there is one.',
};

/** All of Setup on a phone that only watches. */
function Watching({ code }: { code: string }) {
  const connection = useConnection();
  return (
    <section class="empty">
      <h2>Watching only</h2>
      <p>{WATCH_TEXT[connection]}</p>
      <button type="button" class="button primary" onClick={() => shareLink(code, 'Badminton: only watch')}>Share the link</button>
      <button type="button" class="button plain" onClick={askToJoin}>Join to keep score</button>
      <button type="button" class="button plain" onClick={leaveLive}>Stop watching</button>
    </section>
  );
}

function LiveRow() {
  const { live } = useAppState();
  const connection = useConnection();
  if (!live) {
    return (
      <Row title="Live scores" value="Off">
        <p class="note">Several phones can keep score and see each other's scores as they happen. Scoring goes on without a connection.</p>
        <button type="button" class="button primary" onClick={goLive}>Go live</button>
        <button type="button" class="button" onClick={askToJoin}>Join another phone</button>
      </Row>
    );
  }
  const working = connection === 'live' || connection === 'offline';
  return (
    <Row title="Live scores" value={working ? 'On' : ''}>
      <p class="note">{LIVE_TEXT[connection]}</p>
      {working && live.rev > 0 && (
        <>
          <Invite title="Keep score" code={live.code} />
          {live.watch && <Invite title="Only watch" code={live.watch} />}
          <p class="note">Send the first link only to the people who keep score.{live.watch && ' The second one is for everyone else.'}</p>
        </>
      )}
      <button type="button" class="button" onClick={leaveLive}>Leave live scores</button>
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
  const { live } = useAppState();
  if (onlyWatches(live)) {
    return (
      <Page title="Setup">
        <Watching code={live!.code} />
        <p class="footnote">{OFFLINE_TEXT[offline]}</p>
      </Page>
    );
  }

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
        {liveAvailable && (drawn || live) && <LiveRow />}
        {drawn && (
          <Row title="Files and backup">
            <p class="note">Scores can also go from phone to phone as files, without a connection. That never deletes a score.</p>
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
          {!live && (
            <>
              <p class="note">Already drawn on another phone?</p>
              {liveAvailable && <button type="button" class="button plain" onClick={askToJoin}>Join live scores</button>}
              <button type="button" class="button plain" onClick={pickFiles}>Import the tournament</button>
            </>
          )}
        </div>
      )}

      <p class="footnote">{OFFLINE_TEXT[offline]}</p>
    </Page>
  );
}
