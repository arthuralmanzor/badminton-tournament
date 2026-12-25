import { useEffect, useLayoutEffect } from 'preact/hooks';
import { same } from '../core/live';
import { allMatches, newTournament, statusOf } from '../core/tournament';
import { DialogHost } from './dialog';
import { Icon } from './Icon';
import { ImportInput } from './importFiles';
import { joinLive, liveAvailable } from './live';
import { Matches } from './Matches';
import { syncFromLink } from './nearby';
import { useRoute, type View } from './route';
import { Score } from './Score';
import { Setup } from './Setup';
import { Standings } from './Standings';
import { Start } from './Start';
import { useAppState } from './store';

const TABS = [
  { view: 'matches', label: 'Matches' },
  { view: 'standings', label: 'Standings' },
  { view: 'setup', label: 'Setup' },
] as const;

const VIEWS = { start: Start, matches: Matches, standings: Standings, setup: Setup };

export function App() {
  const { tournament: t, live } = useAppState();
  const untouched = !live && same(t, newTournament());
  const route = useRoute(t.draw || live ? 'matches' : untouched && liveAvailable ? 'start' : 'setup');
  const scoring = route.view === 'score' ? allMatches(t).find((match) => match.id === route.match) : undefined;
  const open = scoring && statusOf(t, scoring) !== 'waiting' ? scoring : undefined;
  const link = route.view === 'join' || route.view === 'sync' ? route : null;
  const view = route.view === 'score' || link ? 'matches' : (route.view as View);
  const Current = VIEWS[view];

  useLayoutEffect(() => window.scrollTo(0, 0), [view, open?.id]);
  useEffect(() => {
    if (!link) return;
    // Replaced first, so going back or reloading doesn't do it again.
    location.replace('#/matches');
    void (link.view === 'join' ? joinLive : syncFromLink)(link.code);
  }, [link?.code]);

  return (
    <>
      {open ? (
        <Score key={open.id} t={t} match={open} />
      ) : (
        <>
          <Current t={t} />
          {view !== 'start' && (
            <nav class="tabs" aria-label="Views">
              {TABS.map((tab) => (
                <a key={tab.view} href={`#/${tab.view}`} aria-current={tab.view === view ? 'page' : undefined}>
                  <Icon name={tab.view} />
                  {tab.label}
                </a>
              ))}
            </nav>
          )}
        </>
      )}
      <ImportInput />
      <DialogHost />
    </>
  );
}
