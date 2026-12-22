import {ChangeDetectorRef, Component, OnDestroy, OnInit, signal, viewChildren} from '@angular/core';
import {FormBuilder, FormControl, ReactiveFormsModule} from '@angular/forms';
import {Subject} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';

import {GlobalSettings} from '../../models/GlobalSettings';
import {NotificationService} from '../../services/notification-service.service';
import {SettingsService} from '../../services/settings.service';
import {HasUnsavedChanges} from '../../settings/unsaved-changes/unsaved-changes.service';
import {Duration, DurationInputComponent} from '../../shared/duration-input/duration-input.component';
import {formValue} from '../../shared/number-fields';
import {SaveBarComponent} from '../../shared/save-bar/save-bar.component';
import {durationLabel} from '../duration-label';
import {EntryListComponent} from '../entry-list/entry-list.component';
import {countProblems, EntryProblems, findSourceProblems, findWebsiteProblems} from '../entry-list/entry-problems';

/** What the backend uses when no interval is stored. */
const DEFAULT_TIMER: Duration = {days: 0, hours: 6, minutes: 0, seconds: 0};

@Component({
  selector: 'app-admin-blacklist',
  standalone: true,
  imports: [ReactiveFormsModule, DurationInputComponent, EntryListComponent, SaveBarComponent],
  templateUrl: './admin-blacklist.component.html',
  styles: 'app-entry-list + .setting-row { border-top: 1px solid var(--ui-line-soft); }',
})
export class AdminBlacklistComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly form;
  readonly saving = signal(false);
  readonly loadedSettings = signal<GlobalSettings | undefined>(undefined);
  sourceProblems: EntryProblems = [];
  websiteProblems: EntryProblems = [];

  private savedValue = '';
  private readonly entryLists = viewChildren(EntryListComponent);
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private changeDetector: ChangeDetectorRef,
    private settingsService: SettingsService,
    private notification: NotificationService
  ) {
    this.form = this.fb.nonNullable.group({
      blacklist_timer: new FormControl<Duration>(DEFAULT_TIMER, {nonNullable: true}),
      blacklist_sources: this.fb.nonNullable.array<string>([]),
      website_blacklist: this.fb.nonNullable.array<string>([]),
    });
  }

  ngOnInit(): void {
    this.form.valueChanges
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.updateProblems());

    this.settingsService.settings$
      .pipe(
        filter((settings): settings is GlobalSettings => !!settings),
        takeUntil(this.destroy$)
      )
      .subscribe(settings => {
        this.loadedSettings.set(settings);
        if (!this.hasUnsavedChanges()) {
          this.resetForm();
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty && (formValue(this.form) !== this.savedValue || this.entryLists().some(list => list.hasDraft()));
  }

  get problemCount(): number {
    return countProblems(this.sourceProblems, this.websiteProblems);
  }

  /** Only shown when the field alone does not say it: no interval, or one that is no round number. */
  get refreshIntervalHint(): string {
    const label = durationLabel(this.form.controls.blacklist_timer.value);
    if (!label) {
      return `Not set. Maglane uses the default, every ${durationLabel(DEFAULT_TIMER)}.`;
    }
    return label.split(' ').length > 2 ? `Every ${label}.` : '';
  }

  /** What saving does beyond storing the lists. */
  get saveMessage(): string {
    const saved = this.loadedSettings();
    const [sources, websites] = this.entryLists().map(list => list.contents());
    const adds = (entries: string[] = [], stored: string[] = []) => entries.some(entry => !stored.includes(entry));
    if (adds(websites, saved?.website_blacklist)) {
      return 'Saving also removes judges and scrape sources on blocked websites from every workspace.';
    }
    return adds(sources, saved?.blacklist_sources)
      ? 'New lists are downloaded as soon as you save.'
      : 'You have unsaved changes.';
  }

  discardChanges(): void {
    this.resetForm();
    this.entryLists().forEach(list => list.clearDraft());
  }

  onSubmit(): void {
    if (this.saving() || !this.loadedSettings() || this.form.invalid || this.problemCount) {
      return;
    }

    this.saving.set(true);
    this.settingsService.saveGlobalSettings(this.form.getRawValue())
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (resp) => {
          this.notification.showSuccess(resp?.message ?? 'Settings saved');
          // The service has already pushed the saved settings back through settings$.
          this.resetForm();
        },
        error: (err) => {
          console.error('Error saving blacklist settings:', err);
          const reason = err?.error?.message ?? err?.error?.error ?? 'Unknown error';
          // Global judges, sources and the IP lookup may not use a blocked website; name the ones that do.
          const conflicts = Object.values<string[]>(err?.error?.blocked_websites ?? {}).flat();
          this.notification.showError('Failed to save blacklist settings: '
            + (conflicts.length ? `${reason}: ${conflicts.join(', ')}` : reason));
        }
      });
  }

  private updateProblems(): void {
    const {blacklist_sources, website_blacklist} = this.form.getRawValue();
    this.sourceProblems = findSourceProblems(blacklist_sources, website_blacklist);
    this.websiteProblems = findWebsiteProblems(website_blacklist);
    this.changeDetector.markForCheck();
  }

  private resetForm(): void {
    const settings = this.loadedSettings();
    const {blacklist_timer, blacklist_sources, website_blacklist} = this.form.controls;
    const timer = settings?.blacklist_timer ?? DEFAULT_TIMER;
    blacklist_timer.reset({
      days: timer.days ?? 0,
      hours: timer.hours ?? 0,
      minutes: timer.minutes ?? 0,
      seconds: timer.seconds ?? 0,
    }, {emitEvent: false});

    for (const [list, entries] of [
      [blacklist_sources, settings?.blacklist_sources],
      [website_blacklist, settings?.website_blacklist],
    ] as const) {
      list.clear({emitEvent: false});
      (entries ?? [])
        .filter(entry => entry.trim().length > 0)
        .forEach(entry => list.push(this.fb.nonNullable.control(entry), {emitEvent: false}));
    }
    this.savedValue = formValue(this.form);
    this.form.markAsPristine();
    this.updateProblems();
  }
}
