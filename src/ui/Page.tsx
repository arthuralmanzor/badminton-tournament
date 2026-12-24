import type { ComponentChildren } from 'preact';
import { MenuButton, type Action } from './dialog';
import { exportBackup, saveFile } from './files';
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

export function Page({ title, menu, children }: { title: string; menu?: Action[]; children: ComponentChildren }) {
  return (
    <main class="page">
      <header>
        <h1>{title}</h1>
        {menu && <MenuButton label="More" actions={menu} />}
      </header>
      <Alerts />
      {children}
    </main>
  );
}
