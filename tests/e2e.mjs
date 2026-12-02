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
const PIN = '246810';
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
      fields: { linkKey: { stringValue: LINK_KEY }, pin: { stringValue: PIN } },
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
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${name} page error]`, e.message));
  await page.goto(APP);
  people[name] = page;
  return page;
}
async function shot(page, label) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  step++;
  await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, '0')}-${label}.png`, fullPage: true });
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
  await see(cara, 'already in line');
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

  // Reader: wrong link, wrong PIN, right PIN
  const reader = await person('Reader');
  await reader.goto(`${APP}#/reader/wrongkeywrongkeywrong`);
  await reader.getByLabel('PIN').fill(PIN);
  await reader.getByRole('button', { name: 'Unlock' }).click();
  await see(reader, 'not right');
  check('Wrong link refused even with right PIN');
  await reader.goto(`${APP}#/reader/${LINK_KEY}`);
  await reader.reload();
  await reader.getByLabel('PIN').fill('000000');
  await reader.getByRole('button', { name: 'Unlock' }).click();
  await see(reader, 'not right');
  await shot(reader, 'reader-wrong-pin');
  check('Wrong PIN refused');
  await reader.getByLabel('PIN').fill(PIN);
  await reader.getByRole('button', { name: 'Unlock' }).click();
  await see(reader, 'Now reading');
  await see(reader, 'Ben Lee');
  await shot(reader, 'reader-three-waiting');
  check('Reader unlocks and sees the line');

  // Visitors never see other names
  assert.equal(await ben.getByText('Ann').count(), 0, 'Ben must not see Ann');
  assert.equal(await cara.getByText('Ben Lee').count(), 0, 'Cara must not see Ben');
  check('Visitors cannot see other names');

  // Next person: Ann called
  await reader.getByRole('button', { name: /Next person/ }).click();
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
  await reader.getByRole('button', { name: /Next person/ }).click();
  await see(ben, "It's your turn");
  await see(ann, 'Thanks for coming');
  await see(cara, 'Thanks for coming');
  await shot(ann, 'visitor-done');
  check('Next: Ann and Cara done, Ben called');

  // Close the line
  await reader.locator('mat-slide-toggle').click();
  const saveBtn = reader.getByRole('button', { name: 'Save settings' });
  if (await saveBtn.count()) await saveBtn.click();
  const dee = await person('Dee');
  await see(dee, 'closed');
  await shot(dee, 'visitor-line-closed');
  await ann.getByRole('button', { name: 'Join again' }).click();
  await see(ann, 'closed');
  check('Closed line blocks new sign-ups and rejoining');

  // Reopen, Ann rejoins at the back with the same name
  await reader.locator('mat-slide-toggle').click();
  if (await saveBtn.count()) await saveBtn.click();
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
  await see(dee, '#1');
  check('Reader removes Ann; Dee moves to #1');

  // Leave the line
  await dee.getByRole('button', { name: 'Leave the line' }).click();
  await confirmDialog(dee);
  await see(dee, 'Join the line for a reading');
  check('Dee leaves the line');

  // Ben (being read) reloads and still sees his turn
  await ben.reload();
  await see(ben, "It's your turn");
  check('Reload while being read keeps "your turn"');

  // Finish Ben with nobody waiting
  await reader.getByRole('button', { name: /Finish|Next/ }).click();
  await see(ben, 'Thanks for coming');
  await see(reader, 'Nobody is waiting');
  await shot(reader, 'reader-empty');
  check('Reader finishes the last reading');

  // Reader reload stays unlocked, then lock
  await reader.reload();
  await see(reader, 'Now reading');
  await reader.getByRole('button', { name: 'Lock this device' }).click();
  await confirmDialog(reader);
  await see(reader, 'Enter your 6 digit PIN');
  check('Reader stays unlocked after reload, then locks');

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
  await d2.getByLabel('PIN').fill(PIN);
  await d2.getByRole('button', { name: 'Unlock' }).click();
  await see(d2, 'Desmond');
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
