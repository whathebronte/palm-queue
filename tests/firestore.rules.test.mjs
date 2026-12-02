// Security rules tests for the tarot queue. Run with: npm run test:rules
// They run against the local Firebase emulator, never the real database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

let env;
const anon = (uid) =>
  env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const nobody = () => env.unauthenticatedContext().firestore();

const LINK_KEY = 'testlinkkey1234567890';
const PIN = '123456';

// Same tidy-up as cleanName / nameKeyOf in src/app/models/queue.model.ts.
const cleanName = (n) => n.replace(/\s+/g, ' ').trim();
const nameKeyOf = (n) => n.toLowerCase().replace(/\s+/g, ' ').trim();
const newTicketId = () => randomBytes(10).toString('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-tarot-queue',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'secrets/reader'), { linkKey: LINK_KEY, pin: PIN });
  });
});

// ---------- helpers: writes exactly as in the spec ("Exact writes") ----------

/** join(name) as one batch. Options let tests break one piece at a time. */
function join(db, uid, name, o = {}) {
  const clean = cleanName(name);
  const key = o.key ?? nameKeyOf(clean);
  const ticketId = o.ticketId ?? newTicketId();
  const batch = writeBatch(db);
  batch.set(doc(db, 'entries', o.entryUid ?? uid), {
    name: clean,
    nameKey: key,
    ticketId,
    joinedAt: serverTimestamp(),
    status: 'waiting',
    ...(o.entry ?? {}),
  });
  if (!o.noTicket) batch.set(doc(db, 'tickets', ticketId), o.ticket ?? { joinedAt: serverTimestamp() });
  if (!o.noName) batch.set(doc(db, 'names', key), { uid });
  return batch.commit().then(() => ({ ticketId, key }));
}

/** leave() for a person with the given status. */
function leave(db, uid, e, status) {
  const batch = writeBatch(db);
  if (status === 'waiting') batch.delete(doc(db, 'tickets', e.ticketId));
  if (status !== 'done') batch.delete(doc(db, 'names', e.nameKey));
  batch.delete(doc(db, 'entries', uid));
  return batch.commit();
}

const addCall = (batch, db, e) => {
  batch.delete(doc(db, 'tickets', e.ticketId));
  batch.update(doc(db, 'entries', e.uid), { status: 'serving', calledAt: serverTimestamp() });
};
const addFinish = (batch, db, e) => {
  batch.update(doc(db, 'entries', e.uid), { status: 'done', doneAt: serverTimestamp() });
  batch.delete(doc(db, 'names', e.nameKey));
};
const addRemove = (batch, db, e, status) => {
  if (status === 'waiting') batch.delete(doc(db, 'tickets', e.ticketId));
  if (status !== 'done') batch.delete(doc(db, 'names', e.nameKey));
  batch.delete(doc(db, 'entries', e.uid));
};
const callBatch = (db, e) => { const b = writeBatch(db); addCall(b, db, e); return b.commit(); };
const finishBatch = (db, e) => { const b = writeBatch(db); addFinish(b, db, e); return b.commit(); };
function nextBatch(db, servingList, firstWaiting) {
  const b = writeBatch(db);
  for (const s of servingList) addFinish(b, db, s);
  if (firstWaiting) addCall(b, db, firstWaiting);
  return b.commit();
}
const saveSettings = (db, s) => setDoc(doc(db, 'settings/queue'), s);

/** Seed a person directly (rules off). status: waiting | serving | done. */
async function seed(uid, name, status = 'waiting', joinedMs = 1000) {
  const clean = cleanName(name);
  const e = { uid, name: clean, nameKey: nameKeyOf(clean), ticketId: newTicketId() };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const data = {
      name: e.name, nameKey: e.nameKey, ticketId: e.ticketId,
      joinedAt: Timestamp.fromMillis(joinedMs), status,
    };
    if (status === 'serving') data.calledAt = Timestamp.fromMillis(joinedMs + 1);
    if (status === 'done') { data.calledAt = Timestamp.fromMillis(joinedMs + 1); data.doneAt = Timestamp.fromMillis(joinedMs + 2); }
    await setDoc(doc(db, 'entries', uid), data);
    if (status === 'waiting') await setDoc(doc(db, 'tickets', e.ticketId), { joinedAt: Timestamp.fromMillis(joinedMs) });
    if (status !== 'done') await setDoc(doc(db, 'names', e.nameKey), { uid });
  });
  return e;
}
/** Make a uid a reader without going through unlock (rules off). */
async function seedReader(uid = 'reader') {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'readerSessions', uid), {
      linkKey: LINK_KEY, createdAt: Timestamp.now(),
    });
  });
  return anon(uid);
}
const seedSettings = (s) =>
  env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'settings/queue'), s));
const unlock = (db, uid, linkKey = LINK_KEY) =>
  setDoc(doc(db, 'readerSessions', uid), { linkKey, createdAt: serverTimestamp() });

// ---------- 1. signed out ----------

