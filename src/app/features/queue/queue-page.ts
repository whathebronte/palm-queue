import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { NAME_MAX_LENGTH, cleanName, isValidName } from '../../models/queue.model';
import { AuthService } from '../../services/auth.service';
import { formatMinutes, peopleText } from '../../services/queue-math';
import { QueueService } from '../../services/queue.service';
import { AppHeader } from '../../shared/app-header';
import { askConfirm } from '../../shared/confirm-dialog';
import { ShareQr } from '../../shared/share-qr';
import { AppCredit } from '../../shared/credit';
import { AppIcon } from '../../shared/icon';

const BASE_TITLE = 'Tarot Queue';

/** What the visitor sees: join, wait, their turn, or done. */
@Component({
  selector: 'app-queue-page',
  imports: [
    AppCredit,
    ShareQr,
    AppHeader,
    AppIcon,
    FormField,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './queue-page.html',
  styleUrl: './queue-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QueuePage {
  protected readonly queue = inject(QueueService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly title = inject(Title);

  protected readonly joinError = signal<string | null>(null);
  /** True after the reader took this guest off the line (not after they left on purpose). */
  protected readonly removedNotice = signal(false);
  protected readonly removedText =
    'The reader took you off the line. Ask them if this was a mistake.';
  /** Set before this phone leaves the line, so that is never mistaken for a removal. */
  private leaving = false;
  private wasActive = false;
  private buzzed = false;
  protected readonly rejoining = signal(false);
  /** True if loading is taking suspiciously long (probably no connection). */
  protected readonly slow = signal(false);

  private readonly model = signal({ name: '' });
  protected readonly nameForm = form(this.model, (p) => {
    required(p.name);
    maxLength(p.name, NAME_MAX_LENGTH);
    validate(p.name, ({ value }) =>
      isValidName(cleanName(value())) ? undefined : { kind: 'name' },
    );
  });

  protected readonly errorText = computed(() => this.auth.error() ?? this.queue.error());

  protected readonly view = computed<
    'error' | 'loading' | 'waiting' | 'serving' | 'done' | 'closed' | 'join'
  >(() => {
    if (this.errorText()) return 'error';
    if (!this.queue.loaded()) return 'loading';
    const entry = this.queue.entry();
    if (entry?.status === 'waiting') return 'waiting';
    if (entry?.status === 'serving') return 'serving';
    if (entry?.status === 'done' && !this.rejoining()) return 'done';
    return this.queue.settings().open ? 'join' : 'closed';
  });

  protected readonly name = computed(() => this.queue.entry()?.name ?? '');
  protected readonly nearlyUp = computed(() => {
    const p = this.queue.position();
    return p !== null && p <= 2;
  });

  /** "5 people waiting, about 50 min" for someone about to join. */
  protected readonly newcomerText = computed(() => {
    const n = this.queue.waitingCount();
    if (n === 0) return 'Nobody is waiting right now. You would be\u00a0first.';
    return `${peopleText(n)} waiting, about ${formatMinutes(this.queue.estimateForNewcomer())}`;
  });

  /** "2 people ahead of you, about 20 min", or "You are next" at the front. */
  protected readonly aheadText = computed(() => {
    const ahead = this.queue.ahead();
    if (ahead === null) return '';
    if (ahead === 0) return 'You are next';
    return `${peopleText(ahead)} ahead of you, about ${formatMinutes(this.queue.estimate() ?? 0)}`;
  });

  constructor() {
    // The place in the browser tab, so it shows when the page is in the background.
    effect(() => {
      const view = this.view();
      const position = this.queue.position();
      if (view === 'serving') this.title.setTitle(`Your turn! ${BASE_TITLE}`);
      else if (view === 'waiting' && position !== null)
        this.title.setTitle(`(#${position}) ${BASE_TITLE}`);
      else this.title.setTitle(BASE_TITLE);
    });

    // Tell a guest who was waiting or being read when their spot disappears without them leaving.
    effect(() => {
      if (!this.queue.loaded()) return;
      const status = this.queue.entry()?.status;
      const active = status === 'waiting' || status === 'serving';
      if (active) {
        this.removedNotice.set(false);
      } else if (this.wasActive && status === undefined) {
        if (!this.leaving) this.removedNotice.set(true);
        this.leaving = false;
      }
      this.wasActive = active;
    });

    // A short buzz the first time it becomes their turn. Not every phone supports it.
    effect(() => {
      if (this.view() !== 'serving' || this.buzzed) return;
      this.buzzed = true;
      try {
        if ('vibrate' in navigator) navigator.vibrate([200, 100, 200]);
      } catch {
        // Vibration is only a nicety.
      }
    });

    const timer = setTimeout(() => this.slow.set(true), 12000);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      this.title.setTitle(BASE_TITLE);
    });
  }

  protected reload(): void {
    location.reload();
  }

  protected joinAgain(): void {
    this.model.set({ name: this.name() });
    this.joinError.set(null);
    this.rejoining.set(true);
  }

  protected async join(event: Event): Promise<void> {
    event.preventDefault();
    if (this.queue.busy() || this.nameForm().invalid()) return;
    this.joinError.set(null);
    const message = await this.queue.join(this.model().name);
    this.joinError.set(message);
    if (!message) this.rejoining.set(false);
  }

  protected async leave(): Promise<void> {
    if (this.queue.busy()) return;
    const ok = await askConfirm(this.dialog, {
      title: 'Leave the line?',
      message: 'You will lose your place. You can join again, but you will go to the back.',
      confirm: 'Leave the line',
    });
    if (!ok) return;
    this.leaving = true;
    const message = await this.queue.leave();
    if (message) {
      this.leaving = false;
      this.joinError.set(message);
    }
  }
}
