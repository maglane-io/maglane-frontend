import {formatDate} from '@angular/common';
import {ChangeDetectorRef, Component, computed, inject, LOCALE_ID, OnDestroy, OnInit, signal} from '@angular/core';
import {FormBuilder, FormControl, ReactiveFormsModule} from '@angular/forms';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {Subject} from 'rxjs';
import {filter, takeUntil} from 'rxjs/operators';

import {GlobalSettings} from '../../../models/GlobalSettings';
import {NotificationService} from '../../../services/notification-service.service';
import {SettingsService} from '../../../services/settings.service';
import {HasUnsavedChanges} from '../../../settings/unsaved-changes/unsaved-changes.service';
import {TIMESTAMP_FORMAT} from '../../../shared/date-formats';
import {Duration, DurationInputComponent, durationToSeconds, secondsToDuration} from '../../../shared/duration-input/duration-input.component';
import {SaveBarComponent} from '../../../shared/save-bar/save-bar.component';
import {PasswordComponent} from '../../../shared/ui/password.component';
import {PluginHeaderComponent} from '../plugin-header/plugin-header.component';

type GeoliteSettings = GlobalSettings['plugins']['geolite'];

const DAY_MS = 24 * 60 * 60 * 1000;
/** A database older than this counts as out of date, unless the update interval is longer. */
const STALE_AFTER_MS = 7 * DAY_MS;

/** How often the backend updates the database: every day when no interval is stored. */
function updateIntervalMs(geolite: GeoliteSettings): number {
  return durationToSeconds(geolite.update_timer) * 1000 || DAY_MS;
}

@Component({
  selector: 'app-plugin-geolite',
  standalone: true,
  imports: [DurationInputComponent, HlmSwitch, PasswordComponent, PluginHeaderComponent, ReactiveFormsModule, SaveBarComponent],
  templateUrl: './plugin-geolite.component.html',
  styleUrl: '../plugin-detail.scss'
})
export class PluginGeoliteComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  private readonly locale = inject(LOCALE_ID);
  readonly form;
  saved = signal<GeoliteSettings | null>(null);
  saving = signal(false);

  /** Days since the last download when the database is out of date, otherwise null. */
  staleDays = computed<number | null>(() => {
    const saved = this.saved();
    if (!saved?.enabled || !saved.api_key?.trim() || !saved.last_updated_at) {
      return null;
    }
    const age = Date.now() - Date.parse(saved.last_updated_at);
    const limit = saved.auto_update
      ? Math.max(STALE_AFTER_MS, updateIntervalMs(saved) + DAY_MS)
      : STALE_AFTER_MS;
    return age > limit ? Math.floor(age / DAY_MS) : null;
  });

  /** When the database was downloaded and when that happens next, from the saved settings. */
  databaseStatus = computed(() => {
    const saved = this.saved();
    const last = saved?.last_updated_at ? Date.parse(saved.last_updated_at) : null;
    if (last === null) {
      return 'Not downloaded yet.';
    }
    const updated = `Updated ${this.timestamp(last)}.`;
    if (!saved?.auto_update) {
      return updated;
    }
    const next = last + updateIntervalMs(saved);
    return `${updated} Next update ${next <= Date.now() ? 'due now' : this.timestamp(next)}.`;
  });

  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private settingsService: SettingsService,
    private notification: NotificationService,
    private cdr: ChangeDetectorRef
  ) {
    this.form = this.fb.nonNullable.group({
      enabled: false,
      api_key: '',
      auto_update: false,
      update_timer: new FormControl<Duration>({days: 1, hours: 0, minutes: 0, seconds: 0}, {nonNullable: true})
    });
  }

  ngOnInit(): void {
    this.settingsService.settings$
      .pipe(
        filter((settings): settings is GlobalSettings => !!settings),
        takeUntil(this.destroy$)
      )
      .subscribe(settings => this.applySettings(settings.plugins.geolite));
    // The database may have been updated since the settings were loaded.
    this.settingsService.refreshGlobalSettings().subscribe({error: () => {}});
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  get missingKey(): boolean {
    return this.form.value.enabled === true && !this.form.value.api_key?.trim();
  }

  onSubmit(): void {
    if (!this.saved() || this.form.invalid || this.saving()) {
      return;
    }

    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.settingsService.saveGlobalSettings({plugins: {geolite: {...raw, api_key: raw.api_key.trim()}}}).subscribe({
      next: (resp) => {
        this.saving.set(false);
        this.notification.showSuccess(resp.message ?? 'Settings saved');
        this.form.markAsPristine();
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.saving.set(false);
        console.error('Error saving GeoLite settings:', err);
        this.notification.showError('Failed to save GeoLite settings: ' + (err?.error?.message ?? err?.error?.error ?? 'Unknown error'));
      }
    });
  }

  discardChanges(): void {
    const saved = this.saved();
    if (saved) {
      this.patchForm(saved);
    }
  }

  private applySettings(geolite: GeoliteSettings | undefined): void {
    if (!geolite) {
      return;
    }
    this.saved.set(geolite);
    if (!this.form.dirty) {
      this.patchForm(geolite);
    }
  }

  private patchForm(geolite: GeoliteSettings): void {
    this.form.reset({
      enabled: geolite.enabled ?? false,
      api_key: geolite.api_key ?? '',
      auto_update: geolite.auto_update ?? false,
      update_timer: secondsToDuration(updateIntervalMs(geolite) / 1000)
    }, {emitEvent: false});
    this.cdr.markForCheck();
  }

  private timestamp(value: number): string {
    return formatDate(value, TIMESTAMP_FORMAT, this.locale);
  }
}