test('1a. signed-out users cannot list tickets', async () => {
  await seed('a', 'Ann');
  await assertFails(getDocs(collection(nobody(), 'tickets')));
});
test('1b. signed-out users cannot get settings', async () => {
  await seedSettings({ open: true, minutesPerReading: 10 });
  await assertFails(getDoc(doc(nobody(), 'settings/queue')));
});
test('1c. signed-out users cannot join', async () => {
  await assertFails(join(nobody(), 'ghost', 'Ghost'));
});
test('1d. signed-out users cannot write settings, read entries or secrets', async () => {
  await seed('a', 'Ann');
  await assertFails(saveSettings(nobody(), { open: false, minutesPerReading: 5 }));
  await assertFails(getDoc(doc(nobody(), 'entries/a')));
  await assertFails(getDoc(doc(nobody(), 'secrets/reader')));
});

// ---------- 2. joining ----------

test('2a. anonymous visitor can join when there is no settings doc (open by default)', async () => {
  await assertSucceeds(join(anon('u1'), 'u1', 'Ann'));
});
test('2b. anonymous visitor can join with settings open:true', async () => {
  await seedSettings({ open: true, minutesPerReading: 10 });
  await assertSucceeds(join(anon('u1'), 'u1', 'Ann'));
});
test('2c. joined data is saved as expected (name tidied, status waiting)', async () => {
  const db = anon('u1');
  await assertSucceeds(join(db, 'u1', '  Ann   Lee '));
  const snap = await assertSucceeds(getDoc(doc(db, 'entries/u1')));
  const d = snap.data();
  if (d.name !== 'Ann Lee' || d.nameKey !== 'ann lee' || d.status !== 'waiting') {
    throw new Error('unexpected entry ' + JSON.stringify(d));
  }
});

// ---------- 3. closed ----------

test('3a. join is refused when settings open=false', async () => {
  await seedSettings({ open: false, minutesPerReading: 10 });
  await assertFails(join(anon('u1'), 'u1', 'Ann'));
});
test('3b. rejoin after done is also refused when closed', async () => {
  const e = await seed('u1', 'Ann', 'done');
  await seedSettings({ open: false, minutesPerReading: 10 });
  await assertFails(join(anon('u1'), 'u1', 'Ann'));
  void e;
});
test('3c. leaving still works when closed', async () => {
  const e = await seed('u1', 'Ann', 'waiting');
  await seedSettings({ open: false, minutesPerReading: 10 });
  await assertSucceeds(leave(anon('u1'), 'u1', e, 'waiting'));
});

// ---------- 4. same name ----------

test('4a. second user joining with the same nameKey fails', async () => {
  await assertSucceeds(join(anon('u1'), 'u1', 'Ann'));
  await assertFails(join(anon('u2'), 'u2', 'Ann'));
});
test('4b. same name with different capitals and spaces fails (same key)', async () => {
  await assertSucceeds(join(anon('u1'), 'u1', 'Ann Lee'));
  await assertFails(join(anon('u2'), 'u2', '  ANN   lee '));
});
test('4c. a different name works', async () => {
  await assertSucceeds(join(anon('u1'), 'u1', 'Ann'));
  await assertSucceeds(join(anon('u2'), 'u2', 'Bob'));
});

// ---------- 5. join abuse ----------

