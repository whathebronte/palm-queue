import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * A small "bring a friend" QR code on the guest page, so someone already in line can
 * let a friend scan their screen and join on their own phone. Uses the same pre-made
 * image as the table display (join-qr.svg), so it can never fail to draw.
 */
@Component({
  selector: 'app-share-qr',
  template: `
    <aside class="share" aria-label="Invite a friend">
      <img
        src="join-qr.svg"
        width="132"
        height="132"
        alt="QR code to join the tarot reading line"
      />
      <div>
        <strong>Bring a friend</strong>
        <p>They can scan this with their phone camera to join the&nbsp;line.</p>
      </div>
    </aside>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 8px;
    }
    .share {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 14px;
      border: 1px solid var(--tq-line);
      border-radius: 18px;
      background: #ffffff;
    }
    img {
      flex: none;
      width: 132px;
      height: 132px;
      display: block;
    }
    strong {
      display: block;
      font-size: 1rem;
      color: var(--tq-ink);
    }
    p {
      margin: 4px 0 0;
      font-size: 0.85rem;
      color: var(--tq-muted);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShareQr {}
