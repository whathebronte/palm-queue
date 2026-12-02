/** The reader guide: one short card per step. */
export interface GuideStep {
  text: string;
  detail?: string;
}

export const READER_GUIDE: readonly GuideStep[] = [
  {
    text: 'Welcome, reader.',
    detail: 'This screen runs the line. People join on their own phones, and only you can see names.',
  },
  {
    text: 'Tap Next person when a reading ends.',
    detail:
      'It finishes the current reading and calls the next person. Their phone says it is their turn.',
  },
  {
    text: 'Tap Call to take someone out of order.',
    detail:
      'If someone you called has not turned up, tap Call on the next person. Both show in Now reading. Tap Done beside each one when their reading ends. Next person finishes everyone in Now reading.',
  },
  { text: 'Use the arrows to move people, and Remove for no-shows.' },
  {
    text: 'Add names for anyone without a phone.',
    detail:
      'Paste a paper list, one name per line. Choose Front for people who were waiting before this page opened.',
  },
  {
    text: 'Close sign-ups when you are full.',
    detail: 'People already in line keep their place. Open again anytime.',
  },
  {
    text: 'Put the QR on your table.',
    detail: 'Tap Show QR for the table. Guests scan it to join, and the screen stays on.',
  },
  {
    text: "You're ready.",
    detail: 'Lock this device when you are done. Tap How it works to see this again.',
  },
];

const SEEN_KEY = 'tarotqueue.readerGuideSeen';

/** Has this device already seen the guide? Never throws (storage can be blocked). */
export function guideSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers on this device that the guide has been seen. Never throws. */
export function markGuideSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Storage is blocked. The guide may show again next visit, which is harmless.
  }
}