test('5a. cannot join twice while waiting (new ticket, different name)', async () => {
  const db = anon('u1');
  await assertSucceeds(join(db, 'u1', 'Ann'));
  await assertFails(join(db, 'u1', 'Annie'));
});
test('5b. cannot create a ticket alone', async () => {
  const db = anon('u1');
  await assertFails(setDoc(doc(db, 'tickets', newTicketId()), { joinedAt: serverTimestamp() }));
});
test('5c. cannot create a name claim alone', async () => {
  const db = anon('u1');
  await assertFails(setDoc(doc(db, 'names/ann'), { uid: 'u1' }));
});
test('5d. cannot create an entry without a ticket', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { noTicket: true }));
});
test('5e. cannot create an entry without a name claim', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { noName: true }));
});
test('5f. cannot write an entry for another uid', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { entryUid: 'u2' }));
});
test('5g. cannot join with status serving', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { entry: { status: 'serving' } }));
});
test('5h. cannot join with status done', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { entry: { status: 'done' } }));
});
test('5i. cannot add extra fields to the entry', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { entry: { calledAt: serverTimestamp() } }));
  await assertFails(join(anon('u2'), 'u2', 'Bob', { entry: { admin: true } }));
});
test('5j. cannot add extra fields to the ticket', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { ticket: { joinedAt: serverTimestamp(), name: 'Ann' } }));
});
test('5k. cannot add extra fields to the name claim', async () => {
  const db = anon('u1');
  const ticketId = newTicketId();
  const b = writeBatch(db);
  b.set(doc(db, 'entries/u1'), { name: 'Ann', nameKey: 'ann', ticketId, joinedAt: serverTimestamp(), status: 'waiting' });
  b.set(doc(db, 'tickets', ticketId), { joinedAt: serverTimestamp() });
  b.set(doc(db, 'names/ann'), { uid: 'u1', extra: 1 });
  await assertFails(b.commit());
});
test('5l. name of 41 characters fails, 40 works', async () => {
  await assertFails(join(anon('u1'), 'u1', 'x'.repeat(41)));
  await assertSucceeds(join(anon('u2'), 'u2', 'y'.repeat(40)));
});
test('5m. empty name fails (even with a plausible key)', async () => {
  await assertFails(join(anon('u1'), 'u1', '', { key: 'x' }));
});
test('5n. whitespace-only name fails (even with a plausible key)', async () => {
  await assertFails(join(anon('u1'), 'u1', '   ', { key: 'x' }));
  // join() cleans names, so also write the raw spaces
  const db = anon('u2');
  const ticketId = newTicketId();
  const b = writeBatch(db);
  b.set(doc(db, 'entries/u2'), { name: '   ', nameKey: 'x', ticketId, joinedAt: serverTimestamp(), status: 'waiting' });
  b.set(doc(db, 'tickets', ticketId), { joinedAt: serverTimestamp() });
  b.set(doc(db, 'names/x'), { uid: 'u2' });
  await assertFails(b.commit());
});
test('5o. name containing a slash fails', async () => {
  await assertFails(join(anon('u1'), 'u1', 'a/b', { key: 'ab' }));
});
test('5p. joinedAt that is not serverTimestamp fails', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { entry: { joinedAt: Timestamp.now() } }));
  await assertFails(join(anon('u2'), 'u2', 'Bob', { entry: { joinedAt: Timestamp.fromMillis(5) } }));
});
test('5q. ticket joinedAt that is not serverTimestamp fails', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { ticket: { joinedAt: Timestamp.fromMillis(5) } }));
});
test('5r. name claim for someone else uid fails', async () => {
  const db = anon('u1');
  const ticketId = newTicketId();
  const b = writeBatch(db);
  b.set(doc(db, 'entries/u1'), { name: 'Ann', nameKey: 'ann', ticketId, joinedAt: serverTimestamp(), status: 'waiting' });
  b.set(doc(db, 'tickets', ticketId), { joinedAt: serverTimestamp() });
  b.set(doc(db, 'names/ann'), { uid: 'u2' });
  await assertFails(b.commit());
});
test('5s. ticket id too short fails', async () => {
  await assertFails(join(anon('u1'), 'u1', 'Ann', { ticketId: 'short' }));
});
test('5t. cannot overwrite a waiting entry or steal its name via a plain set', async () => {
  await seed('u1', 'Ann');
  // u2 tries to overwrite u1's name claim alone
  await assertFails(setDoc(doc(anon('u2'), 'names/ann'), { uid: 'u2' }));
});

// ---------- 6. reads ----------

test('6a. any signed-in user can list tickets', async () => {
  await seed('a', 'Ann');
  await seed('b', 'Bob', 'waiting', 2000);
  const snap = await assertSucceeds(getDocs(collection(anon('stranger'), 'tickets')));
  if (snap.size !== 2) throw new Error('expected 2 tickets, got ' + snap.size);
  for (const d of snap.docs) {
    if (Object.keys(d.data()).join() !== 'joinedAt') throw new Error('ticket leaks data');
  }
});
test('6b. non-reader cannot list entries', async () => {
  await seed('a', 'Ann');
  await assertFails(getDocs(collection(anon('stranger'), 'entries')));
});
test('6c. non-reader cannot get another entry', async () => {
  await seed('a', 'Ann');
  await assertFails(getDoc(doc(anon('stranger'), 'entries/a')));
});
test('6d. nobody can read names (even the owner), list or get', async () => {
  const e = await seed('a', 'Ann');
  await assertFails(getDoc(doc(anon('a'), 'names', e.nameKey)));
  await assertFails(getDocs(collection(anon('a'), 'names')));
  await assertFails(getDoc(doc(anon('stranger'), 'names', e.nameKey)));
  const reader = await seedReader();
  await assertFails(getDoc(doc(reader, 'names', e.nameKey)));
  await assertFails(getDocs(collection(reader, 'names')));
});
test('6e. nobody can read or write secrets', async () => {
  await assertFails(getDoc(doc(anon('stranger'), 'secrets/reader')));
  await assertFails(setDoc(doc(anon('stranger'), 'secrets/reader'), { linkKey: 'x', pin: 'y' }));
  const reader = await seedReader();
  await assertFails(getDoc(doc(reader, 'secrets/reader')));
  await assertFails(setDoc(doc(reader, 'secrets/reader'), { linkKey: 'x', pin: 'y' }));
});
test('6f. cannot read other people readerSessions, owner can read own', async () => {
  await seedReader('reader');
  await assertFails(getDoc(doc(anon('stranger'), 'readerSessions/reader')));
  await assertSucceeds(getDoc(doc(anon('reader'), 'readerSessions/reader')));
  await assertFails(getDocs(collection(anon('reader'), 'readerSessions')));
});
test('6g. owner can get own entry, also when it does not exist', async () => {
  await seed('a', 'Ann');
  await assertSucceeds(getDoc(doc(anon('a'), 'entries/a')));
  await assertSucceeds(getDoc(doc(anon('nobodyyet'), 'entries/nobodyyet')));
});
test('6h. any signed-in user can get settings, even when missing; cannot list settings', async () => {
  await assertSucceeds(getDoc(doc(anon('x'), 'settings/queue')));
  await seedSettings({ open: true, minutesPerReading: 10 });
  await assertSucceeds(getDoc(doc(anon('x'), 'settings/queue')));
  await assertFails(getDocs(collection(anon('x'), 'settings')));
});

