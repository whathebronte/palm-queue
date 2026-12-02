import { Entry, Ticket } from '../models/queue.model';
import {
  estimateMinutes,
  formatClock,
  formatMinutes,
  isValidMinutes,
  millisOf,
  parseEntry,
  parseSettings,
  peopleText,
  positionOf,
  sortEntries,
  sortTickets,
} from './queue-math';

const t = (id: string, joinedAt: number): Ticket => ({ id, joinedAt });
const e = (ticketId: string, joinedAt: number): Entry => ({
  uid: 'u' + ticketId,
  name: ticketId,
  nameKey: ticketId,
  ticketId,
  joinedAt,
  status: 'waiting',
  calledAt: null,
  doneAt: null,
});

describe('line order', () => {
  it('sorts by join time then ticket id', () => {
    const sorted = sortTickets([t('b', 5), t('z', 1), t('a', 5)]);
    expect(sorted.map((x) => x.id)).toEqual(['z', 'a', 'b']);
  });

  it('does not change the input array', () => {
    const input = [t('b', 2), t('a', 1)];
    sortTickets(input);
    expect(input[0].id).toBe('b');
  });

  it('sorts entries the same way as tickets', () => {
    expect(sortEntries([e('b', 5), e('a', 5), e('c', 1)]).map((x) => x.ticketId)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('positionOf', () => {
  const line = sortTickets([t('a', 1), t('b', 2), t('c', 3)]);
  it('is 1-based', () => {
    expect(positionOf(line, 'a')).toBe(1);
    expect(positionOf(line, 'c')).toBe(3);
  });
  it('is null when the ticket is not listed yet', () => {
    expect(positionOf(line, 'nope')).toBeNull();
    expect(positionOf([], 'a')).toBeNull();
  });
});

describe('estimates and text', () => {
  it('multiplies people ahead by minutes', () => {
    expect(estimateMinutes(2, 10)).toBe(20);
    expect(estimateMinutes(0, 10)).toBe(0);
    expect(estimateMinutes(-3, 10)).toBe(0);
  });
  it('formats minutes', () => {
    expect(formatMinutes(20)).toBe('20 min');
    expect(formatMinutes(60)).toBe('1 h');
    expect(formatMinutes(80)).toBe('1 h 20 min');
  });
  it('says person or people', () => {
    expect(peopleText(1)).toBe('1 person');
    expect(peopleText(0)).toBe('0 people');
    expect(peopleText(4)).toBe('4 people');
  });
  it('formats clock times', () => {
    expect(formatClock(new Date(2026, 0, 1, 19, 42).getTime())).toBe('7:42 pm');
    expect(formatClock(new Date(2026, 0, 1, 0, 5).getTime())).toBe('12:05 am');
    expect(formatClock(new Date(2026, 0, 1, 12, 0).getTime())).toBe('12:00 pm');
  });
  it('checks minutes per reading', () => {
    expect(isValidMinutes(1)).toBe(true);
    expect(isValidMinutes(240)).toBe(true);
    expect(isValidMinutes(0)).toBe(false);
    expect(isValidMinutes(241)).toBe(false);
    expect(isValidMinutes(2.5)).toBe(false);
    expect(isValidMinutes('5')).toBe(false);
  });
});

describe('reading database values', () => {
  it('reads timestamps and falls back to the given time', () => {
    expect(millisOf({ toMillis: () => 123 })).toBe(123);
    expect(millisOf(55)).toBe(55);
    expect(millisOf(null, 9)).toBe(9);
    expect(millisOf({}, 9)).toBe(9);
  });
  it('parses an entry', () => {
    const entry = parseEntry('u1', {
      name: 'Sam',
      nameKey: 'sam',
      ticketId: 'abcdefghij',
      joinedAt: { toMillis: () => 100 },
      status: 'serving',
      calledAt: { toMillis: () => 200 },
    });
    expect(entry).toEqual({
      uid: 'u1',
      name: 'Sam',
      nameKey: 'sam',
      ticketId: 'abcdefghij',
      joinedAt: 100,
      status: 'serving',
      calledAt: 200,
      doneAt: null,
    });
  });
  it('rejects entries with no valid status', () => {
    expect(parseEntry('u1', undefined)).toBeNull();
    expect(parseEntry('u1', { status: 'weird' })).toBeNull();
  });
  it('parses settings with defaults', () => {
    expect(parseSettings(undefined)).toEqual({ open: true, minutesPerReading: 10 });
    expect(parseSettings({ open: false, minutesPerReading: 15 })).toEqual({
      open: false,
      minutesPerReading: 15,
    });
    expect(parseSettings({ open: true, minutesPerReading: 9999 }).minutesPerReading).toBe(10);
  });
});
