import { readBackup, type Backup } from '../core/backup';
import { mergeScores, sameDraw, type Choice, type Merge } from '../core/merge';
import { allMatches, matchName, scoredCount } from '../core/tournament';
import type { Tournament } from '../core/types';
import { ConflictForm } from './ConflictForm';
import { ask, openDialog, tell } from './dialog';
import { go } from './route';
import { commit, current, currentLive, update } from './store';

export const scores = (count: number) => (count === 1 ? '1 score' : `${count} scores`);

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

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
  let choices: Record<string, Choice> = {};
  for (;;) {
    const merge = mergeScores(current(), theirs, choices);
    if (!merge.ok) return tell("These scores can't be imported", `${merge.error} Nothing on this phone has changed.`);
    const { conflicts, tournament } = merge.value;
    if (conflicts.length === 0) {
      update(() => tournament);
      return tell('Scores imported', summary(merge.value));
    }
    // A choice can change who plays the semifinals, so later matches are compared again after it.
    const chosen = await openDialog<Record<string, Choice> | null>((done) => (
      <ConflictForm
        conflicts={conflicts}
        other="The file"
        note="Nothing is imported until you choose."
        confirm="Import scores"
        onDone={done}
        onCancel={() => done(null)}
      />
    ));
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
      currentLive() && 'This phone also leaves the live scores. The other phones go on without it.',
    ].filter(Boolean).join(' '),
    confirm: count > 0 ? 'Clear scores and open' : 'Open',
    danger: count > 0,
  });
  if (!yes) return;
  commit(tournament, null);
  if (tournament.draw) go('matches');
}

async function importFile(file: File) {
  const backup = readBackup(await file.text());
  if (!backup.ok) return void (await tell(`${file.name} can't be imported`, `${backup.error} Nothing on this phone has changed.`));
  await (sameDraw(current(), backup.value.tournament) ? addScores(backup.value.tournament) : replaceEverything(backup.value));
}

let input: HTMLInputElement | null = null;

/** Opens the phone's file picker. It has to be called from a tap. */
export const pickFiles = () => input?.click();

export function ImportInput() {
  return (
    <input
      ref={(element) => void (input = element)}
      type="file"
      multiple
      accept=".json,.txt,application/json,text/plain"
      class="hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={async (event) => {
        const files = [...(event.currentTarget.files ?? [])];
        // Lets the same file be picked again.
        event.currentTarget.value = '';
        for (const file of files) await importFile(file);
      }}
    />
  );
}
