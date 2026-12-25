import { askToJoin } from './live';
import { OfflineNote, Page } from './Page';
import { go } from './route';

/** What the app opens with while there is no tournament on this phone. */
export const Start = () => (
  <Page title="Badminton">
    <div class="start-choices">
      <button type="button" onClick={askToJoin}>
        <strong>Join a tournament</strong>
        <span>Watch the scores, or keep score with the passcode.</span>
      </button>
      <button type="button" onClick={() => go('setup')}>
        <strong>New tournament</strong>
        <span>Enter the players or pairs, and make the draw.</span>
      </button>
    </div>
    <OfflineNote />
  </Page>
);
