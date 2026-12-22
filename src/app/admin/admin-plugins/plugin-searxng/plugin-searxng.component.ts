import {DatePipe, DecimalPipe, NgTemplateOutlet} from '@angular/common';
import {ChangeDetectorRef, Component, computed, OnDestroy, OnInit, signal} from '@angular/core';
import {AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {interval, Subject, Subscription} from 'rxjs';
import {takeUntil} from 'rxjs/operators';
import {
  SearXNGPluginSettings,
  SearXNGStatus,
  SearXNGTimeRange,
  SearXNGWorkspace
} from '../../../models/GlobalSettings';
import {HttpService} from '../../../services/http.service';
import {NotificationService} from '../../../services/notification-service.service';
import {SettingsService} from '../../../services/settings.service';
import {HasUnsavedChanges} from '../../../settings/unsaved-changes/unsaved-changes.service';
import {SaveBarComponent} from '../../../shared/save-bar/save-bar.component';
import {formatTimeAgo} from '../../../shared/time-ago';
import {PasswordComponent} from '../../../shared/ui/password.component';
import {SelectComponent} from '../../../shared/ui/select.component';
import {inLargerUnits} from '../../duration-label';
import {PluginHeaderComponent} from '../plugin-header/plugin-header.component';
import {PluginUsageComponent} from '../plugin-usage.component';

export const SEARXNG_DEFAULTS: SearXNGPluginSettings = {
  enabled: false,
  base_url: '',
  target_workspace_id: 0,
  queries: [
    'site:raw.githubusercontent.com "http.txt" OR "socks5.txt" OR "socks4.txt" proxy',
    'site:github.com "proxy list" "http.txt" OR "socks5.txt"',
    'site:github.com inurl:/blob/ "proxies.txt" OR "http.txt" OR "socks5.txt" proxy',
    'site:gist.github.com "proxy" "http" OR "socks5"',
    'site:gitlab.com "proxy" "http.txt" OR "socks5.txt" OR "proxies.txt"'
  ],
  engines: [],
  time_range: '',
  pages_per_query: 2,
  interval_minutes: 360,
  max_active_sources: 100,
  max_new_sources_per_run: 20,
  prune_empty_failures: 3,
  prune_after_hours: 48,
  cooldown_hours: 168,
  auto_tag_ids: [],
  request_timeout_ms: 15000,
  respect_robots_txt: true,
  github_token: ''
};

// Limits the backend enforces (internal/config/searxng.go).
const MAX_QUERIES = 20;
const MAX_QUERY_LENGTH = 256;
const MAX_ENGINES = 20;
const MAX_AUTO_TAGS = 20;
const MAX_GITHUB_TOKEN_LENGTH = 512;
const ENGINE_NAME = /^[A-Za-z0-9 ._-]{1,64}$/;
const GITHUB_TOKEN_INVALID_CHARS = /[\x00-\x20\x7f]/;
const RUN_POLL_MS = 5000;
const RUN_POLL_LIMIT = 120; // stop showing a run as in progress after 10 minutes

interface WorkspaceOption {
  id: number;
  label: string;
}

interface NumberField {
  control: 'interval_minutes' | 'pages_per_query' | 'max_active_sources' | 'max_new_sources_per_run' | 'prune_empty_failures'
    | 'prune_after_hours' | 'cooldown_hours' | 'request_timeout_seconds';
  label: string;
  hint?: string;
  unit: string;
  min: number;
  max: number;
}

/** The whole-number settings, with the ranges the backend accepts. */
const NUMBER_FIELDS = {
  interval: {control: 'interval_minutes', label: 'Run every', unit: 'minutes', min: 15, max: 10080},
  pages: {control: 'pages_per_query', label: 'Result pages', unit: 'per query', min: 1, max: 5},
  sourceLimit: {
    control: 'max_active_sources', label: 'Source limit', hint: 'Searches pause while this many sources are active.',
    unit: 'sources', min: 1, max: 1000
  },
  newPerRun: {control: 'max_new_sources_per_run', label: 'New sources per run', unit: 'at most', min: 1, max: 200},
  failures: {
    control: 'prune_empty_failures', label: 'Failed scrapes', hint: 'Empty scrapes count as failed.',
    unit: 'in a row', min: 1, max: 50
  },
  grace: {
    control: 'prune_after_hours', label: 'Grace period', hint: 'After this long, a source is removed once all its proxies are dead.',
    unit: 'hours', min: 1, max: 720
  },
  cooldown: {
    control: 'cooldown_hours', label: 'Cooldown', hint: 'A removed source is not added again for this long.',
    unit: 'hours', min: 1, max: 2160
  },
  timeout: {control: 'request_timeout_seconds', label: 'Request timeout', unit: 'seconds', min: 1, max: 60},
} as const satisfies Record<string, NumberField>;

function whole({min, max}: NumberField) {
  return [Validators.required, Validators.min(min), Validators.max(max), Validators.pattern(/^\d+$/)];
}

/** Splits the query box into trimmed, unique, non-empty lines. */
export function parseQueries(value: string): string[] {
  return [...new Set(value.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0))];
}

