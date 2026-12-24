import { useEffect, useState } from 'preact/hooks';

/** Draws the component again after every change that `subscribe` reports. */
export function useUpdates(subscribe: (listener: () => void) => () => void) {
  const [, refresh] = useState(0);
  useEffect(() => {
    const listener = () => refresh((n) => n + 1);
    const stop = subscribe(listener);
    // This runs after the first drawing. A change in between would never show.
    listener();
    return stop;
  }, [subscribe]);
}
