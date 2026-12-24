import { useEffect, useState } from 'preact/hooks';
import { makeBackup, readBackup } from '../core/backup';
import { readLive, type Live } from '../core/live';
import { newTournament } from '../core/tournament';
import type { Tournament } from '../core/types';

const KEY = 'badminton-tournament';

export interface AppState {
  tournament: Tournament;
  /** The shared tournament this phone takes part in. Saved together with the scores, so the two always match. */
  live: Live | null;
  /** The last change didn't reach the phone's storage. */
  unsaved: boolean;
  /** What was in storage when it couldn't be read, kept so it can be downloaded. */
  unreadable: string | null;
}

function load(): AppState {
  const empty = { tournament: newTournament(), live: null, unsaved: false, unreadable: null };
  let saved: string | null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    return { ...empty, unsaved: true };
  }
  if (saved === null) return empty;
  const backup = readBackup(saved);
  return backup.ok
    ? { ...empty, tournament: backup.value.tournament, live: readLive(saved) }
    : { ...empty, unreadable: saved };
}

function save(tournament: Tournament, live: Live | null): boolean {
  try {
    localStorage.setItem(KEY, makeBackup(tournament, new Date(), live ? { live } : {}));
    return true;
  } catch {
    return false;
  }
}

let state = load();
const listeners = new Set<() => void>();

function set(next: AppState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Saves a tournament along with how it stands against the shared one. */
export const commit = (tournament: Tournament, live: Live | null) =>
  set({ ...state, tournament, live, unsaved: !save(tournament, live) });

/** Applies a change to the latest state, so two quick taps can't overwrite each other, and saves it. */
export function update(change: (tournament: Tournament) => Tournament) {
  const tournament = change(state.tournament);
  if (tournament !== state.tournament) commit(tournament, state.live);
}

export const dismissUnreadable = () => set({ ...state, unreadable: null });

export const current = () => state.tournament;

export const currentLive = () => state.live;

export function useAppState(): AppState {
  const [, refresh] = useState(0);
  useEffect(() => subscribe(() => refresh((n) => n + 1)), []);
  return state;
}

// The app open in a second tab would otherwise save its old copy over the newer scores.
window.addEventListener('storage', (event) => {
  if (event.key === KEY || event.key === null) set(load());
});
