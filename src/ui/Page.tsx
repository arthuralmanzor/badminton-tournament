import type { ComponentChildren } from 'preact';
import { MenuButton, type Action } from './dialog';
import { exportBackup, saveFile } from './files';
import { useConnection } from './live';
import { useOfflineStatus } from './offline';
import { dismissUnreadable, useAppState } from './store';

function Alerts() {
  const { unsaved, unreadable } = useAppState();
  return (
    <>
      {unsaved && (
        <div class="alert" role="alert">
          <p><strong>Scores aren't being saved.</strong> This phone refused to store the last change, so closing the app loses it.</p>
          <button type="button" class="button" onClick={exportBackup}>Export backup</button>
        </div>
      )}
      {unreadable !== null && (
        <div class="alert" role="alert">
          <p><strong>The saved tournament couldn't be read.</strong> The app started empty. Download the old data before you change anything.</p>
          <div class="button-row">
            <button type="button" class="button" onClick={() => saveFile('badminton-unreadable', unreadable)}>Download old data</button>
            <button type="button" class="button" onClick={dismissUnreadable}>Dismiss</button>
          </div>
        </div>
      )}
    </>
  );
}

const STATUS = { connecting: 'Connecting', live: 'Live', offline: 'Offline', gone: 'Not live', outdated: 'Not live' };

function LiveStatus() {
  const connection = useConnection();
  return <span class={`live-status ${connection}`} role="status">{STATUS[connection]}</span>;
}

const OFFLINE_TEXT = {
  ready: 'Ready to use without a connection.',
  saving: 'Getting ready to work without a connection…',
  unavailable: "This browser can't keep the app for use without a connection.",
};

export const OfflineNote = () => <p class="footnote">{OFFLINE_TEXT[useOfflineStatus()]}</p>;

export function Page({ title, menu, children }: { title: string; menu?: Action[]; children: ComponentChildren }) {
  const { live } = useAppState();
  return (
    <main class="page">
      <header>
        <h1>{title}</h1>
        {live && <LiveStatus />}
        {menu && <MenuButton label="More" actions={menu} />}
      </header>
      <Alerts />
      {children}
    </main>
  );
}
