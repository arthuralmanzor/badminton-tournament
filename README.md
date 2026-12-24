# Badminton doubles tournament

Runs a one-day doubles tournament from a phone: the draw, the schedule, live scoring, the standings and the knockouts. Several phones can score at once and put their scores together by sharing files. It opens and works without a connection after the first visit. All data stays on the phones.

## Run it

Needs Node 22.12 or later.

- `npm install`, once
- `npm run dev` to work on it. The service worker is off here.
- `npm test` for the unit tests
- `npx playwright install chromium`, once, then `npm run test:e2e`. It builds the app, stops the web server, plays a full 8-pair tournament offline, and scores one with two phones.
- `npm run build` writes the site to `dist`

## Put it online

The site has to be online for the first visit of each phone. After that no phone needs it.

**GitHub Pages.** Push this folder to the `main` branch of a GitHub repo. Under Settings, Pages, pick GitHub Actions as the source. Every push to `main` then runs the tests and publishes, as set in `.github/workflows/pages.yml`. On a free account the repo has to be public. It holds only code, never scores or names.

**Any other static host.** Run `npm run build` and upload the `dist` folder, for example on https://app.netlify.com/drop.

Keep the same address once people use it. Scores belong to the address, so a new one starts empty. Export a backup first if you have to move.

## Scoring a match

Tap a side to give it a point. Two icons at the top make the screen match the court in front of you:

- The rotate icon turns the court between landscape, with the net down the middle, and upright. It works with the phone's own rotation locked, and the phone remembers the choice.
- The arrows swap which pair is on which side.

Each court moves to its next match as soon as its own is finished. The times are the plan, so they stay the same when a match runs short or long.

## Scoring on several phones

1. One person makes the draw, then opens the menu at the top of Matches, taps Share scores and sends the file to the others.
2. Everyone else opens the site, taps Import the tournament in Setup and picks that file. Nobody else makes a draw. A second draw has other groups, so its scores can't be added.
3. Each person scores their own matches. No connection is needed.
4. After the group matches, everyone sends their file to one phone, which imports them all. That phone then knows the semifinals and shares its file back.
5. Do the same after the semifinals.

Importing adds scores and never deletes one, and the same file can be imported twice. When two phones have a different score for a match, the app asks which one is right. Names and times stay as they are on the phone that imports.

A match is recognised by its draw and its two pairs. The court isn't part of that, because a match can move to another court.

If a phone breaks or a file is lost, use Add a finished match in the same menu and type the result.

## Before the day

1. Open the site on every phone that keeps scores, and add it to the home screen.
2. Open it from the home screen and wait for "Ready to use without a connection." at the bottom of Setup. On an iPhone the home screen app has its own storage, so enter the pairs or import the file there and not in Safari.
3. Turn on airplane mode and open it once more to be sure.

A new version comes in after the app has been closed for a moment and opened again. It never changes while the app is open.

## Rules worth knowing

- Two groups send their top 2 to the semifinals. One group sends its top 4: 1st v 4th and 2nd v 3rd.
- With three or more pairs level on wins, point difference and points scored both count before head-to-head.
- With one court, the 3rd place match is played just before the final.
- A stage locks once the next one has a point. Clearing that later score opens it again.
- Changing the number of courts keeps the scores and plans the group matches again.
- Points to win and the change of ends are fixed while that stage has scores. Pair names, times and breaks can always change.

## Where things are

- `src/core` holds the tournament logic as pure functions, with no access to the page or storage.
- `src/ui` holds the screens, saving, backup files and the wake lock.
- `src/sw.js` is the service worker. The build fills in its file list, in `vite.config.ts`.
