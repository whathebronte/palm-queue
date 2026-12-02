/**
 * Data shapes for the palm reading queue. Single source of truth; mirrors the Firestore
 * documents described in firestore.rules. Timestamps are Firestore Timestamps in the
 * database and are converted to milliseconds (numbers) when read by the app.
 */

/** Collection names, used everywhere instead of typing the strings. */
export const ENTRIES = 'entries';
export const TICKETS = 'tickets';
export const NAMES = 'names';
export const READER_SESSIONS = 'readerSessions';
export const SETTINGS = 'settings';
export const SETTINGS_DOC = 'queue';

export const NAME_MAX_LENGTH = 40;

/** waiting: in line. serving: being read now. done: reading finished. */
export type EntryStatus = 'waiting' | 'serving' | 'done';

/** entries/{uid}: one person's spot. Only that person and the reader can read it. */
export interface Entry {
  uid: string;
  name: string;
  nameKey: string;
  ticketId: string;
  /** Milliseconds since 1970. */
  joinedAt: number;
  status: EntryStatus;
  calledAt: number | null;
  doneAt: number | null;
  /** True if the reader added this person by hand (they have no phone in the app). */
  manual?: boolean;
}

/** tickets/{ticketId}: one per person still waiting. Holds no personal details. */
export interface Ticket {
  id: string;
  joinedAt: number;
}

/** names/{nameKey}: { uid }. Stops the same name joining twice. Nobody can read it. */
export interface NameClaim {
  uid: string;
}

/** settings/queue */
export interface QueueSettings {
  open: boolean;
  minutesPerReading: number;
}

export const DEFAULT_SETTINGS: QueueSettings = {
  open: true,
  minutesPerReading: 10,
};

/** Tidies a typed name: runs of spaces become one plain space, ends trimmed. Saved as typed otherwise. */
export function cleanName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

/**
 * The "same name" key: lower case, runs of spaces made single, trimmed.
 * Must match nameKeyOf() in firestore.rules exactly.
 */
export function nameKeyOf(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * True if the (cleaned) name can be used. The rules check the same things, plus the
 * name key must be usable as a database document id (no "/", not "." or "..", not "__x__").
 */
export function isValidName(name: string): boolean {
  const key = nameKeyOf(name);
  return (
    name.length >= 1 &&
    name.length <= NAME_MAX_LENGTH &&
    key.length >= 1 &&
    !name.includes('/') &&
    key !== '.' &&
    key !== '..' &&
    !/^__.*__$/.test(key)
  );
}

/** readerSessions/{uid}: this device has been unlocked for the reader. */
export interface ReaderSession {
  linkKey: string;
  pin: string;
  createdAt: unknown;
}
