import type { ComponentChildren, TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useId, useState } from 'preact/hooks';
import { LIMITS } from '../core/config';
import { groupSizes, pairCount, pairing } from '../core/draw';
import { showCode } from '../core/codes';
import { onlyWatches } from '../core/live';
import { sameDraw } from '../core/merge';
import { fewestSlots, timetable } from '../core/schedule';
import { formatTime, fromTimeInput, toTimeInput } from '../core/time';
import {
  addPair,
  addPlayer,
  canAddPair,
  canAddPlayer,
  canRemovePair,
  canRemovePlayer,
  changeCourts,
  changeFormat,
  changePairs,
  changePartners,
  changeRules,
  changeTimes,
  clearScores,
  drawPairs,
  drawProblem,
  movePairUp,
  pointsLocked,
  removeDraw,
  removePair,
  removePlayer,
  renamePair,
  renamePlayer,
  scoredCount,
} from '../core/tournament';
import { fail, type Result, type Tournament } from '../core/types';
import { Choice } from './Choice';
import { ask, openDialog, tell } from './dialog';
import { exportBackup, shareScores } from './files';
import { Icon, type IconName } from './Icon';
import { pickFiles, scores } from './importFiles';
import { askToJoin, changePasscode, goLive, keepScore, leaveLive, liveAvailable, shareLink, stopWatching, useConnection } from './live';
import { Finish } from './Matches';
import { OfflineNote, Page } from './Page';
import { PairsForm } from './PairsForm';
import { go } from './route';
import { selectAll } from './selectAll';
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
  longest?: number;
  /** Returns an error to show, or null once the value is saved. */
  onSave: (value: string) => string | null | Promise<string | null>;
}

/** The next name after a name in a list, and the next button after a button. */
function neighbour(element: HTMLElement, step: 1 | -1): HTMLElement | undefined {
  const alike = [...(element.closest('ol')?.querySelectorAll<HTMLElement>(`${element.localName}:enabled`) ?? [])];
  return alike[alike.indexOf(element) + step];
}

/** Tab goes from name to name and then to the button below the list. The buttons in it come on the way back. */
function tabThrough(event: TargetedKeyboardEvent<HTMLOListElement>) {
  if (event.key !== 'Tab') return;
  const from = event.target as HTMLElement;
  const below = from.localName === 'input' && !event.shiftKey ? event.currentTarget.nextElementSibling : null;
  const next = neighbour(from, event.shiftKey ? -1 : 1) ?? (below?.matches('button:enabled') ? (below as HTMLElement) : null);
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/** Saves when the field is left. A value that can't be used goes back to the last good one. */
function Field({ label, value, type = 'number', unit, hideLabel, disabled, longest = LIMITS.nameLength, onSave }: FieldProps) {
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
          maxLength={type === 'text' ? longest : undefined}
          autoComplete="off"
          value={draft ?? value}
          disabled={disabled}
          aria-invalid={error !== null}
          aria-describedby={error ? `${id}-error` : undefined}
          {...selectAll}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            const next = neighbour(event.currentTarget, 1);
            if (next) next.focus();
            else event.currentTarget.blur();
          }}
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
    <ol class="pairs" onKeyDown={tabThrough}>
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

