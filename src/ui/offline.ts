import { useEffect, useState } from 'preact/hooks';

export type OfflineStatus = 'ready' | 'saving' | 'unavailable';

/** Shows a new version right after opening. Once someone uses the page, it waits for the next time. */
function showNewVersion() {
  // On a first visit there is no older version to replace.
  if (!navigator.serviceWorker.controller) return;
  const opened = location.hash;
  let used = false;
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, () => (used = true), { capture: true, once: true });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (used) return;
    // A link to join is gone from the address by now, and has to work in the new version too.
    history.replaceState(null, '', opened || location.pathname);
    location.reload();
  });
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) showNewVersion();

const registered: Promise<boolean> =
  import.meta.env.PROD && 'serviceWorker' in navigator
    ? navigator.serviceWorker
        .register('./sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then(() => true)
        .catch(() => navigator.serviceWorker.controller !== null)
    : Promise.resolve(false);

export function useOfflineStatus(): OfflineStatus {
  const [status, setStatus] = useState<OfflineStatus>('saving');
  useEffect(() => void registered.then((ready) => setStatus(ready ? 'ready' : 'unavailable')), []);
  return status;
}
