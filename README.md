# Badminton doubles tournament

Runs a one-day doubles tournament from a phone: the draw, the schedule, live scoring, the standings and the knockouts. Several phones can score at once and see each other's scores live, or sync by scanning each other without a connection. Everyone else can watch along with one link, and a passcode decides who keeps score. It opens and works without a connection after the first visit, and every phone keeps its own copy of everything.

## Run it

Needs Node 22.19 or later.

- `npm install`, once
- `npm run dev` to work on it. The service worker is off here.
- `npm run server` runs the backend for live scores on this computer, with its own SQLite file. The app uses it when opened on `localhost`.
- `npm test` for the unit tests
- `npx playwright install chromium`, once, then `npm run test:e2e`. It builds the app, starts a backend with an empty database, and plays whole tournaments. One is on a single phone offline, one shares files between two phones, and one is live while a phone loses its connection. Another scans a QR code with a video as the camera, and one publishes a new version while the app is open. Stop `npm run server` first.
- `npm run build` writes the site to `dist`

## Put it online

The site has to be online for the first visit of each phone. After that no phone needs it.

**GitHub Pages.** Push this folder to the `main` branch of a GitHub repo. Under Settings, Pages, pick GitHub Actions as the source. Every push to `main` then runs the tests and publishes, as set in `.github/workflows/pages.yml`. On a free account the repo has to be public. It holds only code, never scores or names.

**Any other static host.** Run `npm run build` and upload the `dist` folder, for example on https://app.netlify.com/drop.

Keep the same address once people use it. Scores belong to the address, so a new one starts empty. Export a backup first if you have to move.

## The backend for live scores

It runs on Cloudflare, on the free plan, and is separate from the site. It needs `npx wrangler login` once. After a change in `server`, put it online before the site, in this order:

1. `npx wrangler d1 migrations apply badminton-live --remote -c server/wrangler.jsonc`
2. `npx wrangler deploy -c server/wrangler.jsonc`

Opened in a browser, its address shows `{"running":true}`.

The app takes the address from `.env.production`. Without one, the app works the same and hides live scores.

To run it in another Cloudflare account:

1. `npx wrangler d1 create badminton-live`, then put the id it prints in `server/wrangler.jsonc` as `database_id`.
2. `npx wrangler d1 migrations apply badminton-live --remote -c server/wrangler.jsonc`
3. `npx wrangler deploy -c server/wrangler.jsonc`, then put the address it prints in `.env.production` and publish the app again. A new address can take a few minutes to work.

The backend keeps a tournament for 30 days after its last change, and takes 50 new ones a day. The free plan allows 100,000 requests a day, enough for about 60 people who watch for 3 hours.

## Partners

Setup asks for the partners first:

- **Fixed:** enter the pairs that play together. The draw makes the groups.
- **Random:** enter the players, 8 to 24 of them. The draw gives everyone a partner, then makes the groups. The pairs stay together for the whole tournament. Draw again draws the partners again too, and asks first.

To enter a list quickly, type a name and press Tab or Enter for the next one. Shift and Tab goes back.

After a random draw, the pairs can still change, for example to even out the skills. Open Pairs in Setup, tap Change pairs, then tap two players to swap them. To move a whole pair to the other group, swap both of its players. The groups, the times and the results stay with the pair's place, so new partners take over a result that's already there.

A player who can't come can be replaced too. Change the name under Pairs in Setup.

## Scoring a match

Tap a side to give it a point. Two icons at the top make the screen match the court in front of you:

- The rotate icon turns the court between landscape, with the net down the middle, and upright. It works with the phone's own rotation locked, and the phone remembers the choice.
- The arrows swap which pair is on which side.

Each court moves to its next match as soon as its own is finished. The times are the plan, so they stay the same when a match runs short or long.

## When a team isn't ready

Whoever keeps score decides. A match on court that hasn't started has two buttons, and the menu of every match has the same two:

- **Delay** plays another match first. The app lists the ones whose teams are both free, and suggests the soonest one without the teams that wait. The match that waits takes a later time and court, and every live phone gets the new order. If no court is free for it later, the day gets one more time slot, and the app says so before you confirm.
- **Default a team** gives the match to the other team. It works at any point: before the match, in the middle of it, or afterwards to correct a mistake. The team that stops keeps its points and the other one gets the rest, so 15–12 becomes 15–21. Before the start it's 0–21.