// ---------- 7. leave ----------

test('7a. waiting user batch-deletes ticket + name + entry', async () => {
  const e = await seed('a', 'Ann');
  await assertSucceeds(leave(anon('a'), 'a', e, 'waiting'));
});
test('7b. deleting the entry but keeping the ticket fails', async () => {
  const e = await seed('a', 'Ann');
  const db = anon('a');
  const b = writeBatch(db);
  b.delete(doc(db, 'names', e.nameKey));
  b.delete(doc(db, 'entries/a'));
  await assertFails(b.commit());
  await assertFails(deleteDoc(doc(db, 'entries/a')));
});
test('7c. deleting the entry but keeping the name fails', async () => {
  const e = await seed('a', 'Ann');
  const db = anon('a');
  const b = writeBatch(db);
  b.delete(doc(db, 'tickets', e.ticketId));
  b.delete(doc(db, 'entries/a'));
  await assertFails(b.commit());
});
test('7d. deleting someone else ticket fails', async () => {
  const e = await seed('a', 'Ann');
  await assertFails(deleteDoc(doc(anon('b'), 'tickets', e.ticketId)));
});
test('7e. deleting someone else name claim fails', async () => {
  const e = await seed('a', 'Ann');
  await assertFails(deleteDoc(doc(anon('b'), 'names', e.nameKey)));
});
test('7f. deleting someone else entry fails (with matching ticket + name deletes too)', async () => {
  const e = await seed('a', 'Ann');
  const db = anon('b');
  const b = writeBatch(db);
  b.delete(doc(db, 'tickets', e.ticketId));
  b.delete(doc(db, 'names', e.nameKey));
  b.delete(doc(db, 'entries/a'));
  await assertFails(b.commit());
});
test('7g. serving user leaves (name + entry) succeeds', async () => {
  const e = await seed('a', 'Ann', 'serving');
  await assertSucceeds(leave(anon('a'), 'a', e, 'serving'));
});
test('7h. serving user cannot leave and keep the name claim', async () => {
  await seed('a', 'Ann', 'serving');
  await assertFails(deleteDoc(doc(anon('a'), 'entries/a')));
});

// ---------- 8. reader unlock ----------

test('8a. a session carrying a pin fails (the link alone is the key now)', async () => {
  await assertFails(setDoc(doc(anon('r'), 'readerSessions/r'), { linkKey: LINK_KEY, pin: PIN, createdAt: serverTimestamp() }));
});
test('8b. wrong linkKey fails', async () => {
  await assertFails(unlock(anon('r'), 'r', 'wrongkey'));
});
test('8c. right linkKey succeeds, then only that uid can list entries', async () => {
  await seed('a', 'Ann');
  await assertSucceeds(unlock(anon('r'), 'r'));
  const snap = await assertSucceeds(getDocs(collection(anon('r'), 'entries')));
  if (snap.size !== 1) throw new Error('reader should see 1 entry');
  await assertFails(getDocs(collection(anon('other'), 'entries')));
});
test('8d. missing secrets doc means unlock fails', async () => {
  await env.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), 'secrets/reader')));
  await assertFails(unlock(anon('r'), 'r'));
});
test('8e. cannot unlock for another uid, or with extra fields, or non-server time', async () => {
  await assertFails(unlock(anon('r'), 'someoneelse'));
  await assertFails(setDoc(doc(anon('r'), 'readerSessions/r'), { linkKey: LINK_KEY, createdAt: serverTimestamp(), x: 1 }));
  await assertFails(setDoc(doc(anon('r'), 'readerSessions/r'), { linkKey: LINK_KEY, createdAt: Timestamp.fromMillis(5) }));
  await assertFails(setDoc(doc(anon('r'), 'readerSessions/r'), { linkKey: 123456, createdAt: serverTimestamp() }));
});
test('8f. session cannot be updated; owner can delete it (lock); then list entries fails', async () => {
  await seed('a', 'Ann');
  const db = anon('r');
  await assertSucceeds(unlock(db, 'r'));
  await assertFails(updateDoc(doc(db, 'readerSessions/r'), { linkKey: 'other' }));
  await assertFails(unlock(db, 'r')); // overwriting is an update
  await assertSucceeds(getDocs(collection(db, 'entries')));
  await assertFails(deleteDoc(doc(anon('other'), 'readerSessions/r')));
  await assertSucceeds(deleteDoc(doc(db, 'readerSessions/r')));
  await assertFails(getDocs(collection(db, 'entries')));
});

// ---------- 9. reader batches ----------

