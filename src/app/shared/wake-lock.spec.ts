import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenWake } from './wake-lock';

describe('ScreenWake', () => {
  let requests: number;
  let releases: number;

  beforeEach(() => {
    requests = 0;
    releases = 0;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: vi.fn(async () => {
          requests++;
          const sentinel = {
            released: false,
            release: async () => {
              releases++;
              sentinel.released = true;
            },
          };
          return sentinel;
        }),
      },
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    Reflect.deleteProperty(navigator, 'userAgent');
    vi.restoreAllMocks();
  });

  /** Lets the lock request and the video's play attempt finish. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  const pretendBrowser = (userAgent: string): void => {
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: userAgent });
  };

  it('asks the phone to keep the screen on when it starts', async () => {
    const wake = new ScreenWake();
    wake.start();
    await Promise.resolve();
    expect(requests).toBe(1);
    wake.stop();
  });

  it('asks again when the app comes back after being hidden', async () => {
    const wake = new ScreenWake();
    wake.start();
    await Promise.resolve();
    // The browser releases the lock when the page is hidden.
    (
      await (navigator.wakeLock.request as ReturnType<typeof vi.fn>).mock.results[0].value
    ).released = true;
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(requests).toBe(2);
    wake.stop();
  });

  it('lets go of the lock when it stops', async () => {
    const wake = new ScreenWake();
    wake.start();
    await Promise.resolve();
    wake.stop();
    await Promise.resolve();
    expect(releases).toBe(1);
  });

  it('does nothing, and does not crash, where wake locks are unsupported', () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    const wake = new ScreenWake();
    expect(() => {
      wake.start();
      wake.stop();
    }).not.toThrow();
  });

  it('does not play the backup video where the screen lock works (Safari)', async () => {
    pretendBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1');
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const wake = new ScreenWake();
    wake.start();
    await settle();
    expect(play).not.toHaveBeenCalled();
    wake.stop();
  });

  it('plays the silent video on Chrome for iPhone, starting on the first tap', async () => {
    pretendBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0 Mobile/15E148');
    // The phone refuses the first try, which has no tap behind it, then allows it.
    const play = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(new DOMException('needs a tap', 'NotAllowedError'))
      .mockResolvedValue(undefined);
    const wake = new ScreenWake();
    wake.start();
    await settle();
    expect(play).toHaveBeenCalledTimes(1);

    document.body.dispatchEvent(new Event('click', { bubbles: true }));
    await settle();
    expect(play).toHaveBeenCalledTimes(2);

    // Once it is playing, later taps leave it alone.
    document.body.dispatchEvent(new Event('click', { bubbles: true }));
    await settle();
    expect(play).toHaveBeenCalledTimes(2);
    wake.stop();
  });

  it('falls back to the silent video where screen locks are unsupported', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const wake = new ScreenWake();
    wake.start();
    await settle();
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.instances[0]).toBeInstanceOf(HTMLVideoElement);
    expect((play.mock.instances[0] as HTMLVideoElement).loop).toBe(false);
    wake.stop();
  });

  it('stops the silent video when it stops', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    const wake = new ScreenWake();
    wake.start();
    await settle();
    wake.stop();
    expect(pause).toHaveBeenCalledTimes(1);
  });
});
