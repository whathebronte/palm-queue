/** The reader tour: one coach mark per step, each pointing at a real control. */
export interface GuideStep {
  /** CSS selectors tried in order; the first one found is the target. */
  targets: readonly string[];
  text: string;
  detail?: string;
}

const tour = (name: string) => `[data-tour="${name}"]`;

export const READER_GUIDE: readonly GuideStep[] = [
  {
    targets: [tour('next')],
    text: 'Tap this when a reading ends.',
    detail:
      'It finishes the current reading and calls the next person. Their phone says it is their turn.',
  },
  {
    targets: [tour('serving')],
    text: 'Who is with you right now.',
    detail: 'Tap Done beside them when their reading ends.',
  },
  {
    targets: [tour('call'), tour('waiting')],
    text: 'Tap Call to take someone out of order.',
    detail:
      'If someone you called has not turned up, Call the next person. Both show in Now reading. Next person finishes everyone in Now reading.',
  },
  {
    targets: [tour('waiting')],
    text: 'Arrows move people up or down. Remove is for no-shows.',
  },
  {
    targets: [tour('add')],
    text: 'Add people without a phone.',
    detail:
      'Paste a paper list, one name per line. Choose Front for people who were waiting before this page opened.',
  },
  {
    targets: [tour('signups')],
    text: 'Pause new sign-ups when you are full.',
    detail: 'People already in line keep their place.',
  },
  {
    targets: [tour('qr')],
    text: 'Put a QR on your table.',
    detail: 'Guests scan it to join, and the screen stays on.',
  },
  {
    targets: [tour('lock')],
    text: "You're ready.",
    detail: 'Lock this device when you are done. Tap How it works to see this tour again.',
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