test('9a. reader call: delete ticket + update serving', async () => {
  const e = await seed('a', 'Ann');
  const reader = await seedReader();
  await assertSucceeds(callBatch(reader, e));
});
test('9b. reader finish: update done + delete name', async () => {
  const e = await seed('a', 'Ann', 'serving');
  const reader = await seedReader();
  await assertSucceeds(finishBatch(reader, e));
});
test('9c. reader next(): finish 1 serving + call first waiting in one batch', async () => {
  const s = await seed('a', 'Ann', 'serving');
  const w = await seed('b', 'Bob', 'waiting', 2000);
  const reader = await seedReader();
  await assertSucceeds(nextBatch(reader, [s], w));
});
test('9d. reader next() with nobody waiting just finishes', async () => {
  const s = await seed('a', 'Ann', 'serving');
  const reader = await seedReader();
  await assertSucceeds(nextBatch(reader, [s], null));
});
test('9e. reader removes a waiting entry (ticket + name + entry)', async () => {
  const e = await seed('a', 'Ann');
  const reader = await seedReader();
  const b = writeBatch(reader);
  addRemove(b, reader, e, 'waiting');
  await assertSucceeds(b.commit());
});
test('9f. reader removes serving and done entries', async () => {
  const s = await seed('a', 'Ann', 'serving');
  const d = await seed('b', 'Bob', 'done', 2000);
  const reader = await seedReader();
  const b = writeBatch(reader);
  addRemove(b, reader, s, 'serving');
  addRemove(b, reader, d, 'done');
  await assertSucceeds(b.commit());
});
test('9g. reader saveSettings valid', async () => {
  const reader = await seedReader();
  await assertSucceeds(saveSettings(reader, { open: false, minutesPerReading: 15 }));
  await assertSucceeds(saveSettings(reader, { open: true, minutesPerReading: 1 }));
  await assertSucceeds(saveSettings(reader, { open: true, minutesPerReading: 240 }));
});
test('9h. invalid settings fail', async () => {
  const reader = await seedReader();
  await assertFails(saveSettings(reader, { open: true, minutesPerReading: 0 }));
  await assertFails(saveSettings(reader, { open: true, minutesPerReading: 241 }));
  await assertFails(saveSettings(reader, { open: true, minutesPerReading: '10' }));
  await assertFails(saveSettings(reader, { open: true, minutesPerReading: 10.5 }));
  await assertFails(saveSettings(reader, { open: true, minutesPerReading: 10, extra: 1 }));
  await assertFails(saveSettings(reader, { open: 'true', minutesPerReading: 10 }));
  await assertFails(saveSettings(reader, { open: true }));
  await assertFails(setDoc(doc(reader, 'settings/other'), { open: true, minutesPerReading: 10 }));
});
test('9i. non-reader cannot call, finish, next, remove or save settings', async () => {
  const w = await seed('a', 'Ann', 'waiting', 1000);
  const s = await seed('b', 'Bob', 'serving', 2000);
  const w2 = await seed('c', 'Cy', 'waiting', 3000);
  const stranger = anon('stranger');
  await assertFails(callBatch(stranger, w));
  await assertFails(finishBatch(stranger, s));
  await assertFails(nextBatch(stranger, [s], w2));
  const b = writeBatch(stranger);
  addRemove(b, stranger, w, 'waiting');
  await assertFails(b.commit());
  await assertFails(saveSettings(stranger, { open: false, minutesPerReading: 5 }));
});
test('9j. a visitor cannot mark their own entry serving or done', async () => {
  await seed('a', 'Ann');
  const db = anon('a');
  await assertFails(updateDoc(doc(db, 'entries/a'), { status: 'serving', calledAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db, 'entries/a'), { status: 'done', doneAt: serverTimestamp() }));
});
test('9k. reader cannot change name, ticketId or joinedAt', async () => {
  const e = await seed('a', 'Ann', 'serving');
  const reader = await seedReader();
  const ref = doc(reader, 'entries/a');
  await assertFails(updateDoc(ref, { status: 'done', doneAt: serverTimestamp(), name: 'Mallory' }));
  await assertFails(updateDoc(ref, { status: 'done', doneAt: serverTimestamp(), nameKey: 'mallory' }));
  await assertFails(updateDoc(ref, { status: 'done', doneAt: serverTimestamp(), ticketId: newTicketId() }));
  await assertFails(updateDoc(ref, { status: 'done', doneAt: serverTimestamp(), joinedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { name: 'Mallory' }));
  await assertFails(updateDoc(ref, { joinedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { status: 'done', doneAt: Timestamp.fromMillis(5) }));
  await assertFails(updateDoc(ref, { status: 'waiting' }));
  await assertFails(updateDoc(ref, { status: 'done', doneAt: serverTimestamp(), extra: 1 }));
  void e;
});
test('9l. reader cannot create entries, tickets or names for itself outside a valid join', async () => {
  const reader = await seedReader();
  await assertFails(setDoc(doc(reader, 'entries/reader'), { name: 'R', nameKey: 'r', ticketId: newTicketId(), joinedAt: serverTimestamp(), status: 'serving' }));
  await assertFails(setDoc(doc(reader, 'tickets', newTicketId()), { joinedAt: serverTimestamp() }));
});

// ---------- 10. stress ----------

async function stressNext(servingCount) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), 'secrets/reader'), { linkKey: LINK_KEY, pin: PIN }));
  const serving = [];
  for (let i = 0; i < servingCount; i++) serving.push(await seed('s' + i, 'Serving ' + i, 'serving', 1000 + i));
  const w = await seed('w1', 'Waiting One', 'waiting', 5000);
  const reader = await seedReader();
  const writes = servingCount * 2 + 2;
  await nextBatch(reader, serving, w);
  return writes;
}
test('10a. stress: next() with 3 serving finished + 1 call (8 writes) succeeds', async () => {
  const writes = await stressNext(3);
  console.log(`  stress OK: 3 serving + 1 call = ${writes} writes in one batch`);
});
test('10b. stress: next() with 6 serving finished + 1 call (14 writes) succeeds', async () => {
  const writes = await stressNext(6);
  console.log(`  stress OK: 6 serving + 1 call = ${writes} writes in one batch`);
});
test('10c. stress probe: find the largest next() batch that works (report only)', async () => {
  let largest = 0;
  for (const n of [7, 8, 9, 10, 12, 15, 20]) {
    try {
      const writes = await stressNext(n);
      largest = writes;
      console.log(`  probe OK: ${n} serving + 1 call = ${writes} writes`);
    } catch (err) {
      console.log(`  probe FAILED at ${n} serving + 1 call = ${n * 2 + 2} writes: ${String(err.message).slice(0, 120)}`);
      break;
    }
  }
  console.log(`  largest next() batch that worked in this probe: ${largest || 14} writes`);
});

