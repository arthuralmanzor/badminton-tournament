import { useEffect, useState } from 'preact/hooks';
import { makeBackup, readBackup } from '../core/backup';
import { newTournament } from '../core/tournament';
import type { Tournament } from '../core/types';

const KEY = 'badminton-tournament';

export interface AppState {
  tournament: Tournament;
  /** The last change didn't reach the phone's storage. */
  unsaved: boolean;
  /** What was in storage when it couldn't be read, kept so it can be downloaded. */
  unreadable: string | null;
}

function load(): AppState {
  const empty = { tournament: newTournament(), unsaved: false, unreadable: null };
  let saved: string | null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    return { ...empty, unsaved: true };
  }
  if (saved === null) return empty;
  const backup = readBackup(saved);
  return backup.ok ? { ...empty, tournament: backup.value.tournament } : { ...empty, unreadable: saved };
}

function save(tournament: Tournament): boolean {
  try {
    localStorage.setItem(KEY, makeBackup(tournament, new Date()));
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

/** Applies a change to the latest state, so two quick taps can't overwrite each other, and saves it. */
export function update(change: (tournament: Tournament) => Tournament) {
  const tournament = change(state.tournament);
  if (tournament === state.tournament) return;
  set({ ...state, tournament, unsaved: !save(tournament) });
}

export const dismissUnreadable = () => set({ ...state, unreadable: null });

export const current = () => state.tournament;

export function useAppState(): AppState {
  const [, refresh] = useState(0);
  useEffect(() => {
    const listener = () => refresh((n) => n + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  return state;
}

// The app open in a second tab would otherwise save its old copy over the newer scores.
window.addEventListener('storage', (event) => {
  if (event.key === KEY || event.key === null) set(load());
});