When no other match can go first, Delay says so and offers the default. That happens near the end of the groups, and in the knockouts on two courts. On one court, the semifinals can trade places, and so can the 3rd place match and the final.

A default counts for one match. The team's other results stay, and its next match needs a default of its own. The BWF is stricter in group play: there, all results of a team that can't finish its group matches are deleted.

Without a connection, only the phone that delays a match has the new order. The others can make the same change, or open the match from the list. The scores fit together either way.

## Live scores

1. One person taps New tournament, makes the draw, then opens Live scores in Setup and taps Go live. The app suggests a passcode, which can be changed to any 4 to 8 digits.
2. Share the link with everyone, for example in the group chat. It opens the scores, and nothing can be changed there.
3. Whoever keeps score taps Keep score and enters the passcode once. That needs a connection, and scoring afterwards doesn't.

In an app on the iPhone home screen, tap Join a tournament and type the code, or paste the link. A link opens in Safari there, which keeps its own scores.

A change shows on the other phones within about 5 seconds, and within about 10 for people who watch. Next to the title it says Live or Offline. Offline, a phone scores as usual and sends everything once it has a connection.

One phone scores a match at a time. The other phones that keep score can take over. When two phones without a connection scored the same match, the app asks which score is right.

Everyone who keeps score can also change the setup and the passcode, which Setup shows under Live scores. A new passcode doesn't stop phones that already keep score. After 10 wrong tries nobody can enter the passcode for 10 minutes, or until someone who keeps score changes it. The backend checks all of this, so a phone that only watches can't get around it.

## Syncing without a connection

Every phone needs the same draw first. One person makes it, and the others join live or import that phone's file. Nobody else makes a draw, because scores from another draw can't be added.

1. On the phone that has new scores, open the menu at the top of Matches and tap Sync with a nearby phone. It shows a QR code.
2. On the other phone, open the same screen, tap Scan the other phone and point the camera at the code.
3. Do it the other way round when the app says so. Then both have every score.

A phone that can't scan has other ways, under Can't scan? on that screen and in the same menu:

- Add a finished match, to type the result in.
- Share scores and Import scores, to send a file, for example with AirDrop or Quick Share.
- The phone's own camera app can read the code too. It opens the scores in the browser, so it helps only when the app is used there and not from the home screen.

Syncing and importing add scores and never delete one, and doing it twice is fine. When two phones have a different score for a match, the app asks which one is right. Names and times stay as they are on the phone that takes the scores in. After Change pairs, make the same change on the other phone first, or it refuses the scores. Live phones get the new pairs by themselves.

A match is recognised by its draw and its two pairs. The court isn't part of that, because a match can move to another court.

## Before the day

1. Open the site on every phone that keeps scores, and add it to the home screen.
2. Open it from the home screen and wait for "Ready to use without a connection." at the bottom of Setup. On an iPhone the home screen app has its own storage, so enter the names or import the file there and not in Safari.
3. Turn on airplane mode and open it once more to be sure.

With a connection, the app brings itself up to date when it's opened. It never changes while someone uses it.

## Rules worth knowing

- Two groups send their top 2 to the semifinals. One group sends its top 4: 1st v 4th and 2nd v 3rd.
- With three or more pairs level on wins, point difference and points scored both count before head-to-head.
- With one court, the 3rd place match is played just before the final, unless it's delayed.
- A stage locks once the next one has a point. Clearing that later score opens it again.
- Changing the number of courts keeps the scores and plans the group matches again, so earlier delays are gone.
- Points to win and the change of ends are fixed while that stage has scores. Names, times and breaks can always change.

## Where things are

- `src/core` holds the tournament logic as pure functions, with no access to the page or storage.
- `src/ui` holds the screens, saving, live scores, QR codes, backup files and the wake lock.
- `server` holds the backend. It keeps one copy of each tournament and a version number, and `src/core/live.ts` combines what the phones changed.
- `src/core/compact.ts` packs the scores for a QR code. A phone with an older app can't read a changed format, so raise its version with it.
- `src/sw.js` is the service worker. The build fills in its file list, in `vite.config.ts`. `src/ui/offline.ts` decides when a new version shows.
