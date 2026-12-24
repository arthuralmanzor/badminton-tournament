import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

/** wide: the net runs top to bottom, with a side on the left and right. tall: a side above and below it. */
export type CourtLayout = 'wide' | 'tall';

// Kept outside the tournament, because it belongs to how this phone is held.
const KEY = 'badminton-court-layout';

function readWanted(): CourtLayout | null {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'wide' || saved === 'tall' ? saved : null;
  } catch {
    return null;
  }
}

function saveWanted(layout: CourtLayout | null) {
  try {
    if (layout) localStorage.setItem(KEY, layout);
    else localStorage.removeItem(KEY);
  } catch {
    // The court still turns. It just won't be remembered.
  }
}

/**
 * The court follows the phone until someone turns it. The app turns the screen itself, because an
 * iPhone has no way to do that for a web app and many phones have their rotation locked.
 */
export function useCourtLayout() {
  const [phone, setPhone] = useState<CourtLayout>(() => (matchMedia('(orientation: landscape)').matches ? 'wide' : 'tall'));
  const [wanted, setWanted] = useState(readWanted);
  const layout = wanted ?? phone;

  useEffect(() => {
    const query = matchMedia('(orientation: landscape)');
    const listener = () => setPhone(query.matches ? 'wide' : 'tall');
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (layout !== phone) root.dataset.turned = layout;
    return () => void delete root.dataset.turned;
  }, [layout, phone]);

  const turn = () => {
    const next = layout === 'wide' ? 'tall' : 'wide';
    // Back to how the phone is held means following it again.
    const choice = next === phone ? null : next;
    saveWanted(choice);
    setWanted(choice);
  };

  return { layout, turn };
}
