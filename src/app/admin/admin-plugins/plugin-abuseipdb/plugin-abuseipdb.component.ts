import {ChangeDetectorRef, Component, OnDestroy, OnInit, signal} from '@angular/core';
import {DatePipe} from '@angular/common';
import {FormBuilder, ReactiveFormsModule, Validators} from '@angular/forms';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {interval, Subject} from 'rxjs';
import {filter, startWith, takeUntil} from 'rxjs/operators';

import {GlobalSettings} from '../../../models/GlobalSettings';
import {NotificationService} from '../../../services/notification-service.service';
import {SettingsService} from '../../../services/settings.service';
import {HasUnsavedChanges} from '../../../settings/unsaved-changes/unsaved-changes.service';
import {SaveBarComponent} from '../../../shared/save-bar/save-bar.component';
import {PasswordComponent} from '../../../shared/ui/password.component';
import {PluginHeaderComponent} from '../plugin-header/plugin-header.component';
import {PluginUsageComponent} from '../plugin-usage.component';

type AbuseIPDBSettings = GlobalSettings['plugins']['abuseipdb'];

@Component({
  selector: 'app-plugin-abuseipdb',
  standalone: true,
  imports: [
    DatePipe, HlmInput, HlmSwitch, PasswordComponent, PluginHeaderComponent, PluginUsageComponent,
    ReactiveFormsModule, SaveBarComponent,
  ],
  templateUrl: './plugin-abuseipdb.component.html',
  styleUrl: '../plugin-detail.scss'
})
export class PluginAbuseIPDBComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly form;
  saved = signal<AbuseIPDBSettings | null>(null);
  saving = signal(false);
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
      max_age_in_days: [30, [Validators.required, Validators.min(1), Validators.max(365)]]
    });
  }

  ngOnInit(): void {
    this.settingsService.settings$
      .pipe(
        filter((settings): settings is GlobalSettings => !!settings),
        takeUntil(this.destroy$)
      )
      .subscribe(settings => this.applySettings(settings.plugins.abuseipdb));

    interval(60 * 60 * 1000)
      .pipe(startWith(0), takeUntil(this.destroy$))
      .subscribe(() => {
        this.settingsService.refreshGlobalSettings().subscribe({error: () => {}});
      });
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

  /** Hidden while the plugin is off, unless a value in there keeps the form from being saved. */
  get showOptions(): boolean {
    return this.form.value.enabled === true || this.form.invalid;
  }

  onSubmit(): void {
    if (!this.saved() || this.form.invalid || this.saving()) {
      return;
    }

    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.settingsService.saveGlobalSettings({plugins: {abuseipdb: {...raw, api_key: raw.api_key.trim()}}}).subscribe({
      next: (resp) => {
        this.saving.set(false);
        this.notification.showSuccess(resp.message ?? 'Settings saved');
        this.form.markAsPristine();
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.saving.set(false);
        console.error('Error saving AbuseIPDB settings:', err);
        this.notification.showError('Failed to save AbuseIPDB settings: ' + (err?.error?.message ?? err?.error?.error ?? 'Unknown error'));
      }
    });
  }

  discardChanges(): void {
    const saved = this.saved();
    if (saved) {
      this.patchForm(saved);
    }
  }

  private applySettings(abuseipdb: AbuseIPDBSettings | undefined): void {
    if (!abuseipdb) {
      return;
    }
    this.saved.set(abuseipdb);
    if (!this.form.dirty) {
      this.patchForm(abuseipdb);
    }
  }

  private patchForm(abuseipdb: AbuseIPDBSettings): void {
    this.form.reset({
      enabled: abuseipdb.enabled ?? false,
      api_key: abuseipdb.api_key ?? '',
      max_age_in_days: abuseipdb.max_age_in_days ?? 30
    }, {emitEvent: false});
    this.cdr.markForCheck();
  }
}
