// End-to-end test in a real browser, against the local Firebase emulator (never real data).
// Needs, in other terminals: `npm run emulators` and `npx ng serve --port 4300`.
// Run: node tests/e2e.mjs   (screenshots go to SHOTS_DIR if set)
import { createRequire } from 'node:module';
// Playwright is installed globally on the test machine (not a project dependency).
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const APP = process.env.APP_URL ?? 'http://localhost:4300/';
const SHOTS = process.env.SHOTS_DIR ?? '';
const LINK_KEY = 'e2elinkkey1234567890abcdef';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-tarot-queue/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

async function resetDb() {
  await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-tarot-queue/databases/(default)/documents', {
    method: 'DELETE',
  });
  const res = await fetch(`${FS}/secrets/reader`, {
    method: 'PATCH',
    headers: OWNER,
    body: JSON.stringify({
      fields: { linkKey: { stringValue: LINK_KEY } },
    }),
  });
  assert.ok(res.ok, 'seed secrets');
}

const browser = await chromium.launch();
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const people = {};
let step = 0;

async function person(name, opts = phone) {
  const ctx = await browser.newContext(opts);
  await ctx.route('https://gc.zgo.at/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })); // no visit counts from tests
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && console.log(`[${name} console]`, m.text().slice(0, 300)));
  page.on('pageerror', (e) => console.log(`[${name} page error]`, e.message));
  await page.goto(APP);
  people[name] = page;
  return page;
}
async function shot(page, label, fullPage = true) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  step++;
  await page.waitForTimeout(600); // let entrance animations finish
  await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, '0')}-${label}.png`, fullPage });
}
// Walks the whole reader tour. On every step the bubble must sit fully inside the viewport.
async function walkTour(page, label, { shots = false } = {}) {
  const dialog = page.getByRole('dialog', { name: /.+/ });
  await dialog.waitFor({ state: 'visible' });
  for (let i = 1; i <= 8; i++) {
    await see(page, `${i} of 8`);
    await page.waitForTimeout(1100); // smooth scroll and placement settle
    const m = await page.evaluate(() => {
      const b = document.querySelector('[role="dialog"][aria-labelledby="tour-title"]').getBoundingClientRect();
      const doc = document.documentElement;
      return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: doc.clientWidth, h: innerHeight, sw: doc.scrollWidth };
    });
    assert.ok(m.l >= 0 && m.r <= m.w && m.t >= 0 && m.b <= m.h, `${label} step ${i}: bubble outside viewport ${JSON.stringify(m)}`);
    assert.ok(m.sw <= m.w, `${label} step ${i}: page scrolls sideways`);
    if (shots) await shot(page, `tour-step-${i}`, false);
    await page.getByRole('button', { name: i === 8 ? 'Done' : 'Next', exact: true }).click();
  }
  await dialog.waitFor({ state: 'hidden' });
  check(`Tour bubble stays inside the viewport on all 8 steps (${label})`);
}
const see = (page, text, timeout = 15000) =>
  page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout });
async function join(page, name) {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join the line' }).click();
}
async function confirmDialog(page) {
  await page.locator('mat-dialog-actions button').last().click();
}
function check(label) {
  console.log('PASS', label);
}

try {
  await resetDb();

  // Visitors join
  const ann = await person('Ann');
  await see(ann, 'Join the line for a reading');
  await shot(ann, 'visitor-join-empty');
  await join(ann, 'Ann');
  await see(ann, '#1');
  await see(ann, 'Joined as Ann');
  // Bring-a-friend QR shows under the place card and the image loads
  await see(ann, 'Bring a friend');
  const shareOk = await ann
    .locator('app-share-qr img')
    .evaluate((img) => img.complete && img.naturalWidth > 0);
  assert.ok(shareOk, 'share QR image loads');
  await shot(ann, 'visitor-first-in-line');
  check('Ann joins and is #1');

  const ben = await person('Ben');
  await see(ben, '1 person waiting');
  await join(ben, '  Ben   Lee ');
  await see(ben, '#2');
  await see(ben, 'Joined as Ben Lee');
  check('Ben joins as #2 (name tidied)');

  const cara = await person('Cara');
  await join(cara, 'ANN');
  await see(cara, 'name is taken');
  await shot(cara, 'visitor-duplicate-name');
  check('Duplicate name (different capitals) blocked');
  await join(cara, 'Cara');
  await see(cara, '#3');
  await shot(cara, 'visitor-third-in-line');
  check('Cara joins as #3');

  // Same device cannot take a second spot: a reload still shows the same spot
  await cara.reload();
  await see(cara, '#3');
  await see(cara, 'Joined as Cara');
  check('Reload keeps the same spot (same device)');

  // Reader: a wrong link is refused, the right link unlocks by itself
  const reader = await person('Reader');
  await reader.goto(`${APP}#/reader/wrongkeywrongkeywrong`);
  await see(reader, 'This link is not right');
  await shot(reader, 'reader-wrong-link');
  check('Wrong link refused');
  await reader.goto(`${APP}#/reader/${LINK_KEY}`);
  await reader.reload();
  await see(reader, 'Now reading');
  await see(reader, 'Ben Lee');
  // The guide shows right after the first unlock
  await see(reader, 'Reader guide');
  await see(reader, '1 of 8');
  await see(reader, 'Tap this when a reading ends.');
  await reader.getByRole('button', { name: 'Next', exact: true }).click();
  await see(reader, '2 of 8');
  await reader.getByRole('button', { name: 'Back' }).click();
  await see(reader, '1 of 8');
  await reader.keyboard.press('ArrowRight');
  await see(reader, '2 of 8');
  await reader.getByRole('button', { name: 'Skip', exact: true }).click();
  await reader.getByRole('dialog').waitFor({ state: 'hidden' });
  check('Reader unlocks, guide shows once, Skip guide closes it');

  // The guide does not come back after a reload, but How it works reopens it
  await reader.reload();
  await see(reader, 'Now reading');
  assert.equal(await reader.getByText('Reader guide').count(), 0, 'guide must stay hidden');
  await reader.getByRole('button', { name: 'How it works' }).click();
  await see(reader, '1 of 8');
  await walkTour(reader, '390x844', { shots: true });
  check('Guide remembered on this device; How it works reopens it');

  // Credit link on the guest and reader pages
  for (const [who, pg] of [['guest', ann], ['reader', reader]]) {
    const link = pg.getByRole('link', { name: 'danil palma' });
    assert.equal(await link.getAttribute('href'), 'https://danilpalma.com/', `${who} credit link`);
  }
  check('Credit link "danil palma" present on guest and reader pages');

  // Table display QR page
  await reader.getByRole('button', { name: 'Show QR for the table' }).click();
  await see(reader, 'Scan to join the line');
  await see(reader, '3 people waiting');
  await reader.locator('img.qr').waitFor({ state: 'visible' });
  assert.ok(await reader.locator('img.qr').evaluate((i) => i.complete && i.naturalWidth > 0), 'QR image loads');
  assert.equal(await reader.getByRole('link', { name: 'danil palma' }).count(), 0, 'no credit on QR page');
  const noScroll = await reader.evaluate(
    () => document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  assert.ok(noScroll, 'QR page does not scroll');
  await shot(reader, 'qr-open-portrait');
  check('QR page shows image, count and does not scroll');

  const setOpen = async (open) => {
    const res = await fetch(`${FS}/settings/queue`, {
      method: 'PATCH',
      headers: OWNER,
      body: JSON.stringify({ fields: { open: { booleanValue: open }, minutesPerReading: { integerValue: '10' } } }),
    });
    assert.ok(res.ok, 'set settings');
  };
  await setOpen(false);
  await see(reader, 'Sign-ups are paused');
  await shot(reader, 'qr-closed-portrait');
  for (const [w, h, label] of [[844, 390, 'landscape'], [1024, 768, 'tablet']]) {
    await reader.setViewportSize({ width: w, height: h });
    await shot(reader, `qr-closed-${label}`);
  }
  await reader.setViewportSize({ width: 390, height: 844 });
  await setOpen(true);
  await reader.getByText('Sign-ups are paused').waitFor({ state: 'hidden' });
  for (const [w, h, label] of [[844, 390, 'landscape'], [1024, 768, 'tablet']]) {
    await reader.setViewportSize({ width: w, height: h });
    await shot(reader, `qr-open-${label}`);
  }
  await reader.setViewportSize({ width: 390, height: 844 });
  check('Closing sign-ups shows the paused banner on the QR page live');

  await reader.getByRole('button', { name: 'Back to reader' }).click();
  await see(reader, 'Now reading');
  await see(reader, 'Show QR for the table');
  check('Back to reader returns');

  // Reader adds names: two at the front, one at the end, a duplicate skipped
  const addBox = reader.getByLabel('One name per line');
  await addBox.fill('Zed\nYui');
  await reader.getByText('Front of the line').click();
  await shot(reader, 'reader-add-names-front');
  await reader.getByRole('button', { name: 'Add', exact: true }).click();
  await see(reader, 'Added 2 people');
  await see(ann, '#3');
  await see(ben, '#4');
  await see(cara, '#5');
  const rowNames = async () =>
    (await reader.locator('.row .who strong').allTextContents()).map((t) => t.trim());
  assert.deepEqual((await rowNames()).slice(0, 5), ['Zed', 'Yui', 'Ann', 'Ben Lee', 'Cara']);
  assert.ok((await reader.getByText('Added by you').count()) >= 2, 'manual tags');
  await shot(reader, 'reader-after-add-front');
  await shot(ann, 'visitor-moved-down');
  check('Two names added to the front; visitors move down');

  await addBox.fill('Walt');
  await reader.getByText('End of the line').click();
  await reader.getByRole('button', { name: 'Add', exact: true }).click();
  await see(reader, 'Added 1 person');
  assert.equal((await rowNames()).at(-1), 'Walt');
  await addBox.fill('  ann  \nWalt\nNew Person');
  await reader.getByRole('button', { name: 'Add', exact: true }).click();
  await see(reader, 'Added 1 person');
  await see(reader, 'Skipped');
  await see(reader, 'already in line');
  assert.equal((await rowNames()).at(-1), 'New Person');
  await shot(reader, 'reader-add-result-skipped');
  check('Added at the end; duplicates skipped');

  // Move Ann up and down; her phone updates live
  await reader.getByRole('button', { name: 'Move Ann up' }).click();
  await see(ann, '#2');
  assert.deepEqual((await rowNames()).slice(0, 3), ['Zed', 'Ann', 'Yui']);
  await reader.getByRole('button', { name: 'Move Ann down' }).click();
  await see(ann, '#3');
  await reader.getByRole('button', { name: 'Move Ann down' }).click();
  await see(ann, '#4');
  assert.equal(await see(ben, '#3').then(() => true), true);
  await reader.getByRole('button', { name: 'Move Ann up' }).click();
  await see(ann, '#3');
  assert.ok(await reader.getByRole('button', { name: 'Move Zed up' }).isDisabled(), 'top arrow disabled');
  check('Move up and down update the visitor live');

  // Take the added people back out so the rest of the flow starts from Ann, Ben, Cara
  for (const who of ['Zed', 'Yui', 'Walt', 'New Person']) {
    await reader.locator('.row', { hasText: who }).getByRole('button', { name: 'Remove' }).click();
    await confirmDialog(reader);
    await reader.locator('.row', { hasText: who }).waitFor({ state: 'detached' });
  }
  await see(ann, '#1');
  await shot(reader, 'reader-three-waiting-again');
  check('Added people removed; Ann is #1 again');

  await see(reader, 'Now reading');
  check('Reader sees the line');

  // Visitors never see other names
  assert.equal(await ben.getByText('Ann').count(), 0, 'Ben must not see Ann');
  assert.equal(await cara.getByText('Ben Lee').count(), 0, 'Cara must not see Ben');
  check('Visitors cannot see other names');

  // Next person: Ann called
  // Wait for any save still in flight to finish before checking the button is usable.
  await reader.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Next: Ann') && !b.disabled), null, { timeout: 15000 });
  await reader.getByRole('button', { name: 'Next: Ann' }).click();
  await see(ann, "It's your turn");
  await see(ben, '#1');
  await see(ben, 'nearly up');
  await see(cara, '#2');
  await shot(ann, 'visitor-your-turn');
  await shot(ben, 'visitor-nearly-up');
  await shot(reader, 'reader-one-reading');
  check('Next: Ann called, Ben #1 nearly up, Cara #2');

  // Skip ahead: call Cara
  const caraRow = reader.locator('.row', { hasText: 'Cara' });
  await caraRow.getByRole('button', { name: 'Call' }).click();
  await see(cara, "It's your turn");
  await see(ben, '#1');
  check('Reader calls Cara ahead of Ben');

  // Next: finishes Ann and Cara, calls Ben
  await reader.getByRole('button', { name: 'Next: Ben' }).click();
  await see(ben, "It's your turn");
  await see(ann, 'Thanks for coming');
  await see(cara, 'Thanks for coming');
  await shot(ann, 'visitor-done');
  check('Next: Ann and Cara done, Ben called');

  // Close the line
  await reader.locator('mat-slide-toggle').click();
  await shot(reader, 'reader-signups-closed');
  const dee = await person('Dee');
  await see(dee, 'Sign-ups are paused');
  await shot(dee, 'visitor-line-closed');
  await ann.getByRole('button', { name: 'Join again' }).click();
  await see(ann, 'Sign-ups are paused');
  check('Closed line blocks new sign-ups and rejoining');

  // Reopen, Ann rejoins at the back with the same name
  await reader.locator('mat-slide-toggle').click();
  await see(dee, 'Join the line for a reading');
  check('Reopened line shows join form again (live)');
  await ann.reload();
  await see(ann, 'Thanks for coming');
  await ann.getByRole('button', { name: 'Join again' }).click();
  assert.equal(await ann.getByLabel('Your name').inputValue(), 'Ann', 'name prefilled');
  await ann.getByRole('button', { name: 'Join the line' }).click();
  await see(ann, '#1');
  await join(dee, 'Dee');
  await see(dee, '#2');
  check('Ann rejoins with the same name, Dee joins behind');

  // Remove a no-show
  const annRow = reader.locator('.row', { hasText: 'Ann' });
  await annRow.getByRole('button', { name: 'Remove' }).click();
  await confirmDialog(reader);
  await see(ann, 'Join the line for a reading');
  await see(ann, 'The reader took you off the line');
  await see(dee, '#1');
  check('Reader removes Ann; Dee moves to #1');

  // Leave the line
  await dee.getByRole('button', { name: 'Leave the line' }).click();
  await confirmDialog(dee);
  await see(dee, 'Join the line for a reading');
  await dee.waitForTimeout(800);
  assert.equal(await dee.getByText('took you off the line').count(), 0, 'no removed message after leaving');
  check('Dee leaves the line, and sees no removed message');

  // Ben (being read) reloads and still sees his turn
  await ben.reload();
  await see(ben, "It's your turn");
  check('Reload while being read keeps "your turn"');

  // Finish Ben with nobody waiting
  await reader.getByRole('button', { name: 'Finish current reading' }).click();
  await see(ben, 'Thanks for coming');
  await see(reader, 'Nobody is waiting');
  assert.ok(await reader.getByRole('button', { name: 'Next person' }).isDisabled(), 'Next disabled when idle');
  await shot(reader, 'reader-empty');
  check('Reader finishes the last reading');

  // Reader reload stays unlocked, then lock
  await reader.reload();
  await see(reader, 'Now reading');
  const secondTab = await reader.context().newPage();
  await secondTab.goto(`${APP}#/reader/${LINK_KEY}`);
  await see(secondTab, 'Now reading');
  await reader.bringToFront();
  await reader.getByRole('button', { name: 'Lock', exact: true }).click();
  await confirmDialog(reader);
  await see(reader, 'Join the line for a reading');
  await reader.reload();
  await see(reader, 'Join the line for a reading');
  await secondTab.bringToFront();
  await see(secondTab, 'Join the line for a reading');
  await secondTab.waitForTimeout(1500);
  const sessions = await (await fetch(`${FS}/readerSessions`, { headers: OWNER })).json();
  assert.equal(sessions.documents?.length ?? 0, 0, 'no tab unlocks the device again');
  await secondTab.close();
  check('Reader stays unlocked after reload, then Lock leaves the reader page in every tab');

  // Desktop screenshots for the review
  const desk = { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 };
  const d1 = await person('Desk visitor', desk);
  await see(d1, 'Join the line for a reading');
  await join(d1, 'Desmond');
  await see(d1, '#1');
  await shot(d1, 'desktop-visitor');
  const d2 = await person('Desk reader', desk);
  await d2.goto(`${APP}#/reader/${LINK_KEY}`);
  await d2.reload();
  await see(d2, 'Desmond');
  await shot(d2, 'desktop-reader-guide', false);
  await walkTour(d2, '1280x900');
  const small = await person('Small reader', { viewport: { width: 375, height: 667 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await small.goto(`${APP}#/reader/${LINK_KEY}`);
  await small.reload();
  await see(small, 'Desmond');
  await walkTour(small, '375x667', { shots: true });
  await shot(d2, 'desktop-reader');
  check('Desktop views');

  console.log('\nALL E2E CHECKS PASSED');
} catch (e) {
  console.error('\nE2E FAILED:', e.message);
  for (const [name, page] of Object.entries(people)) {
    try {
      await page.screenshot({ path: `${SHOTS || '.'}/fail-${name.replace(/\s/g, '_')}.png`, fullPage: true });
    } catch {}
  }
  process.exitCode = 1;
} finally {
  await browser.close();
}