// ---------- 11. rejoin ----------

test('11a. after reader finishes someone, the same user can join again (new ticket, same name)', async () => {
  const e = await seed('a', 'Ann', 'serving');
  const reader = await seedReader();
  await assertSucceeds(finishBatch(reader, e));
  const db = anon('a');
  await assertSucceeds(join(db, 'a', 'Ann'));
  const snap = await getDoc(doc(db, 'entries/a'));
  if (snap.data().status !== 'waiting' || snap.data().doneAt !== undefined) {
    throw new Error('rejoin should reset the entry: ' + JSON.stringify(snap.data()));
  }
});
test('11b. done user can rejoin with a different name too', async () => {
  await seed('a', 'Ann', 'done');
  await assertSucceeds(join(anon('a'), 'a', 'Annabel'));
});
test('11c. while serving, the user cannot rejoin', async () => {
  await seed('a', 'Ann', 'serving');
  await assertFails(join(anon('a'), 'a', 'Annabel'));
  await assertFails(join(anon('a'), 'a', 'Ann'));
});
test('11d. while waiting, the user cannot rejoin', async () => {
  await seed('a', 'Ann', 'waiting');
  await assertFails(join(anon('a'), 'a', 'Annabel'));
});
test('11e. a done user can delete their own entry', async () => {
  const e = await seed('a', 'Ann', 'done');
  await assertSucceeds(leave(anon('a'), 'a', e, 'done'));
});
test('11f. a done user cannot rejoin onto a name someone else holds', async () => {
  await seed('a', 'Ann', 'done');
  await seed('b', 'Bob', 'waiting', 2000);
  await assertFails(join(anon('a'), 'a', 'bob'));
});
test('11g. a done user cannot sneak a rejoin without ticket or name', async () => {
  await seed('a', 'Ann', 'done');
  await assertFails(join(anon('a'), 'a', 'Ann', { noTicket: true }));
  await assertFails(join(anon('a'), 'a', 'Ann', { noName: true }));
});

// ---------- 12. lifecycle ----------

