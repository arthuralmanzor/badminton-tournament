import { useLayoutEffect, useState } from 'preact/hooks';

export type View = 'start' | 'matches' | 'standings' | 'setup';
export type Route = { view: View } | { view: 'score'; match: string } | { view: 'join' | 'sync'; code: string };

function read(): Route | null {
  const [, view, match] = location.hash.split('/');
  if (view === 'score' && match) return { view, match };
  if ((view === 'join' || view === 'sync') && match) return { view, code: match };
  if (view === 'matches' || view === 'standings' || view === 'setup') return { view };
  return null;
}

export const go = (view: View) => {
  location.hash = `#/${view}`;
};

/** Back to what the app opens with. */
export const goToStart = () => {
  location.hash = '';
};

let openedFromList = false;

export function openMatch(id: string) {
  openedFromList = true;
  location.hash = `#/score/${id}`;
}

/** Steps back to the list, so the phone's back button doesn't return to a match already left. */
export function closeMatch() {
  if (openedFromList) history.back();
  else location.replace('#/matches');
  openedFromList = false;
}

export function useRoute(fallback: View): Route {
  const [route, setRoute] = useState(read);
  // Not useEffect, which starts a moment later and misses a link opened right as the app loads.
  useLayoutEffect(() => {
    const listener = () => setRoute(read());
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);
  return route ?? { view: fallback };
}