/** Splits the engine field on commas into trimmed, lowercase, unique names. */
export function parseEngines(value: string): string[] {
  return [...new Set(value.split(',').map(name => name.trim().toLowerCase()).filter(name => name.length > 0))];
}

function queriesValidator(control: AbstractControl): ValidationErrors | null {
  const queries = parseQueries(control.value ?? '');
  if (queries.length > MAX_QUERIES) {
    return {tooMany: true};
  }
  return queries.some(query => [...query].length > MAX_QUERY_LENGTH) ? {tooLong: true} : null;
}

function enginesValidator(control: AbstractControl): ValidationErrors | null {
  const engines = parseEngines(control.value ?? '');
  if (engines.length > MAX_ENGINES) {
    return {tooMany: true};
  }
  return engines.some(name => !ENGINE_NAME.test(name)) ? {invalidName: true} : null;
}

function baseURLValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return {scheme: true};
    }
    if (url.username || url.password) {
      return {credentials: true};
    }
    if (url.search || url.hash) {
      return {query: true};
    }
    return null;
  } catch {
    return {url: true};
  }
}

function githubTokenValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  if (!value) {
    return null;
  }
  if ([...value].length > MAX_GITHUB_TOKEN_LENGTH) {
    return {tooLong: true};
  }
  return GITHUB_TOKEN_INVALID_CHARS.test(value) ? {invalidChars: true} : null;
}