test('12. full lifecycle with 3 users A, B, C', async () => {
  const A = anon('A'), B = anon('B'), C = anon('C');
  const ea = await join(A, 'A', 'Alice'); await sleep(15);
  const eb = await join(B, 'B', 'Bella'); await sleep(15);
  const ec = await join(C, 'C', 'Cara');
  const reader = await seedReader();

  const tickets = async () => (await getDocs(collection(anon('anyone'), 'tickets'))).size;
  if ((await tickets()) !== 3) throw new Error('expected 3 tickets');

  // The reader reads the whole line, sorted like the app does.
  const readLine = async () => {
    const snap = await getDocs(collection(reader, 'entries'));
    return snap.docs
      .map((d) => ({ uid: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))
      .sort((x, y) => x.joinedAt.toMillis() - y.joinedAt.toMillis() || x.ticketId.localeCompare(y.ticketId));
  };
  let line = await readLine();
  if (line.map((x) => x.uid).join('') !== 'ABC') throw new Error('line order wrong: ' + line.map((x) => x.uid));

  const waiting = () => readLine().then((l) => l.filter((x) => x.status === 'waiting'));
  const serving = () => readLine().then((l) => l.filter((x) => x.status === 'serving'));

  // next() -> A serving
  await assertSucceeds(nextBatch(reader, await serving(), (await waiting())[0]));
  if ((await serving()).map((x) => x.uid).join() !== 'A') throw new Error('A should be serving');
  if ((await tickets()) !== 2) throw new Error('expected 2 tickets');

  // next() -> A done, B serving
  await assertSucceeds(nextBatch(reader, await serving(), (await waiting())[0]));
  if ((await serving()).map((x) => x.uid).join() !== 'B') throw new Error('B should be serving');
  const aSnap = await getDoc(doc(A, 'entries/A'));
  if (aSnap.data().status !== 'done') throw new Error('A should be done');

  // C leaves
  await assertSucceeds(leave(C, 'C', { ticketId: ec.ticketId, nameKey: ec.key }, 'waiting'));
  if ((await tickets()) !== 0) throw new Error('expected 0 tickets after C left');

  // next() -> B done, nobody serving
  await assertSucceeds(nextBatch(reader, await serving(), (await waiting())[0]));
  if ((await serving()).length !== 0) throw new Error('nobody should be serving');
  if ((await tickets()) !== 0) throw new Error('tickets list should be empty at the end');
  const bSnap = await getDoc(doc(B, 'entries/B'));
  if (bSnap.data().status !== 'done') throw new Error('B should be done');
  void ea; void eb;

  // A and B can now clean up, and B-name is free.
  await assertSucceeds(leave(A, 'A', { ticketId: ea.ticketId, nameKey: ea.key }, 'done'));
});

// ---------- 13. names freed ----------

test('13. after someone finishes, another person can take the same name', async () => {
  const s = await seed('a', 'Ann', 'serving');
  await assertFails(join(anon('b'), 'b', 'Ann'));
  const reader = await seedReader();
  await assertSucceeds(finishBatch(reader, s));
  await assertSucceeds(join(anon('b'), 'b', 'ANN'));
});
test('13b. after someone leaves, another person can take the same name', async () => {
  const e = await seed('a', 'Ann', 'waiting');
  await assertSucceeds(leave(anon('a'), 'a', e, 'waiting'));
  await assertSucceeds(join(anon('b'), 'b', 'Ann'));
});
test('13c. after the reader removes someone, another person can take the same name', async () => {
  const e = await seed('a', 'Ann', 'waiting');
  const reader = await seedReader();
  const b = writeBatch(reader);
  addRemove(b, reader, e, 'waiting');
  await assertSucceeds(b.commit());
  await assertSucceeds(join(anon('b'), 'b', 'Ann'));
});

// ---------- extra: the reader can never leave a "ghost" place in the line ----------

test('X1. reader cannot call someone without removing their ticket in the same batch', async () => {
  const r = await seedReader();
  const a = await seed('a', 'Ann');
  await assertFails(
    updateDoc(doc(r, 'entries', 'a'), { status: 'serving', calledAt: serverTimestamp() }),
  );
  await assertSucceeds(callBatch(r, a));
});

test('X2. reader cannot mark a waiting person done (must call them first or remove them)', async () => {
  const r = await seedReader();
  const a = await seed('a', 'Ann');
  const b = writeBatch(r);
  b.delete(doc(r, 'tickets', a.ticketId));
  b.update(doc(r, 'entries', 'a'), { status: 'done', doneAt: serverTimestamp() });
  b.delete(doc(r, 'names', a.nameKey));
  await assertFails(b.commit());
  await assertSucceeds(nextBatch(r, [], a));
  await assertSucceeds(finishBatch(r, a));
});

test('X3. reader cannot call someone who is already serving or done', async () => {
  const r = await seedReader();
  await seed('s', 'Sam', 'serving');
  await seed('d', 'Dee', 'done');
  await assertFails(updateDoc(doc(r, 'entries', 's'), { calledAt: serverTimestamp() }));
  await assertFails(
    updateDoc(doc(r, 'entries', 'd'), { status: 'serving', calledAt: serverTimestamp() }),
  );
});

// ---------- reader adds names by hand, and moves people up or down ----------

function readerAdd(db, name, ms, o = {}) {
  const clean = cleanName(name);
  const key = nameKeyOf(clean);
  const suffix = randomBytes(10).toString('hex');
  const id = o.id ?? `manual_${suffix}`;
  const ticketId = o.ticketId ?? `mt_${suffix}`;
  const t = Timestamp.fromMillis(ms);
  const b = writeBatch(db);
  b.set(doc(db, 'entries', id), {
    name: clean, nameKey: key, ticketId, joinedAt: t, status: 'waiting', manual: true,
    ...(o.entry ?? {}),
  });
  if (!o.noTicket) b.set(doc(db, 'tickets', ticketId), { joinedAt: o.ticketTime ?? t });
  if (!o.noName) b.set(doc(db, 'names', key), { uid: id });
  return b.commit().then(() => ({ uid: id, name: clean, nameKey: key, ticketId }));
}
function moveBatch(db, a, aMs, b2, bMs) {
  const b = writeBatch(db);
  b.update(doc(db, 'entries', a.uid), { joinedAt: Timestamp.fromMillis(aMs) });
  b.update(doc(db, 'tickets', a.ticketId), { joinedAt: Timestamp.fromMillis(aMs) });
  b.update(doc(db, 'entries', b2.uid), { joinedAt: Timestamp.fromMillis(bMs) });
  b.update(doc(db, 'tickets', b2.ticketId), { joinedAt: Timestamp.fromMillis(bMs) });
  return b.commit();
}

test('M1. reader can add a name by hand, at any time (front of line)', async () => {
  const r = await seedReader();
  await seed('a', 'Ann', 'waiting', 5000);
  const m = await readerAdd(r, 'Paper Pat', 1000);
  const t = await getDocs(collection(anon('x'), 'tickets'));
  const times = t.docs.map((d) => d.data().joinedAt.toMillis()).sort((x, y) => x - y);
  assert.deepEqual(times, [1000, 5000]);
  await assertSucceeds(callBatch(r, m));
  await assertSucceeds(finishBatch(r, m));
});

test('M2. reader can add names even when sign-ups are closed', async () => {
  const r = await seedReader();
  await seedSettings({ open: false, minutesPerReading: 10 });
  await assertSucceeds(readerAdd(r, 'Walk In', Date.now()));
});

test('M3. visitors cannot add names by hand, or use manual ids', async () => {
  const v = anon('v');
  await assertFails(readerAdd(v, 'Sneaky', 1000));
  await assertFails(readerAdd(v, 'Sneaky', 1000, { id: 'v' }));
});

test('M4. reader add is refused for a taken name, bad id, mismatched ticket time or missing parts', async () => {
  const r = await seedReader();
  await seed('a', 'Ann');
  await assertFails(readerAdd(r, 'ann', 1000));
  await assertFails(readerAdd(r, 'Bo', 1000, { id: 'notmanual1234567890' }));
  await assertFails(readerAdd(r, 'Bo', 1000, { ticketTime: Timestamp.fromMillis(2000) }));
  await assertFails(readerAdd(r, 'Bo', 1000, { noTicket: true }));
  await assertFails(readerAdd(r, 'Bo', 1000, { noName: true }));
  await assertFails(readerAdd(r, 'Bo', 1000, { entry: { status: 'serving' } }));
  await assertFails(readerAdd(r, 'Bo', 1000, { entry: { extra: 1 } }));
  await assertFails(readerAdd(r, 'Bo', 1000, { ticketId: newTicketId() }));
  await assertSucceeds(readerAdd(r, 'Bo', 1000));
});

test('M10. reader cannot create a stray ticket (a ghost place) on its own', async () => {
  const r = await seedReader();
  const suffix = randomBytes(10).toString('hex');
  await assertFails(setDoc(doc(r, 'tickets', `mt_${suffix}`), { joinedAt: Timestamp.fromMillis(1) }));
  await assertFails(setDoc(doc(r, 'tickets', newTicketId()), { joinedAt: Timestamp.fromMillis(1) }));
});

test('M5. reader can add 40 names in one go', async () => {
  const r = await seedReader();
  const b = writeBatch(r);
  for (let i = 0; i < 40; i++) {
    const suffix = randomBytes(10).toString('hex');
    const id = `manual_${suffix}`;
    const ticketId = `mt_${suffix}`;
    const t = Timestamp.fromMillis(1000 + i);
    b.set(doc(r, 'entries', id), {
      name: `Person ${i}`, nameKey: `person ${i}`, ticketId, joinedAt: t, status: 'waiting', manual: true,
    });
    b.set(doc(r, 'tickets', ticketId), { joinedAt: t });
    b.set(doc(r, 'names', `person ${i}`), { uid: id });
  }
  await assertSucceeds(b.commit());
});

test('M6. reader can swap two people (entries and tickets together)', async () => {
  const r = await seedReader();
  const a = await seed('a', 'Ann', 'waiting', 1000);
  const b = await seed('b', 'Ben', 'waiting', 2000);
  await assertSucceeds(moveBatch(r, a, 2000, b, 1000));
  const t = await getDoc(doc(r, 'entries', 'b'));
  assert.equal(t.data().joinedAt.toMillis(), 1000);
});

test('M7. moves must keep entry and ticket times matching; visitors cannot move anyone', async () => {
  const r = await seedReader();
  const a = await seed('a', 'Ann', 'waiting', 1000);
  await assertFails(updateDoc(doc(r, 'entries', 'a'), { joinedAt: Timestamp.fromMillis(5) }));
  const b = writeBatch(r);
  b.update(doc(r, 'entries', 'a'), { joinedAt: Timestamp.fromMillis(5) });
  b.update(doc(r, 'tickets', a.ticketId), { joinedAt: Timestamp.fromMillis(6) });
  await assertFails(b.commit());
  const v = anon('a');
  const c = writeBatch(v);
  c.update(doc(v, 'entries', 'a'), { joinedAt: Timestamp.fromMillis(5) });
  c.update(doc(v, 'tickets', a.ticketId), { joinedAt: Timestamp.fromMillis(5) });
  await assertFails(c.commit());
  await assertFails(updateDoc(doc(anon('x'), 'tickets', a.ticketId), { joinedAt: Timestamp.fromMillis(5) }));
});

test('M8. reader cannot move someone who is being read, or change other fields while moving', async () => {
  const r = await seedReader();
  await seed('s', 'Sam', 'serving', 1000);
  await assertFails(updateDoc(doc(r, 'entries', 's'), { joinedAt: Timestamp.fromMillis(5) }));
  const a = await seed('a', 'Ann', 'waiting', 2000);
  const b = writeBatch(r);
  b.update(doc(r, 'entries', 'a'), { joinedAt: Timestamp.fromMillis(5), name: 'Zed' });
  b.update(doc(r, 'tickets', a.ticketId), { joinedAt: Timestamp.fromMillis(5) });
  await assertFails(b.commit());
});

test('M9. a visitor who joins the normal way still cannot set manual or pick their time', async () => {
  const v = anon('v');
  await assertFails(join(v, 'v', 'Vee', { entry: { manual: true } }));
  await assertFails(
    join(v, 'v', 'Vee', { entry: { joinedAt: Timestamp.fromMillis(1) }, ticket: { joinedAt: Timestamp.fromMillis(1) } }),
  );
  await assertSucceeds(join(v, 'v', 'Vee'));
});
