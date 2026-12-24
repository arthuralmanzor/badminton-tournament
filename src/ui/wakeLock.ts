import { useEffect } from 'preact/hooks';

/** Keeps the screen on while the calling screen is open. Phones without support just dim as usual. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let closed = false;
    const request = async () => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
      try {
        const granted = await navigator.wakeLock.request('screen');
        if (closed) await granted.release();
        else lock = granted;
      } catch {
        // Refused, usually by battery saver. Scoring works the same without it.
      }
    };
    void request();
    // The phone drops the lock whenever the app leaves the screen.
    document.addEventListener('visibilitychange', request);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, []);
}
