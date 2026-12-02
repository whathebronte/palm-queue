/**
 * Browsers on iPhone other than Safari: Chrome, Firefox, Edge, Opera and the Google app.
 * They accept the request to keep the screen on but do not pass it on to the phone.
 */
const IOS_OTHER_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//;

/** Six seconds of silent, black video, served next to the app. */
const SILENT_VIDEO = 'keep-awake.mp4';

/** How far into the clip it gets before rewinding, so it never reaches the end and stops. */
const REWIND_AFTER_S = 4;

interface AudioSessionNavigator {
  audioSession?: { type: string };
}

/**
 * Keeps the phone's screen from dimming and locking while someone is reading a card.
 * It only works while the page is open, and quietly does nothing on browsers without support.
 * The browser drops the lock whenever the app is hidden, so it is asked for again on return.
 *
 * Where the browser's own screen lock cannot be trusted (Chrome on iPhone, for one), a tiny
 * silent video plays out of sight instead, because phones stay awake while a video plays.
 * Phones only let it play after a tap, so it starts on the first tap anywhere in the game.
 */
export class ScreenWake {
  private sentinel: WakeLockSentinel | null = null;
  private video: HTMLVideoElement | null = null;
  private wanted = false;
  private readonly onVisible = (): void => {
    if (this.wanted && document.visibilityState === 'visible') void this.request();
  };
  private readonly onTap = (): void => this.playVideo();

  start(): void {
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVisible);
    void this.request();
  }

  stop(): void {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisible);
    this.waitForTap(false);
    void this.sentinel?.release().catch(() => undefined);
    this.sentinel = null;
    if (this.video) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      this.video = null;
    }
  }

  private async request(): Promise<void> {
    const locked = await this.lock();
    if (!this.wanted) return;
    if (!locked || IOS_OTHER_BROWSER.test(navigator.userAgent)) {
      this.video ??= makeSilentVideo();
      this.playVideo();
    }
  }

  /** Asks the browser for its screen lock. Resolves true if the browser said yes. */
  private async lock(): Promise<boolean> {
    try {
      if (!this.sentinel || this.sentinel.released) {
        this.sentinel = (await navigator.wakeLock?.request('screen')) ?? null;
      }
    } catch {
      // Not supported, or the phone is in battery saver.
      this.sentinel = null;
    }
    if (!this.wanted) {
      void this.sentinel?.release().catch(() => undefined);
      this.sentinel = null;
    }
    return this.sentinel !== null;
  }

  private playVideo(): void {
    const video = this.video;
    if (!video || !this.wanted) return;
    Promise.resolve(video.play()).then(
      () => this.waitForTap(false),
      // Not allowed yet: try again inside the next tap, which phones accept.
      () => this.waitForTap(true),
    );
  }

  private waitForTap(on: boolean): void {
    for (const type of ['touchend', 'click']) {
      if (on) document.addEventListener(type, this.onTap, { capture: true, passive: true });
      else document.removeEventListener(type, this.onTap, { capture: true });
    }
  }
}

function makeSilentVideo(): HTMLVideoElement {
  // Let the silent sound mix with anything already playing, so it does not stop someone's music.
  const session = (navigator as Navigator & AudioSessionNavigator).audioSession;
  if (session) session.type = 'ambient';

  const video = document.createElement('video');
  // It is never added to the page, so nobody sees it and screen readers never meet it.
  video.setAttribute('playsinline', '');
  video.setAttribute('title', 'Keep screen awake');
  video.disableRemotePlayback = true;
  video.preload = 'auto';
  video.src = SILENT_VIDEO;
  // Phones ignore muted or looping videos when deciding to stay awake, so it rewinds by hand.
  video.addEventListener('timeupdate', () => {
    if (video.currentTime > REWIND_AFTER_S) video.currentTime = 0;
  });
  video.addEventListener('ended', () => {
    video.currentTime = 0;
    void video.play().catch(() => undefined);
  });
  return video;
}
