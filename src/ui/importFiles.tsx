import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { readBackup, type Backup } from '../core/backup';
import { mergeScores, sameDraw, type Choice as Side, type Conflict, type Merge } from '../core/merge';
import { scoreOf, winnerOf } from '../core/scoring';
import { allMatches, matchName, scoredCount } from '../core/tournament';
import type { Play, Tournament } from '../core/types';
import { Choice } from './Choice';
import { ask, Modal, openDialog, tell } from './dialog';
import { current, update } from './store';

export const scores = (count: number) => (count === 1 ? '1 score' : `${count} scores`);

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

function ConflictForm({ conflicts, onDone }: { conflicts: Conflict[]; onDone: (choices: Record<string, Side> | null) => void }) {
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const t = current();
  const label = (conflict: Conflict, play: Play) => {
    const { a, b } = scoreOf(play);
    return `${a}–${b}${winnerOf(play, conflict.match.rules) ? '' : ', not finished'}`;
  };
  return (
    <Modal label="Which score is right?" onCancel={() => onDone(null)}>
      <h2>Which score is right?</h2>
      <p>
        {conflicts.length === 1 ? 'This match has' : 'These matches have'} a different score on each phone. Nothing is imported until you choose.
      </p>
      <div class="conflicts">
        {conflicts.map((conflict) => (
          <Choice
            key={conflict.match.id}
            legend={matchName(t, conflict.match)}
            value={choices[conflict.match.id] ?? null}
            options={[
              { value: 'mine', label: `This phone: ${label(conflict, conflict.mine)}` },
              { value: 'theirs', label: `The file: ${label(conflict, conflict.theirs)}` },
            ]}
            onPick={(side) => setChoices({ ...choices, [conflict.match.id]: side })}
          />
        ))}
      </div>
      <div class="modal-actions">
        <button type="button" class="button" onClick={() => onDone(null)}>Cancel</button>
        <button type="button" class="button primary" disabled={conflicts.some(({ match }) => !choices[match.id])} onClick={() => onDone(choices)}>
          Import scores
        </button>
      </div>
    </Modal>
  );
}

function summary({ tournament: t, taken, locked, otherPairs }: Merge): string {
  const names = (matches: Merge['taken']) => listFormat.format(matches.map((match) => matchName(t, match)));
  return [
    taken.length > 0 ? `Took ${scores(taken.length)} from the file.` : 'This phone already had every score it could take from the file.',
    `${scoredCount(t)} of ${allMatches(t).length} matches now have a score.`,
    locked.length > 0 && `Kept this phone's score for ${names(locked)}, because later matches have started here.`,
    otherPairs.length > 0 && `Left out ${listFormat.format(otherPairs.map((match) => match.title))}, because other pairs played it there.`,
  ].filter(Boolean).join(' ');
}

async function addScores(theirs: Tournament) {
  let choices: Record<string, Side> = {};
  for (;;) {
    const merge = mergeScores(current(), theirs, choices);
    if (!merge.ok) return tell("These scores can't be imported", `${merge.error} Nothing on this phone has changed.`);
    const { conflicts, tournament } = merge.value;
    if (conflicts.length === 0) {
      update(() => tournament);
      return tell('Scores imported', summary(merge.value));
    }
    // A choice can change who plays the semifinals, so later matches are compared again after it.
    const chosen = await openDialog<Record<string, Side> | null>((done) => <ConflictForm conflicts={conflicts} onDone={done} />);
    if (!chosen) return;
    choices = { ...choices, ...chosen };
  }
}

async function replaceEverything({ savedAt, tournament }: Backup) {
  const here = current();
  const count = scoredCount(here);
  const saved = new Date(savedAt).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' });
  const total = allMatches(tournament).length;
  const contents = total ? `scores for ${scoredCount(tournament)} of ${total} matches` : 'no draw yet';
  const yes = await ask({
    title: 'Open this tournament?',
    body: [
      `The file from ${saved} has ${tournament.config.pairs.length} pairs and ${contents}.`,
      here.draw && tournament.draw && "It comes from a different draw, so its scores can't be added to the ones here.",
      `Opening it replaces everything on this phone${count > 0 ? ` and clears ${scores(count)}. Export a backup first if you may need them` : ''}.`,
    ].filter(Boolean).join(' '),
    confirm: count > 0 ? 'Clear scores and open' : 'Open',
    danger: count > 0,
  });
  if (yes) update(() => tournament);
}

async function importFile(file: File) {
  const backup = readBackup(await file.text());
  if (!backup.ok) return void (await tell(`${file.name} can't be imported`, `${backup.error} Nothing on this phone has changed.`));
  await (sameDraw(current(), backup.value.tournament) ? addScores(backup.value.tournament) : replaceEverything(backup.value));
}

export function ImportButton({ children }: { children: ComponentChildren }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class="button" onClick={() => picker.current?.click()}>{children}</button>
      <input
        ref={picker}
        type="file"
        multiple
        accept=".json,.txt,application/json,text/plain"
        class="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={async (event) => {
          const input = event.currentTarget;
          const files = [...(input.files ?? [])];
          // Lets the same file be picked again.
          input.value = '';
          for (const file of files) await importFile(file);
        }}
      />
    </>
  );
}
