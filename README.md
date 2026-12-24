# Palm Queue

A virtual line for palm readings at an in-person event. Guests scan a QR code, type their name and watch their place in line on their own phone. The palm reader runs the line from a screen that only opens with a private link.

Live at: https://danilpalma.com/palm-queue/

## For guests

1. Scan the QR code (or open the link), type a name, tap **Join the line**. No account needed.
2. The page shows your place ("#3 in line, about 20 min") and updates by itself. Your spot is saved on that phone and browser, so you can close the page and come back.
3. At #2 and #1 a "You're nearly up" card appears. When the reader calls you, the screen says "It's your turn!" (and vibrates on Android).
4. A small "Bring a friend" QR lets someone in line sign a friend up.

Other guests never see anyone's name.

## For the reader

- Open the private reader link. There is no PIN: anyone who has the link can run the line, so share it only with the reader. Its secret key is stored in the Firebase console under `secrets/reader` (`linkKey`). The link is `https://danilpalma.com/palm-queue/#/reader/<linkKey>`.
- A tooltip tour explains every control on first unlock; **How it works** replays it.
- **Next** finishes the current reading and calls the next person. **Call** takes someone out of order (anyone skipped keeps their place). **Done**, **Remove** (no-shows), and arrows to move people.
- **Add names** for people without a phone, or to copy a paper list: choose **Front** for people who were waiting before the page opened. Up to 40 at a time. If the connection drops part way, the names not yet saved stay in the box; tap **Add** again.
- **New sign-ups** toggle pauses joining; people in line keep their place.
- **Show QR for the table** opens a full screen QR that keeps the screen awake.
- **Lock** removes this device's access and leaves the reader page. Opening the private link again unlocks it. To lock out every reader device at once, delete the documents in `readerSessions` in the Firebase console. To make the old link stop working, change `linkKey` in `secrets/reader`, then use the new link.

A 9:16 share image of the QR is in [`docs/palm-queue-qr-9x16.png`](docs/palm-queue-qr-9x16.png).

## Privacy and safety

- Guests sign in invisibly (Firebase anonymous sign-in). No emails, no accounts, no analytics.
- Security rules ([`firestore.rules`](firestore.rules)) make sure guests can only see the length of the line, never names; only the reader sees names. Every change to a person's place is all-or-nothing, so nobody can lose or duplicate a place, and no "ghost" places can be created. Rules are tested with 94 automated tests.
- One spot per phone and browser, and the same name cannot be in line twice (ignoring capitals and spaces). Blocking by IP address is not possible on this free setup (the site never sees IP addresses) and would block everyone sharing the venue Wi-Fi.

## Firebase setup (already done)

Project `tarot-queue-2719f` on the free Spark plan: Anonymous sign-in on, authorized domains `danilpalma.com` and `whathebronte.github.io`, Firestore in `asia-southeast1`, rules from [`firestore.rules`](firestore.rules) published, and `secrets/reader` created by hand. **If `firestore.rules` changes, paste it into Firestore Database > Rules and Publish again.**

## Publishing

Every change merged into `main` is tested (lint, unit tests, security rules tests) and published to GitHub Pages automatically (Actions tab, about 3 minutes). If a check fails, nothing is published.

## Patching during a live event

The website and the queue are separate: the queue lives in Firebase, the website is static files on GitHub Pages. Publishing a new version never reads, resets or deletes the queue.

- Guests and the reader keep the version they have open until they reload; after a reload they get the new version and keep their spot (it is tied to the sign-in saved on their phone for danilpalma.com, which an update does not touch).
- Every publish is gated by lint, unit tests, the security rules tests and a build. If anything fails, nothing is published and the live site stays as it was.
- Rollback: revert the commit on `main` (or re-run the previous successful "Test and publish" run in the Actions tab). About 3 minutes; the queue is unaffected.

Checklist for any mid-event patch:

1. Screens and wording only. Never change the shape of `entries`, `tickets`, `names` or `settings`, so old and new versions can run side by side.
2. No security rules changes during the event. If one is ever unavoidable, it may only allow more (never refuse something the current version does), and it only takes effect when pasted into the Firebase console.
3. Run `node tests/e2e.mjs` against the emulators first, then merge to `main`.
4. A page someone has not opened yet (for example the reader's QR page) may show "This page could not load" right after a publish; Reload fixes it and nobody loses their place.

## What it costs

Nothing for an event of this size. Firebase Spark (free) allows 50,000 reads and 20,000 writes per day; GitHub Pages is free.

## Running it on a computer (for developers)

Needs Node.js 24 and Java 21 (for the Firebase emulator).

```bash
npm install
npm run emulators            # terminal 1: a pretend Firebase, never real data
npx ng serve --port 4300     # terminal 2: then open http://localhost:4300
npm run lint
npm test                     # queue maths and helpers
npm run test:rules           # security rules, against the emulator
node tests/e2e.mjs           # full browser test (needs both terminals running)
node tests/stress.mjs        # break-it tests: bursts, races, offline, two readers
node tests/add-names.mjs     # long lists of names, and losing the connection half way
```

## Data shapes

| Path | Holds | Who can read |
|---|---|---|
| `entries/{uid}` | name, ticketId, joinedAt, status (waiting, serving, done) | that guest, the reader |
| `tickets/{id}` | joinedAt only (one per person waiting) | everyone on the page, to count the line |
| `names/{nameKey}` | which guest holds a name | nobody |
| `readerSessions/{uid}` | an unlocked reader device | that device |
| `secrets/reader` | linkKey | nobody |
| `settings/queue` | open, minutesPerReading | everyone on the page |