/** One line for each player, or for each pair once the partners are drawn. */
function PlayerList({ t }: { t: Tournament }) {
  const { players, pairs } = t.config;
  const field = (index: number, label: string) => {
    const { id, name } = players[index]!;
    return <Field key={id} label={label} hideLabel type="text" longest={LIMITS.playerNameLength} value={name} onSave={(value) => apply((now) => renamePlayer(now, id, value))} />;
  };
  if (t.draw) {
    return (
      <ol class="pairs" onKeyDown={tabThrough}>
        {pairs.map((pair, i) => (
          <li key={pair.id}>
            <span class="seed">{i + 1}</span>
            <div class="partner-names">
              {field(2 * i, `Pair ${i + 1}, first player`)}
              {field(2 * i + 1, `Pair ${i + 1}, second player`)}
            </div>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ol class="pairs" onKeyDown={tabThrough}>
      {players.map((player, i) => (
        <li key={player.id}>
          <span class="seed">{i + 1}</span>
          {field(i, `Player ${i + 1} name`)}
          <button type="button" class="icon-button" aria-label={`Remove ${player.name}`} disabled={!canRemovePlayer(t)} onClick={() => apply((now) => removePlayer(now, player.id))}>
            <Icon name="close" />
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Who plays, before the draw. */
function Entries({ t }: { t: Tournament }) {
  const { partners, drawMode, players, pairs } = t.config;
  const random = partners === 'random';
  const what = random ? 'player' : 'pair';
  const canAdd = random ? canAddPlayer(t) : canAddPair(t);
  const count = random ? players.length : drawMode === 'seeded' ? 'Strongest first' : pairs.length;
  const add = (event: TargetedMouseEvent<HTMLButtonElement>) => {
    apply(random ? addPlayer : addPair);
    const list = event.currentTarget.previousElementSibling;
    // Straight on to the new name, but only from the keyboard. On a phone the keyboard would cover the button.
    if (event.detail === 0) setTimeout(() => list?.querySelector<HTMLElement>('li:last-child input')?.focus());
  };
  return (
    <>
      <section class="partners">
        <Choice
          legend="Partners"
          value={partners}
          options={[{ value: 'fixed', label: 'Fixed' }, { value: 'random', label: 'Random' }]}
          onPick={(value) => apply((now) => changePartners(now, value))}
        />
        <p class="note">{random ? 'Enter the players. The draw gives everyone a partner for the whole day, and you can change the pairs afterwards.' : 'Enter the pairs that play together.'}</p>
      </section>
      <section>
        <h2 class="section-title">
          {random ? 'Players' : 'Pairs'}
          <span>{count}</span>
        </h2>
        {random ? <PlayerList t={t} /> : <PairList t={t} />}
        <button type="button" class="button plain" disabled={!canAdd} onClick={add}>
          <Icon name="plus" />
          {canAdd ? `Add a ${what}` : `${random ? LIMITS.players[1] : LIMITS.pairs[1]} ${what}s is the most`}
        </button>
      </section>
    </>
  );
}

const everywhere = () => (currentLive() ? ' on every phone' : '');

async function draw(t: Tournament) {
  const count = scoredCount(t);
  const partnersToo = t.draw !== null && t.config.partners === 'random';
  if (count > 0 || partnersToo) {
    const changes = partnersToo ? 'draws the partners and the groups again' : 'makes new groups';
    const yes = await ask({
      title: partnersToo ? 'Draw new partners?' : 'Draw again?',
      body: count > 0
        ? `This ${changes}, and clears ${scores(count)}${everywhere()}. Export a backup first if you may need them.`
        : `This ${changes}${everywhere()}.`,
      confirm: count > 0 ? 'Clear scores and draw again' : 'Draw again',
      danger: count > 0,
    });
    if (!yes) return;
  }
  update((now) => drawPairs(now, () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32));
  // Asks the browser to keep the scores when the phone runs low on space.
  void navigator.storage?.persist?.();
  go('matches');
}

async function remove(t: Tournament) {
  const count = scoredCount(t);
  const random = t.config.partners === 'random';
  const yes =
    (count === 0 && !currentLive() && !random) ||
    (await ask({
      title: 'Remove the draw?',
      body: `This ${count > 0 ? `clears ${scores(count)}` : 'takes the matches away'}${everywhere()}. ${random ? 'The players and settings stay, and the next draw makes new pairs.' : 'The pairs and settings stay.'}`,
      confirm: count > 0 ? 'Clear scores and remove draw' : 'Remove draw',
      danger: true,
    }));
  if (yes) update(removeDraw);
}

/** Lets someone pair the players up by hand after a random draw. */
async function arrange(t: Tournament) {
  const order = await openDialog<string[] | null>((done) => <PairsForm t={t} onDone={done} />);
  if (!order) return;
  const error = apply((now) =>
    sameDraw(now, t) && pairing(now.config) === pairing(t.config)
      ? changePairs(now, order)
      : fail('Another phone changed the draw or the pairs in the meantime. Nothing was saved, so look at the pairs again first.'),
  );
  if (error) await tell("The pairs didn't change", error);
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
  const { groupCount, drawMode, partners } = t.config;
  const random = partners === 'random';
  const count = scoredCount(t);
  return (
    <Row title="Draw" value={`${random || drawMode === 'random' ? 'Random' : 'Seeded'}, ${groupCount === 1 ? '1 group' : `${groupCount} groups`}`}>
      {t.draw ? (
        <>
          <p class="note">
            {random
              ? 'To choose the partners yourself, tap Change pairs under Pairs. To add or remove players, remove the draw first.'
              : 'To change the pairs or the groups, remove the draw first.'}
          </p>
          <button type="button" class="button" onClick={() => remove(t)}>Remove draw</button>
          <button type="button" class="button" onClick={() => draw(t)}>Draw again</button>
          {count > 0 && <button type="button" class="button danger" onClick={() => clear(count)}>Clear all scores</button>}
        </>
      ) : (
        <>
          {!random && (
            <Choice
              legend="Order"
              value={drawMode}
              options={[{ value: 'random', label: 'Random' }, { value: 'seeded', label: 'Seeded by list order' }]}
              onPick={(mode) => apply((now) => changeFormat(now, { drawMode: mode }))}
            />
          )}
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
  live: 'Everyone with the link sees the scores as they happen.',
  offline: 'No connection right now. Scoring works as usual, and the scores go out once there is one.',
  gone: 'These live scores have ended. All scores are still on this phone.',
  outdated: 'Another phone uses a newer version of the app. Close the app and open it again to update it.',
};

/** Something to pass on, with a button for it. */
function Invite({ title, code, action, icon, onClick }: { title: string; code: string; action: string; icon: IconName; onClick: () => void }) {
  return (
    <div class="invite">
      <p>
        {title}
        <span class="code">{code}</span>
      </p>
      <button type="button" class="icon-button" aria-label={action} onClick={onClick}>
        <Icon name={icon} />
      </button>
    </div>
  );
}

const WATCH_TEXT = {
  ...LIVE_TEXT,
  live: 'The scores show up here as they happen. To change them, this phone needs the passcode.',
  offline: 'No connection right now. The scores catch up once there is one.',
};

/** All of Setup on a phone that only watches. */
function Watching({ code }: { code: string }) {
  const connection = useConnection();
  return (
    <section class="empty">
      <h2>Watching only</h2>
      <p>{WATCH_TEXT[connection]}</p>
      <button type="button" class="button primary" onClick={keepScore}>Keep score</button>
      <button type="button" class="button plain" onClick={() => shareLink(code)}>Share the link</button>
      <button type="button" class="button plain" onClick={stopWatching}>Stop watching</button>
    </section>
  );
}

function LiveRow() {
  const { live } = useAppState();
  const connection = useConnection();
  if (!live) {
    return (
      <Row title="Live scores" value="Off">
        <p class="note">Everyone with the link sees the scores as they happen, and people with the passcode can keep score too. Scoring goes on without a connection.</p>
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
          {live.watch && <Invite title="Link for everyone" code={showCode(live.watch)} action="Share the link" icon="share" onClick={() => shareLink(live.watch!)} />}
          <Invite title="Passcode to keep score" code={live.newPass ?? live.pass ?? 'Not set yet'} action="Change the passcode" icon="edit" onClick={changePasscode} />
          <p class="note">Give the passcode only to the people who keep score. They open the same link and tap Keep score.</p>
        </>
      )}
      <button type="button" class="button" onClick={leaveLive}>Leave live scores</button>
    </Row>
  );
}

export function Setup({ t }: { t: Tournament }) {
  const { config } = t;
  const drawn = t.draw !== null;
  const problem = drawProblem(config);
  const plan = timetable(config, fewestSlots(groupSizes(config), config.courts));
  const { live } = useAppState();
  if (onlyWatches(live)) {
    return (
      <Page title="Setup">
        <Watching code={live!.code} />
        <OfflineNote />
      </Page>
    );
  }

  return (
    <Page title="Setup">
      {!drawn && <Entries t={t} />}

      <section class="rows">
        {drawn && (
          <Row title="Pairs" value={String(pairCount(config))}>
            {config.partners === 'random' ? (
              <>
                <PlayerList t={t} />
                <button type="button" class="button" onClick={() => arrange(t)}>Change pairs</button>
              </>
            ) : (
              <PairList t={t} />
            )}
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
          <button type="button" class="button primary wide" disabled={problem !== null} onClick={() => draw(t)}>Make the draw</button>
          {problem && <p class="problem" role="status">{problem}</p>}
          {!live && (
            <>
              <p class="note">Already drawn on another phone?</p>
              {liveAvailable && <button type="button" class="button plain" onClick={askToJoin}>Join live scores</button>}
              <button type="button" class="button plain" onClick={pickFiles}>Import the tournament</button>
            </>
          )}
        </div>
      )}

      <OfflineNote />
    </Page>
  );
}
