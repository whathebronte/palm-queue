import { DEFAULT_SETTINGS, Entry, EntryStatus, QueueSettings, Ticket } from '../models/queue.model';

/** Anything that sits in the line: ordered by join time, then by id so ties never flip. */
interface InLine {
  joinedAt: number;
}

function compareLine(a: InLine & { id: string }, b: InLine & { id: string }): number {
  if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The line, front first: join time, then ticket id as the tie-break. */
export function sortTickets(tickets: readonly Ticket[]): Ticket[] {
  return [...tickets].sort(compareLine);
}

/** Entries in line order. Uses the ticket id as tie-break, same as sortTickets. */
export function sortEntries(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) =>
    compareLine({ id: a.ticketId, joinedAt: a.joinedAt }, { id: b.ticketId, joinedAt: b.joinedAt }),
  );
}

/** Entries being read, oldest call first. */
export function sortServing(entries: readonly Entry[]): Entry[] {
  return [...entries].sort(
    (a, b) =>
      (a.calledAt ?? 0) - (b.calledAt ?? 0) ||
      compareLine(
        { id: a.ticketId, joinedAt: a.joinedAt },
        { id: b.ticketId, joinedAt: b.joinedAt },
      ),
  );
}

/** 1-based place of a ticket in an already sorted line, or null if it is not in the list. */
export function positionOf(sorted: readonly Ticket[], ticketId: string): number | null {
  const index = sorted.findIndex((t) => t.id === ticketId);
  return index < 0 ? null : index + 1;
}

/** Rough wait for a number of people ahead. Never negative. */
export function estimateMinutes(peopleAhead: number, minutesPerReading: number): number {
  return Math.max(0, Math.round(peopleAhead)) * Math.max(0, minutesPerReading);
}

/** "20 min", "1 h 20 min", "2 h". */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "1 person" or "3 people". */
export function peopleText(count: number): string {
  return count === 1 ? '1 person' : `${count} people`;
}

/** "7:42 pm" in the viewer's local time. */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Turns a Firestore Timestamp (or anything with toMillis, or a plain number) into
 * milliseconds. Missing or odd values become "now" so a row is never dropped or sorted
 * to a strange place.
 */
export function millisOf(value: unknown, fallback: number = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const fn = (value as { toMillis: unknown }).toMillis;
    if (typeof fn === 'function') {
      const ms: unknown = fn.call(value);
      if (typeof ms === 'number' && Number.isFinite(ms)) return ms;
    }
  }
  return fallback;
}

function optionalMillis(value: unknown): number | null {
  return value === null || value === undefined ? null : millisOf(value);
}

const STATUSES: readonly EntryStatus[] = ['waiting', 'serving', 'done'];

/** Reads an entries/{uid} document. Returns null if it is not a usable entry. */
export function parseEntry(uid: string, data: Record<string, unknown> | undefined): Entry | null {
  if (!data) return null;
  const status = data['status'];
  if (typeof status !== 'string' || !STATUSES.includes(status as EntryStatus)) return null;
  return {
    uid,
    name: typeof data['name'] === 'string' ? data['name'] : '',
    nameKey: typeof data['nameKey'] === 'string' ? data['nameKey'] : '',
    ticketId: typeof data['ticketId'] === 'string' ? data['ticketId'] : '',
    joinedAt: millisOf(data['joinedAt']),
    status: status as EntryStatus,
    calledAt: optionalMillis(data['calledAt']),
    doneAt: optionalMillis(data['doneAt']),
  };
}

/** Reads settings/queue. A missing document or odd values fall back to the defaults. */
export function parseSettings(data: Record<string, unknown> | undefined): QueueSettings {
  if (!data) return { ...DEFAULT_SETTINGS };
  const minutes = data['minutesPerReading'];
  return {
    open: data['open'] !== false,
    minutesPerReading:
      typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 1 && minutes <= 240
        ? Math.round(minutes)
        : DEFAULT_SETTINGS.minutesPerReading,
  };
}

/** True if the value is a whole number from 1 to 240 (what the rules accept). */
export function isValidMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 240;
}