@Component({
  selector: 'app-plugin-searxng',
  standalone: true,
  imports: [
    DatePipe, DecimalPipe, HlmButton, HlmInput, HlmSwitch, NgTemplateOutlet, PasswordComponent, PluginHeaderComponent,
    PluginUsageComponent, ReactiveFormsModule, SaveBarComponent, SelectComponent,
  ],
  templateUrl: './plugin-searxng.component.html',
  styleUrls: ['../plugin-detail.scss', './plugin-searxng.component.scss']
})
export class PluginSearXNGComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  private destroy$ = new Subject<void>();
  private runPoll?: Subscription;

  protected readonly fields = NUMBER_FIELDS;

  readonly timeRanges: readonly {label: string; value: SearXNGTimeRange}[] = [
    {label: 'Any time', value: ''},
    {label: 'Past day', value: 'day'},
    {label: 'Past week', value: 'week'},
    {label: 'Past month', value: 'month'},
    {label: 'Past year', value: 'year'}
  ];

  saved = signal<SearXNGPluginSettings | null>(null);
  status = signal<SearXNGStatus | null>(null);
  statusError = signal('');
  workspaces = signal<SearXNGWorkspace[] | null>(null);
  workspacesError = signal('');
  selectedWorkspaceId = signal<number | null>(null);
  loaded = signal(false);
  saving = signal(false);
  running = signal(false);
  private now = signal(Date.now());

  /** Eligible workspaces, plus the saved target when it no longer qualifies so the select can show it. */
  workspaceOptions = computed<WorkspaceOption[]>(() => {
    const options = (this.workspaces() ?? []).map(workspace => ({
      id: workspace.id,
      label: workspace.personal ? `${workspace.name} (personal)` : workspace.name
    }));
    const target = this.saved()?.target_workspace_id;
    if (target && this.workspaces() && !options.some(option => option.id === target)) {
      options.unshift({id: target, label: `Workspace #${target} (no longer admin-only)`});
    }
    return options;
  });

  tagOptions = computed(() => {
    const id = this.selectedWorkspaceId();
    return this.workspaces()?.find(workspace => workspace.id === id)?.tags ?? [];
  });

  targetIneligible = computed(() => {
    const id = this.selectedWorkspaceId();
    const list = this.workspaces();
    return !!id && !!list && !list.some(workspace => workspace.id === id);
  });

  readonly form;

  constructor(private fb: FormBuilder, private settings: SettingsService, private http: HttpService,
              private notification: NotificationService, private cdr: ChangeDetectorRef) {
    this.form = this.fb.nonNullable.group({
      enabled: false,
      base_url: ['', [baseURLValidator]],
      request_timeout_seconds: [15, whole(NUMBER_FIELDS.timeout)],
      github_token: ['', [githubTokenValidator]],
      target_workspace_id: [0],
      auto_tag_ids: [[] as number[]],
      queries: ['', [queriesValidator]],
      engines: ['', [enginesValidator]],
      time_range: ['' as SearXNGTimeRange],
      pages_per_query: [2, whole(NUMBER_FIELDS.pages)],
      respect_robots_txt: true,
      interval_minutes: [360, whole(NUMBER_FIELDS.interval)],
      max_active_sources: [100, whole(NUMBER_FIELDS.sourceLimit)],
      max_new_sources_per_run: [20, whole(NUMBER_FIELDS.newPerRun)],
      prune_empty_failures: [3, whole(NUMBER_FIELDS.failures)],
      prune_after_hours: [48, whole(NUMBER_FIELDS.grace)],
      cooldown_hours: [168, whole(NUMBER_FIELDS.cooldown)]
    });
  }

  ngOnInit(): void {
    this.settings.settings$.pipe(takeUntil(this.destroy$)).subscribe(settings => {
      this.loaded.set(!!settings);
      if (!settings) { return; }
      const saved = {...SEARXNG_DEFAULTS, ...settings.plugins.searxng};
      this.saved.set(saved);
      if (!this.form.dirty) { this.patchForm(saved); }
    });

    this.form.controls.target_workspace_id.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(id => {
      this.selectedWorkspaceId.set(id || null);
      // Tags belong to one workspace; drop the ones the new target does not have.
      const available = new Set(this.tagOptions().map(tag => tag.id));
      const kept = this.form.controls.auto_tag_ids.value.filter(tagId => available.has(tagId));
      if (kept.length !== this.form.controls.auto_tag_ids.value.length) {
        this.form.controls.auto_tag_ids.setValue(kept);
        this.form.controls.auto_tag_ids.markAsDirty();
      }
    });

    this.refreshStatus();
    this.refreshWorkspaces();
    interval(60000).pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.now.set(Date.now());
      if (!this.running()) { this.refreshStatus(); }
    });
  }

  ngOnDestroy(): void {
    this.runPoll?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  /** Hidden while the plugin is off, unless a value in there keeps the form from being saved. */
  get showOptions(): boolean {
    const {base_url, ...options} = this.form.controls;
    return options.enabled.value || this.tooManyTags || Object.values(options).some(control => control.invalid);
  }

  get missingBaseURL(): boolean {
    const value = this.form.getRawValue();
    return value.enabled && !value.base_url.trim();
  }

  get missingTarget(): boolean {
    const value = this.form.getRawValue();
    return value.enabled && !value.target_workspace_id;
  }

  get missingQueries(): boolean {
    const value = this.form.getRawValue();
    return value.enabled && parseQueries(value.queries).length === 0;
  }

  get tooManyTags(): boolean {
    return this.form.controls.auto_tag_ids.value.length > MAX_AUTO_TAGS;
  }

  get baseURLError(): string {
    const errors = this.form.controls.base_url.errors;
    if (!errors) { return ''; }
    if (errors['scheme']) { return 'Use an http:// or https:// address.'; }
    if (errors['credentials']) { return 'Leave credentials out of the URL.'; }
    if (errors['query']) { return 'Leave out the query string and fragment.'; }
    return 'Enter a full URL, like http://searxng:8080.';
  }

  get queriesError(): string {
    const errors = this.form.controls.queries.errors;
    if (errors?.['tooMany']) { return `Use at most ${MAX_QUERIES} queries.`; }
    if (errors?.['tooLong']) { return `Keep each query to ${MAX_QUERY_LENGTH} characters.`; }
    return '';
  }

  get enginesError(): string {
    const errors = this.form.controls.engines.errors;
    if (errors?.['tooMany']) { return `Use at most ${MAX_ENGINES} engines.`; }
    if (errors?.['invalidName']) { return 'Engine names use letters, numbers, spaces, dots, dashes and underscores.'; }
    return '';
  }

  get githubTokenError(): string {
    const errors = this.form.controls.github_token.errors;
    if (errors?.['tooLong']) { return `Keep the GitHub token to ${MAX_GITHUB_TOKEN_LENGTH} characters.`; }
    if (errors?.['invalidChars']) { return 'GitHub tokens cannot contain spaces or control characters.'; }
    return '';
  }

  get queryCount(): number {
    return parseQueries(this.form.controls.queries.value).length;
  }

  /** A long interval in larger units, such as 360 minutes as "6 hours". */
  inWords({control, unit}: NumberField): string {
    return unit === 'minutes' || unit === 'hours' ? inLargerUnits(this.form.controls[control].value, unit) : '';
  }

  get advancedInvalid(): boolean {
    const {base_url, queries, interval_minutes, ...advanced} = this.form.controls;
    return Object.values(advanced).some(control => control.invalid);
  }

  /** Why the form cannot be saved, in the words the save bar shows. Empty when it can. */
  get blockedReason(): string {
    if (!this.loaded()) { return ''; }
    if (this.missingBaseURL) { return 'Add the SearXNG URL or turn the plugin off to save.'; }
    if (this.missingTarget) { return 'Choose a target workspace or turn the plugin off to save.'; }
    if (this.missingQueries) { return 'Add a search query or turn the plugin off to save.'; }
    if (this.form.controls.base_url.invalid) { return this.baseURLError; }
    if (this.form.controls.github_token.invalid) { return this.githubTokenError; }
    if (this.form.controls.queries.invalid) { return this.queriesError; }
    if (this.form.controls.engines.invalid) { return this.enginesError; }
    if (this.tooManyTags) { return `Choose at most ${MAX_AUTO_TAGS} tags.`; }
    if (this.form.invalid) { return 'Enter whole numbers within the allowed ranges.'; }
    return '';
  }

  invalid(): boolean {
    return !this.loaded() || this.form.invalid || this.missingBaseURL || this.missingTarget
      || this.missingQueries || this.tooManyTags;
  }

  /** A run uses the saved settings, so it needs an active saved configuration and no pending edits. */
  get runBlockedReason(): string {
    const saved = this.saved();
    if (!saved?.enabled || !saved.base_url.trim() || !saved.target_workspace_id) {
      return 'Turn the plugin on and save its settings first.';
    }
    if (this.form.dirty) { return 'Save or discard your changes first.'; }
    return '';
  }

  onSubmit(): void {
    if (this.invalid() || this.saving()) { return; }
    const raw = this.form.getRawValue();
    const searxng: SearXNGPluginSettings = {
      enabled: raw.enabled,
      base_url: raw.base_url.trim().replace(/\/+$/, ''),
      target_workspace_id: raw.target_workspace_id || 0,
      queries: parseQueries(raw.queries),
      engines: parseEngines(raw.engines),
      time_range: raw.time_range,
      pages_per_query: raw.pages_per_query,
      interval_minutes: raw.interval_minutes,
      max_active_sources: raw.max_active_sources,
      max_new_sources_per_run: raw.max_new_sources_per_run,
      prune_empty_failures: raw.prune_empty_failures,
      prune_after_hours: raw.prune_after_hours,
      cooldown_hours: raw.cooldown_hours,
      auto_tag_ids: [...raw.auto_tag_ids],
      request_timeout_ms: raw.request_timeout_seconds * 1000,
      respect_robots_txt: raw.respect_robots_txt,
      github_token: raw.github_token.trim()
    };
    this.saving.set(true);
    this.settings.saveGlobalSettings({plugins: {searxng}})
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: () => {
          this.form.markAsPristine();
          this.saving.set(false);
          this.notification.showSuccess('SearXNG settings saved');
          this.refreshStatus();
          this.cdr.markForCheck();
        },
        error: err => {
          this.saving.set(false);
          this.notification.showError(this.saveError(err));
        }
      });
  }

  discardChanges(): void {
    const saved = this.saved();
    if (saved) { this.patchForm(saved); }
  }

  runNow(): void {
    if (this.running() || this.runBlockedReason) { return; }
    const previousRunAt = this.status()?.last_run_at ?? null;
    this.running.set(true);
    this.http.runSearXNG().pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.notification.showSuccess('Discovery run started');
        this.pollRun(previousRunAt);
      },
      error: err => {
        if (err?.status === 409) {
          this.notification.showSuccess('A discovery run is already in progress');
          this.pollRun(previousRunAt);
          return;
        }
        this.running.set(false);
        this.notification.showError(err?.error?.error ?? 'Could not start a discovery run');
      }
    });
  }

  refreshStatus(): void {
    this.http.getSearXNGStatus().pipe(takeUntil(this.destroy$)).subscribe({
      next: status => { this.status.set(status); this.statusError.set(''); },
      error: () => this.statusError.set('Status is unavailable. Check the backend connection and database migrations.')
    });
  }

  refreshWorkspaces(): void {
    this.http.getSearXNGWorkspaces().pipe(takeUntil(this.destroy$)).subscribe({
      next: workspaces => { this.workspaces.set(workspaces ?? []); this.workspacesError.set(''); },
      error: () => {
        this.workspaces.set(null);
        this.workspacesError.set('Workspaces could not be loaded. Reload the page to try again.');
      }
    });
  }

  timeAgo(value?: string | null): string {
    return formatTimeAgo(value, this.now()) ?? 'Never';
  }

  private pollRun(previousRunAt: string | null): void {
    this.runPoll?.unsubscribe();
    let polls = 0;
    this.runPoll = interval(RUN_POLL_MS).pipe(takeUntil(this.destroy$)).subscribe(() => {
      polls++;
      this.http.getSearXNGStatus().pipe(takeUntil(this.destroy$)).subscribe({
        next: status => {
          this.status.set(status);
          this.statusError.set('');
          if ((status.last_run_at ?? null) !== previousRunAt) {
            this.finishRun();
          }
        },
        error: () => this.statusError.set('Status is unavailable. Check the backend connection and database migrations.')
      });
      if (polls >= RUN_POLL_LIMIT) {
        this.finishRun();
      }
    });
  }

  private finishRun(): void {
    this.runPoll?.unsubscribe();
    this.runPoll = undefined;
    this.running.set(false);
    this.now.set(Date.now());
  }

  private saveError(err: any): string {
    const blocked = err?.error?.blocked_websites?.searxng_base_url;
    if (Array.isArray(blocked) && blocked.length) {
      return 'The SearXNG URL is on the website blacklist.';
    }
    return err?.error?.error ?? err?.error?.message ?? 'Could not save SearXNG settings';
  }

  private patchForm(saved: SearXNGPluginSettings): void {
    this.form.reset({
      enabled: saved.enabled,
      base_url: saved.base_url ?? '',
      request_timeout_seconds: Math.round((saved.request_timeout_ms || SEARXNG_DEFAULTS.request_timeout_ms) / 1000),
      github_token: saved.github_token ?? '',
      target_workspace_id: saved.target_workspace_id || 0,
      auto_tag_ids: [...(saved.auto_tag_ids ?? [])],
      queries: (saved.queries ?? []).join('\n'),
      engines: (saved.engines ?? []).join(', '),
      time_range: saved.time_range ?? '',
      pages_per_query: saved.pages_per_query,
      respect_robots_txt: saved.respect_robots_txt ?? SEARXNG_DEFAULTS.respect_robots_txt,
      interval_minutes: saved.interval_minutes,
      max_active_sources: saved.max_active_sources,
      max_new_sources_per_run: saved.max_new_sources_per_run,
      prune_empty_failures: saved.prune_empty_failures,
      prune_after_hours: saved.prune_after_hours,
      cooldown_hours: saved.cooldown_hours
    }, {emitEvent: false});
    this.selectedWorkspaceId.set(saved.target_workspace_id || null);
    this.cdr.markForCheck();
  }
}
