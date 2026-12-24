import { useLayoutEffect } from 'preact/hooks';
import { allMatches, dayPlan, statusOf } from '../core/tournament';
import { formatTime } from '../core/time';
import type { Tournament } from '../core/types';
import { DialogHost } from './dialog';
import { exportBackup, saveFile } from './files';
import { Matches } from './Matches';
import { useRoute, type View } from './route';
import { Score } from './Score';
import { Setup } from './Setup';
import { Standings } from './Standings';
import { dismissUnreadable, useAppState } from './store';

const TABS: { view: View; label: string; icon: string }[] = [
  { view: 'matches', label: 'Matches', icon: 'M4 5h16v14H4zM12 5v14M4 9.5h16M4 14.5h16' },
  { view: 'standings', label: 'Standings', icon: 'M5 20v-7M12 20V5M19 20v-10' },
  { view: 'setup', label: 'Setup', icon: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4' },
];

function progress(t: Tournament): string {
  const matches = allMatches(t);
  if (matches.length === 0) return `${t.config.pairs.length} pairs, no draw yet`;
  const done = matches.filter((match) => statusOf(t, match) === 'done').length;
  return done === matches.length ? 'All matches played' : `${done} of ${matches.length} matches played`;
}

export function App() {
  const { tournament: t, unsaved, unreadable } = useAppState();
  const route = useRoute(t.draw ? 'matches' : 'setup');
  const scoring = route.view === 'score' ? allMatches(t).find((match) => match.id === route.match) : undefined;
  const open = scoring && statusOf(t, scoring) !== 'waiting' ? scoring : undefined;
  const view = route.view === 'score' ? 'matches' : route.view;
  const plan = dayPlan(t);

  // Before the views' own effects, so Matches can still scroll to the next match.
  useLayoutEffect(() => window.scrollTo(0, 0), [view, open?.id]);

  if (open) {
    return (
      <>
        <Score key={open.id} t={t} match={open} unsaved={unsaved} />
        <DialogHost />
      </>
    );
  }

  return (
    <>
      <header class="app-header">
        <h1>{TABS.find((tab) => tab.view === view)!.label}</h1>
        <p>
          {progress(t)}
          {plan && <span>Planned finish {formatTime(plan.finishesAt)}</span>}
        </p>
      </header>
      {unsaved && (
        <div class="alert" role="alert">
          <p><strong>Scores aren't being saved.</strong> This phone refused to store the last change, so closing the app loses it.</p>
          <button type="button" class="button" onClick={exportBackup}>Export backup</button>
        </div>
      )}
      {unreadable !== null && (
        <div class="alert" role="alert">
          <p><strong>The saved tournament couldn't be read.</strong> The app started empty. Download the old data before you change anything.</p>
          <div class="button-row">
            <button type="button" class="button" onClick={() => saveFile('badminton-unreadable', unreadable)}>Download old data</button>
            <button type="button" class="button" onClick={dismissUnreadable}>Dismiss</button>
          </div>
        </div>
      )}
      <main key={view}>
        {view === 'matches' && <Matches t={t} />}
        {view === 'standings' && <Standings t={t} />}
        {view === 'setup' && <Setup t={t} />}
      </main>
      <nav class="tabs" aria-label="Views">
        {TABS.map((tab) => (
          <a key={tab.view} href={`#/${tab.view}`} aria-current={tab.view === view ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tab.icon} /></svg>
            {tab.label}
          </a>
        ))}
      </nav>
      <DialogHost />
    </>
  );
}
