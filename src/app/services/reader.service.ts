import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  WriteBatch,
  Firestore,
} from 'firebase/firestore';
import {
  DEFAULT_SETTINGS,
  ENTRIES,
  Entry,
  NAMES,
  QueueSettings,
  READER_SESSIONS,
  SETTINGS,
  SETTINGS_DOC,
  TICKETS,
} from '../models/queue.model';
import { AuthService } from './auth.service';
import { FIRESTORE } from './firebase';
import { isValidMinutes, parseEntry, parseSettings, sortEntries, sortServing } from './queue-math';
import { errorCode, withTimeout } from './with-timeout';

const LOAD_ERROR = 'Could not load the line. Check your internet connection and reload the page.';

/** Queue the writes for finishing a reading (serving -> done). */
function addFinish(batch: WriteBatch, db: Firestore, entry: Entry): void {
  batch.update(doc(db, ENTRIES, entry.uid), { status: 'done', doneAt: serverTimestamp() });
  batch.delete(doc(db, NAMES, entry.nameKey));
}

/** Queue the writes for calling someone in (waiting -> serving). */
function addCall(batch: WriteBatch, db: Firestore, entry: Entry): void {
  batch.delete(doc(db, TICKETS, entry.ticketId));
  batch.update(doc(db, ENTRIES, entry.uid), { status: 'serving', calledAt: serverTimestamp() });
}

/** The tarot reader's side: unlock this device, see everyone, move the line along. */
@Injectable({ providedIn: 'root' })
export class ReaderService {
  private readonly db = inject(FIRESTORE);
  private readonly auth = inject(AuthService);

  /** True once we know whether this device is unlocked. */
  readonly sessionChecked = signal(false);
  readonly isReader = signal(false);
  readonly error = signal<string | null>(null);
  readonly entries = signal<Entry[]>([]);
  readonly entriesLoaded = signal(false);
  readonly settings = signal<QueueSettings>({ ...DEFAULT_SETTINGS });
  readonly settingsLoaded = signal(false);
  /** True while any write is in flight. Buttons use it to stop double taps. */
  readonly busy = signal(false);

  readonly waiting = computed(() =>
    sortEntries(this.entries().filter((e) => e.status === 'waiting')),
  );
  readonly serving = computed(() =>
    sortServing(this.entries().filter((e) => e.status === 'serving')),
  );
  readonly doneCount = computed(() => this.entries().filter((e) => e.status === 'done').length);

  constructor() {
    // Is this device unlocked? Watch my own reader session document.
    effect((onCleanup) => {
      const uid = this.auth.uid();
      if (!uid) return;
      const stop = onSnapshot(
        doc(this.db, READER_SESSIONS, uid),
        (snap) => {
          this.isReader.set(snap.exists());
          this.sessionChecked.set(true);
        },
        () => this.error.set(LOAD_ERROR),
      );
      onCleanup(stop);
    });

    // Only once unlocked: watch every entry and the settings.
    effect((onCleanup) => {
      if (!this.isReader()) {
        this.entries.set([]);
        this.entriesLoaded.set(false);
        this.settingsLoaded.set(false);
        return;
      }
      const stops = [
        onSnapshot(
          collection(this.db, ENTRIES),
          (snap) => {
            const list: Entry[] = [];
            for (const d of snap.docs) {
              const entry = parseEntry(d.id, d.data({ serverTimestamps: 'estimate' }));
              if (entry) list.push(entry);
            }
            this.entries.set(list);
            this.entriesLoaded.set(true);
          },
          () => this.error.set(LOAD_ERROR),
        ),
        onSnapshot(
          doc(this.db, SETTINGS, SETTINGS_DOC),
          (snap) => {
            this.settings.set(parseSettings(snap.exists() ? snap.data() : undefined));
            this.settingsLoaded.set(true);
          },
          () => this.error.set(LOAD_ERROR),
        ),
      ];
      onCleanup(() => stops.forEach((stop) => stop()));
    });
  }

  /** Unlocks this device. Returns null on success, or a plain-English message. */
  async unlock(linkKey: string, pin: string): Promise<string | null> {
    const uid = this.auth.uid();
    if (!uid) return 'Could not connect. Check your internet connection and reload the page.';
    this.busy.set(true);
    try {
      await withTimeout(
        setDoc(doc(this.db, READER_SESSIONS, uid), {
          linkKey,
          pin,
          createdAt: serverTimestamp(),
        }),
      );
      return null;
    } catch (e) {
      return errorCode(e) === 'permission-denied'
        ? 'That PIN or link is not right.'
        : 'Could not check the PIN. Check your connection and try again.';
    } finally {
      this.busy.set(false);
    }
  }

  /** Forgets this device. Returns true on success. */
  lock(): Promise<boolean> {
    const uid = this.auth.uid();
    if (!uid) return Promise.resolve(false);
    return this.run(() => deleteDoc(doc(this.db, READER_SESSIONS, uid)));
  }

  /** Finishes everyone being read and calls the first person waiting. */
  next(): Promise<boolean> {
    const serving = this.serving();
    const first = this.waiting()[0];
    return this.run(() => {
      const batch = writeBatch(this.db);
      serving.forEach((e) => addFinish(batch, this.db, e));
      if (first) addCall(batch, this.db, first);
      return batch.commit();
    });
  }

  /** Calls one specific waiting person (skips ahead). */
  call(entry: Entry): Promise<boolean> {
    return this.run(() => {
      const batch = writeBatch(this.db);
      addCall(batch, this.db, entry);
      return batch.commit();
    });
  }

  finish(entry: Entry): Promise<boolean> {
    return this.run(() => {
      const batch = writeBatch(this.db);
      addFinish(batch, this.db, entry);
      return batch.commit();
    });
  }

  /** Removes a person from the line entirely (for example a no-show). */
  remove(entry: Entry): Promise<boolean> {
    return this.run(() => {
      const batch = writeBatch(this.db);
      if (entry.status === 'waiting') batch.delete(doc(this.db, TICKETS, entry.ticketId));
      if (entry.status !== 'done') batch.delete(doc(this.db, NAMES, entry.nameKey));
      batch.delete(doc(this.db, ENTRIES, entry.uid));
      return batch.commit();
    });
  }

  saveSettings(settings: QueueSettings): Promise<boolean> {
    if (!isValidMinutes(settings.minutesPerReading)) return Promise.resolve(false);
    return this.run(() =>
      setDoc(doc(this.db, SETTINGS, SETTINGS_DOC), {
        open: settings.open,
        minutesPerReading: settings.minutesPerReading,
      }),
    );
  }

  /** Runs one write at a time. Returns false (and never throws) if it failed. */
  private async run(write: () => Promise<unknown>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await withTimeout(write());
      return true;
    } catch {
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
