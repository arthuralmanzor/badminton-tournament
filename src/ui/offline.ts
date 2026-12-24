import { useEffect, useState } from 'preact/hooks';

export type OfflineStatus = 'ready' | 'saving' | 'unavailable';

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
