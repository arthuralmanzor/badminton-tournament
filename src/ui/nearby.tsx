import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import encodeQR from 'qr';
import { packScores, unpackScores } from '../core/compact';
import { onlyWatches } from '../core/live';
import { sameScore } from '../core/merge';
import { hasScore } from '../core/scoring';
import { unfinished } from '../core/tournament';
import type { Tournament } from '../core/types';
import { readCodes } from './camera';
import { ask, Modal, openDialog, openMenu, tell, type Action } from './dialog';
import { shareScores } from './files';
import { FinalScore } from './FinalScore';
import { pickFiles, takeScores } from './importFiles';
import { current, currentLive, useAppState } from './store';
import { useWakeLock } from './wakeLock';

/** A link, so the phone's own camera can read the code too. */
const linkTo = (t: Tournament) => `${location.origin}${location.pathname}#/sync/${packScores(t)}`;

const readLink = (text: string) => /#\/sync\/([\w-]+)$/.exec(text)?.[1] ?? null;

function QrCode({ text }: { text: string }) {
  const [path, size] = useMemo(() => {
    const rows = encodeQR(text, 'raw', { ecc: 'low', border: 2 });
    const dark = rows.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])));
    return [dark.join(''), rows.length];
  }, [text]);
  return (
    <svg class="qr" viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" role="img" aria-label="QR code with this phone's scores">
      <path d={path} />
    </svg>
  );
}

function AddFinished({ onDone }: { onDone: () => void }) {
  const { tournament } = useAppState();
  return <FinalScore t={tournament} matches={unfinished(tournament)} pick onDone={onDone} />;
}

/** Every way to get a score onto this phone or off it without a camera. */
export const manualWays = (t: Tournament): Action[] => [
  { label: 'Add a finished match', icon: 'plus', disabled: unfinished(t).length === 0, run: () => void openDialog<void>((done) => <AddFinished onDone={done} />) },
  { label: 'Share scores', icon: 'share', run: shareScores },
  { label: 'Import scores', icon: 'import', run: pickFiles },
];

const showManualWays = () => openMenu('Sync without a camera', manualWays(current()), true);

type Next = 'scan' | 'manual' | null;

function ShowCode({ added, onDone }: { added: string | null; onDone: (next: Next) => void }) {
  useWakeLock();
  const { tournament } = useAppState();
  return (
    <Modal label="Sync with a nearby phone" onCancel={() => onDone(null)}>
      <h2>{added ? 'Scores added' : 'Scan to sync'}</h2>
      <p role="status">{added ?? 'Let the other phone scan this code. It works without internet.'}</p>
      <QrCode text={linkTo(tournament)} />
      <button type="button" class="button primary wide" onClick={() => onDone('scan')}>Scan the other phone</button>
      <div class="modal-actions short">
        <button type="button" class="button" onClick={() => onDone('manual')}>Can't scan?</button>
        <button type="button" class="button" onClick={() => onDone(null)}>Done</button>
      </div>
    </Modal>
  );
}

function ScanCode({ onDone }: { onDone: (code: string | 'manual' | null) => void }) {
  useWakeLock();
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  useEffect(() => {
    const stop = readCodes(video.current!, {
      onText: (text) => {
        const code = readLink(text);
        setOther(!code);
        if (!code) return;
        stop();
        onDone(code);
      },
      onProblem: setProblem,
    });
    return stop;
  }, []);
  return (
    <Modal label="Scan the other phone" onCancel={() => onDone(null)}>
      <h2>Scan the other phone</h2>
      <p role="status">
        {problem ?? (other ? "That's another kind of QR code. Use the one under Sync on the other phone." : 'On the other phone, open the menu in Matches and tap Sync.')}
      </p>
      <video ref={video} class="camera" muted playsInline hidden={problem !== null} />
      <div class="modal-actions short">
        <button type="button" class={problem ? 'button primary' : 'button'} onClick={() => onDone('manual')}>{problem ? 'Sync another way' : "Can't scan?"}</button>
        <button type="button" class="button" onClick={() => onDone(null)}>Back</button>
      </div>
    </Modal>
  );
}

const hasEverything = (theirs: Tournament) =>
  Object.entries(current().plays).every(([id, play]) => !hasScore(play) || (theirs.plays[id] && sameScore(play, theirs.plays[id])));

/** What came in, in words. Null when nothing did, and then the person already knows why. */
async function takeCode(code: string): Promise<string | null> {
  const theirs = unpackScores(code, current());
  if (!theirs.ok) {
    await tell("These scores can't be added", `${theirs.error} Nothing on this phone has changed.`);
    return null;
  }
  const added = await takeScores(theirs.value, 'the other phone');
  if (!added) return null;
  return `${added} ${hasEverything(theirs.value) ? 'Both phones have the same scores now.' : 'Now the other phone has to scan the code here, to get yours.'}`;
}

/** Shows this phone's scores and scans the other phone's, as often as needed. */
export async function syncNearby() {
  let added: string | null = null;
  for (;;) {
    const next = await openDialog<Next>((done) => <ShowCode added={added} onDone={done} />);
    if (next === null) return;
    const code = next === 'scan' ? await openDialog<string | null>((done) => <ScanCode onDone={done} />) : 'manual';
    if (code === 'manual') return showManualWays();
    added = code && (await takeCode(code));
  }
}

/** For a code read by the phone's own camera, which opens the app with the scores in the link. */
export async function syncFromLink(code: string) {
  if (onlyWatches(currentLive())) return void (await tell("These scores can't be added", 'This phone only watches. Tap Keep score and enter the passcode first.'));
  if (!current().draw) {
    return void (await tell(
      "This tournament isn't here",
      "Join it or import its file first. If you keep score in the app on your home screen, open that and scan from its menu, because it doesn't share its scores with the browser.",
    ));
  }
  const yes = await ask({ title: 'Add these scores?', body: "They come from the other phone's QR code. A score that's already here stays.", confirm: 'Add scores' });
  const added = yes && (await takeCode(code));
  if (added) await tell('Scores added', added);
}
