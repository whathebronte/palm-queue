// Adds long lists of names in a real browser, against the local Firebase emulator (never real data).
// Needs, in other terminals: `npm run emulators` and `npx ng serve --port 4300`.
// Run: node tests/add-names.mjs   (it clears the emulator first, so do not run it beside e2e.mjs)
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
// Playwright is installed globally on the test machine (not a project dependency).
const { chromium } = createRequire(import.meta.url)('playwright');

const APP = process.env.APP_URL ?? 'http://localhost:4300/';
const LINK_KEY = 'e2elinkkey1234567890abcdef';
const DB = 'projects/demo-tarot-queue/databases/(default)/documents';
const list = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${String(i + 1).padStart(2, '0')}`);

await fetch(`http://127.0.0.1:8080/emulator/v1/${DB}`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:8080/v1/${DB}/secrets/reader`, {
  method: 'PATCH',
  headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { linkKey: { stringValue: LINK_KEY } } }),
});

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://gc.zgo.at/**', (r) => r.fulfill({ contentType: 'text/javascript', body: '' })); // no visit counts from tests
  const page = await ctx.newPage();
  await page.goto(`${APP}#/reader/${LINK_KEY}`);
  await page.getByText('Now reading').first().waitFor();
  const skip = page.getByRole('button', { name: /skip/i });
  if (await skip.waitFor({ timeout: 4000 }).then(() => true, () => false)) await skip.click();

  const box = page.getByLabel('One name per line');
  const addButton = page.getByRole('button', { name: 'Add', exact: true });
  const rows = async () =>
    (await page.locator('.row .who strong').allTextContents()).map((t) => t.trim());
  const start = async (names, where) => {
    await box.fill(names.join('\n'));
    await page.getByText(where).click();
    await addButton.click();
  };
  const see = (text, timeout = 30000) => page.getByText(text).first().waitFor({ timeout });

  await start(list('End', 9), 'End of the line');
  await see('Added 9 people');
  assert.deepEqual(await rows(), list('End', 9));
  assert.equal(await box.inputValue(), '');
  console.log('PASS 9 names at the end, in order');

  await start(list('Front', 12), 'Front of the line');
  await see('Added 12 people');
  assert.deepEqual(await rows(), [...list('Front', 12), ...list('End', 9)]);
  console.log('PASS 12 names at the front, in order');

  for (const [prefix, where] of [['Late', 'End of the line'], ['Early', 'Front of the line']]) {
    const before = await rows();
    const names = list(prefix, 40);
    await start(names, where);
    await page.waitForFunction((n) => document.querySelectorAll('.row .who strong').length >= n, before.length + 8);
    await ctx.setOffline(true);
    await see('may not be saved yet', 40000);
    const left = (await box.inputValue()).split('\n');
    assert.ok(left.length > 0 && left.length < 40, `some left over: ${left.length}`);
    assert.deepEqual(left, where.startsWith('End') ? names.slice(-left.length) : names.slice(0, left.length));
    await ctx.setOffline(false);
    await page.waitForTimeout(3000);
    await addButton.click();
    await page.getByText(/^\s*Added \d+ (people|person)\.(?!.*may not)/).first().waitFor({ timeout: 40000 });
    const want = where.startsWith('End') ? [...before, ...names] : [...names, ...before];
    assert.deepEqual(await rows(), want);
    console.log(`PASS connection lost while adding 40 (${where}): ${left.length} kept in the box, then added in order`);
  }
  console.log('ALL PASSED');
} finally {
  await browser.close();
}
