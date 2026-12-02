import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  FormField,
  form,
  max,
  maxLength,
  min,
  pattern,
  required,
  validate,
} from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute } from '@angular/router';
import { Entry } from '../../models/queue.model';
import { AuthService } from '../../services/auth.service';
import { formatClock, isValidMinutes, peopleText } from '../../services/queue-math';
import { ReaderService } from '../../services/reader.service';
import { AppHeader } from '../../shared/app-header';
import { askConfirm } from '../../shared/confirm-dialog';

const WRITE_FAILED = 'Could not update the line. Check your connection and try again.';

/** The tarot reader's private screen: PIN, then the whole line with controls. */
@Component({
  selector: 'app-reader-page',
  imports: [
    AppHeader,
    FormField,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
  ],
  templateUrl: './reader-page.html',
  styleUrl: './reader-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReaderPage {
  protected readonly reader = inject(ReaderService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly linkKey = inject(ActivatedRoute).snapshot.paramMap.get('linkKey') ?? '';

  protected readonly pinError = signal<string | null>(null);
  protected readonly slow = signal(false);

  private readonly pinModel = signal({ pin: '' });
  protected readonly pinForm = form(this.pinModel, (p) => {
    required(p.pin);
    pattern(p.pin, /^\d{6}$/);
    maxLength(p.pin, 6);
  });

  // Settings form: the toggle is a plain signal, the minutes use a form field.
  protected readonly isOpen = signal(true);
  private readonly settingsModel = signal({ minutes: 10 });
  protected readonly settingsForm = form(this.settingsModel, (p) => {
    required(p.minutes);
    min(p.minutes, 1);
    max(p.minutes, 240);
    validate(p.minutes, ({ value }) => (isValidMinutes(value()) ? undefined : { kind: 'minutes' }));
  });
  /** Set once the saved settings have been copied into the form (so typing is never overwritten). */
  private settingsFilled = false;

  protected readonly errorText = computed(() => this.auth.error() ?? this.reader.error());
  protected readonly view = computed<'error' | 'loading' | 'pin' | 'reader'>(() => {
    if (this.errorText()) return 'error';
    if (!this.reader.sessionChecked()) return 'loading';
    if (!this.reader.isReader()) return 'pin';
    return this.reader.entriesLoaded() && this.reader.settingsLoaded() ? 'reader' : 'loading';
  });

  protected readonly waitingText = computed(() => peopleText(this.reader.waiting().length));
  protected readonly canNext = computed(
    () => this.reader.serving().length > 0 || this.reader.waiting().length > 0,
  );
  protected readonly nextLabel = computed(() => {
    const waiting = this.reader.waiting().length;
    return waiting === 0 ? 'Finish current reading' : 'Next person';
  });

  protected readonly clock = formatClock;

  constructor() {
    effect(() => {
      if (!this.reader.settingsLoaded()) {
        this.settingsFilled = false;
        return;
      }
      if (this.settingsFilled) return;
      const s = this.reader.settings();
      this.isOpen.set(s.open);
      this.settingsModel.set({ minutes: s.minutesPerReading });
      this.settingsFilled = true;
    });

    const timer = setTimeout(() => this.slow.set(true), 12000);
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }

  protected reload(): void {
    location.reload();
  }

  protected async unlock(event: Event): Promise<void> {
    event.preventDefault();
    if (this.reader.busy() || this.pinForm().invalid()) return;
    this.pinError.set(null);
    this.pinError.set(await this.reader.unlock(this.linkKey, this.pinModel().pin));
  }

  protected async lock(): Promise<void> {
    const ok = await askConfirm(this.dialog, {
      title: 'Lock this device?',
      message: 'You will need the PIN again to open the reader screen on this device.',
      confirm: 'Lock this device',
    });
    if (ok) await this.report(this.reader.lock());
  }

  protected next(): Promise<void> {
    return this.report(this.reader.next());
  }

  protected call(entry: Entry): Promise<void> {
    return this.report(this.reader.call(entry));
  }

  protected finish(entry: Entry): Promise<void> {
    return this.report(this.reader.finish(entry));
  }

  protected async remove(entry: Entry): Promise<void> {
    const ok = await askConfirm(this.dialog, {
      title: `Remove ${entry.name}?`,
      message: 'They are taken out of the line and will need to join again.',
      confirm: 'Remove',
    });
    if (ok) await this.report(this.reader.remove(entry));
  }

  protected async saveSettings(event: Event): Promise<void> {
    event.preventDefault();
    if (this.reader.busy() || this.settingsForm().invalid()) return;
    const ok = await this.reader.saveSettings({
      open: this.isOpen(),
      minutesPerReading: this.settingsModel().minutes,
    });
    this.snackBar.open(ok ? 'Settings saved' : WRITE_FAILED, 'OK', { duration: 4000 });
  }

  /** Shows the failure message if a write did not go through. */
  private async report(result: Promise<boolean>): Promise<void> {
    const ok = await result;
    if (!ok) this.snackBar.open(WRITE_FAILED, 'OK', { duration: 6000 });
  }
}
