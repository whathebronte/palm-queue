import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormField, form, max, min, required, validate } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { Entry } from '../../models/queue.model';
import { AuthService } from '../../services/auth.service';
import {
  MAX_ADD_AT_ONCE,
  formatClock,
  isValidMinutes,
  peopleText,
} from '../../services/queue-math';
import { ReaderService } from '../../services/reader.service';
import { AppHeader } from '../../shared/app-header';
import { AppCredit } from '../../shared/credit';
import { AppIcon } from '../../shared/icon';
import { guideSeen, markGuideSeen } from '../../data/reader-guide';
import { AddWhere } from '../../services/queue-math';
import { ReaderTour } from './reader-tour';
import { askConfirm } from '../../shared/confirm-dialog';

const WRITE_FAILED = 'Could not update the line. Check your connection and try again.';

/** The palm reader's private screen: the link alone unlocks it, then the whole line. */
@Component({
  selector: 'app-reader-page',
  imports: [
    AppCredit,
    AppHeader,
    AppIcon,
    FormField,
    ReaderTour,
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
  private readonly router = inject(Router);
  private readonly linkKey = inject(ActivatedRoute).snapshot.paramMap.get('linkKey') ?? '';

  protected readonly linkError = signal<string | null>(null);
  protected readonly slow = signal(false);
  private unlockAttempted = false;
  private wasUnlocked = false;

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
  protected readonly view = computed<'error' | 'loading' | 'locked' | 'reader'>(() => {
    if (this.errorText()) return 'error';
    if (this.linkError()) return 'locked';
    if (!this.reader.sessionChecked()) return 'loading';
    if (!this.reader.isReader()) return 'loading';
    return this.reader.entriesLoaded() && this.reader.settingsLoaded() ? 'reader' : 'loading';
  });

  protected readonly waitingText = computed(() => peopleText(this.reader.waiting().length));
  /** True for a moment after Next person, so a double tap cannot skip someone. */
  protected readonly cooling = signal(false);
  protected readonly canNext = computed(
    () => this.reader.serving().length > 0 || this.reader.waiting().length > 0,
  );
  protected readonly nextLabel = computed(() => {
    const first = this.reader.waiting()[0];
    if (first) return `Next: ${first.name}`;
    return this.reader.serving().length > 0 ? 'Finish current reading' : 'Next person';
  });

  protected readonly clock = formatClock;

  // Reader guide: opens by itself the first time this device is unlocked.
  protected readonly guideOpen = signal(false);
  private guideChecked = false;

  // Add names card.
  protected readonly addText = signal('');
  protected readonly addWhere = signal<AddWhere>('end');
  protected readonly addMessage = signal<string | null>(null);
  protected readonly addFailed = signal(false);
  /** True while a list of names is being saved. A long list on a slow connection takes a while. */
  protected readonly adding = signal(false);
  protected readonly maxAdd = MAX_ADD_AT_ONCE;

  constructor() {
    // The private link is the key: unlock this device with it, no PIN.
    effect(() => {
      if (!this.reader.sessionChecked()) return;
      if (this.reader.isReader()) {
        this.wasUnlocked = true;
        return;
      }
      // Locked, here, in another tab or from the Firebase console. The link in the address bar is
      // the key, so staying here would unlock the device again.
      if (this.wasUnlocked) {
        void this.router.navigate(['/'], { replaceUrl: true });
        return;
      }
      if (this.unlockAttempted) return;
      this.unlockAttempted = true;
      void this.reader.unlock(this.linkKey).then((message) => {
        if (message) this.linkError.set(message);
      });
    });

    effect(() => {
      if (this.view() !== 'reader' || this.guideChecked) return;
      this.guideChecked = true;
      if (!guideSeen()) this.guideOpen.set(true);
    });

    // Keep the toggle in step with the saved setting (including changes made elsewhere).
    effect(() => {
      if (this.reader.settingsLoaded()) this.isOpen.set(this.reader.settings().open);
    });

    effect(() => {
      if (!this.reader.settingsLoaded()) {
        this.settingsFilled = false;
        return;
      }
      if (this.settingsFilled) return;
      const s = this.reader.settings();
      this.settingsModel.set({ minutes: s.minutesPerReading });
      this.settingsFilled = true;
    });

    const timer = setTimeout(() => this.slow.set(true), 12000);
    inject(DestroyRef).onDestroy(() => clearTimeout(timer));
  }

  protected reload(): void {
    location.reload();
  }

  protected async lock(): Promise<void> {
    const ok = await askConfirm(this.dialog, {
      title: 'Lock this device?',
      message: 'You will need the reader link again to open the reader screen on this device.',
      confirm: 'Lock this device',
    });
    if (ok) await this.report(this.reader.lock());
  }

  protected async next(): Promise<void> {
    if (this.cooling()) return;
    this.cooling.set(true);
    // The timer always runs, even if the write fails, so the button can never stay stuck.
    setTimeout(() => this.cooling.set(false), 1500);
    await this.report(this.reader.next());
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

  /** Saves the minutes. The open/closed toggle saves by itself, so it is not part of this. */
  protected async saveSettings(event: Event): Promise<void> {
    event.preventDefault();
    if (this.reader.busy() || this.settingsForm().invalid()) return;
    const ok = await this.reader.saveSettings({
      open: this.reader.settings().open,
      minutesPerReading: this.settingsModel().minutes,
    });
    this.snackBar.open(ok ? 'Settings saved' : WRITE_FAILED, 'OK', { duration: 4000 });
  }

  /** Saves the open/closed choice the moment the toggle is flipped. Puts it back if that fails. */
  protected async toggleOpen(open: boolean): Promise<void> {
    const before = this.reader.settings();
    this.isOpen.set(open);
    const ok = await this.reader.saveSettings({ ...before, open });
    if (!ok) {
      this.isOpen.set(before.open);
      this.snackBar.open(WRITE_FAILED, 'OK', { duration: 6000 });
    }
  }

  protected onAddInput(event: Event): void {
    this.addText.set((event.target as HTMLTextAreaElement).value);
    this.addMessage.set(null);
  }

  protected setWhere(where: AddWhere): void {
    this.addWhere.set(where);
  }

  protected async addNames(): Promise<void> {
    if (this.reader.busy()) return;
    const lines = this.addText().split(/\r?\n/);
    this.addMessage.set(null);
    this.adding.set(true);
    const result = await this.reader.addNames(lines, this.addWhere());
    this.adding.set(false);
    this.addFailed.set(!result.ok);
    const parts: string[] = [];
    if (result.added > 0) parts.push(`Added ${peopleText(result.added)}.`);
    else if (result.ok) parts.push('Nobody was added.');
    if (result.skipped.length > 0) {
      const why = {
        duplicate: 'already in line',
        invalid: 'not a usable name',
        'too many': `over the limit of ${MAX_ADD_AT_ONCE}`,
      };
      for (const reason of ['duplicate', 'invalid', 'too many'] as const) {
        const names = result.skipped.filter((x) => x.reason === reason).map((x) => x.name);
        if (names.length > 0) parts.push(`Skipped (${why[reason]}): ${names.join(', ')}.`);
      }
    }
    if (!result.ok) {
      // A write that timed out may still go through once the connection is back, hence "may".
      parts.push(
        'The names still in the box may not be saved yet. Check your connection and tap Add again. Anyone already in line is skipped.',
      );
    }
    this.addMessage.set(parts.join(' '));
    if (result.added > 0 || !result.ok) this.addText.set(result.left.join('\n'));
  }

  protected moveUp(entry: Entry): Promise<void> {
    return this.report(this.reader.moveUp(entry));
  }

  protected moveDown(entry: Entry): Promise<void> {
    return this.report(this.reader.moveDown(entry));
  }

  protected showQr(): void {
    void this.router.navigate(['/reader', this.linkKey, 'qr']);
  }

  protected openGuide(): void {
    this.guideOpen.set(true);
  }

  protected closeGuide(): void {
    this.guideOpen.set(false);
    markGuideSeen();
  }

  /** Shows the failure message if a write did not go through. */
  private async report(result: Promise<boolean>): Promise<void> {
    const ok = await result;
    if (!ok) this.snackBar.open(WRITE_FAILED, 'OK', { duration: 6000 });
  }
}
