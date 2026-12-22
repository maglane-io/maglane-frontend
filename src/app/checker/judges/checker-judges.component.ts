import {ChangeDetectorRef, Component, computed, OnDestroy, OnInit, signal, viewChild} from '@angular/core';
import {FormArray, FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {Subject} from 'rxjs';
import {filter, finalize, takeUntil} from 'rxjs/operators';

import {CheckerProtocol, UserSettings} from '../../models/UserSettings';
import {GraphqlService, JudgeValidProxy} from '../../services/graphql.service';
import {NotificationService} from '../../services/notification-service.service';
import {SettingsService} from '../../services/settings.service';
import {WorkspaceService} from '../../services/workspace.service';
import {HasUnsavedChanges} from '../../settings/unsaved-changes/unsaved-changes.service';
import {SaveBarComponent} from '../../shared/save-bar/save-bar.component';
import {createJudgeGroup, hasMarkedJudges, judgeUrl, serializeJudges, uniqueJudges} from './judge-form';
import {JudgeListComponent, JudgeResult} from './judge-list/judge-list.component';
import {JudgeScheme, judgeScheme} from './judge-validation';

const PROTOCOL_LABELS: Record<CheckerProtocol, string> = {http: 'HTTP', https: 'HTTPS', socks4: 'SOCKS4', socks5: 'SOCKS5'};
const PROTOCOLS: CheckerProtocol[] = ['http', 'https', 'socks4', 'socks5'];

/**
 * Session storage key for when this tab last saved the judges of a workspace. A save starts all
 * judge results over, and the page is often opened again before the next checks have run.
 */
const savedAtKey = (workspaceId: number) => `maglane-judges-saved-at-${workspaceId}`;

@Component({
  selector: 'app-checker-judges',
  standalone: true,
  imports: [ReactiveFormsModule, JudgeListComponent, SaveBarComponent],
  templateUrl: './checker-judges.component.html',
  styleUrls: ['./checker-judges.component.scss']
})
export class CheckerJudgesComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly judgesForm: FormArray<FormGroup>;
  readonly form: FormGroup<{judges: FormArray<FormGroup>}>;
  readonly saving = signal(false);
  /** False until the workspace is known, so the notice does not flash while loading. */
  readonly viewOnly = computed(() => !this.workspaces.canOperate() && !!this.workspaces.current());
  readonly resultFor = (judge: FormGroup) => this.result(judge);
  loaded = false;
  private settings: UserSettings | undefined;
  private savedUrls = new Set<string>();
  private savedJudges = '';
  private results: Map<string, JudgeValidProxy> | null = null;
  private readonly judgeList = viewChild(JudgeListComponent);
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private changeDetector: ChangeDetectorRef,
    private settingsService: SettingsService,
    private notification: NotificationService,
    private graphql: GraphqlService,
    readonly workspaces: WorkspaceService,
  ) {
    this.judgesForm = this.fb.array<FormGroup>([], uniqueJudges);
    this.form = this.fb.group({judges: this.judgesForm});
  }

  ngOnInit(): void {
    this.settingsService.userSettings$
      .pipe(
        filter((settings): settings is UserSettings => !!settings),
        takeUntil(this.destroy$)
      )
      .subscribe(settings => {
        // Settings can arrive again while the user is editing. Their edits stay.
        if (!this.hasUnsavedChanges()) {
          this.populateJudges(settings);
        }
      });

    this.loadResults();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  hasUnsavedChanges(): boolean {
    return this.judgesForm.dirty && JSON.stringify(serializeJudges(this.judgesForm)) !== this.savedJudges;
  }

  /** Enabled protocols that are not checked because no judge has the scheme they need. */
  get gaps(): {scheme: JudgeScheme; text: string}[] {
    const usable = new Set(this.judgesForm.controls
      .filter(judge => judge.get('url')?.valid)
      .map(judge => judgeScheme(judgeUrl(judge))));
    const enabled = this.enabledProtocols();
    return (['http', 'https'] as const).flatMap(scheme => {
      const labels = PROTOCOLS
        .filter(protocol => enabled.has(protocol) && this.schemeFor(protocol) === scheme)
        .map(protocol => PROTOCOL_LABELS[protocol]);
      if (usable.has(scheme) || !labels.length) {
        return [];
      }
      const list = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
      return [{scheme, text: `${list} ${labels.length === 1 ? 'is' : 'are'} not checked, because no judge starts with ${scheme}://.`}];
    });
  }

  get hasErrors(): boolean {
    return hasMarkedJudges(this.judgesForm);
  }

  discard(): void {
    this.populateJudges(this.settingsService.getUserSettings());
  }

  onSubmit(): void {
    if (!this.workspaces.canOperate() || this.saving()) {
      return;
    }
    if (this.judgesForm.invalid) {
      this.judgeList()?.showErrors();
      return;
    }
    const workspaceId = this.workspaces.current()?.id;
    this.saving.set(true);
    this.settingsService.saveUserSettings({judges: serializeJudges(this.judgesForm)})
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: resp => {
          this.notification.showSuccess(resp.message);
          if (workspaceId) {
            sessionStorage.setItem(savedAtKey(workspaceId), String(Date.now()));
          }
          this.populateJudges(this.settingsService.getUserSettings());
          this.loadResults();
        },
        error: err => {
          console.error('Error saving judges:', err);
          const reason = err?.error?.message ?? err?.error?.error ?? 'Failed to save settings!';
          this.notification.showError(reason);
        }
      });
  }

  private result(judge: FormGroup): JudgeResult {
    const url = judgeUrl(judge);
    if (!this.results || judge.get('url')?.invalid || !this.savedUrls.has(url)) {
      return {alive: null, suspect: false};
    }
    const alive = this.aliveThrough(url);
    if (!alive && this.awaitingResults()) {
      return {alive: null, suspect: false};
    }
    const row = this.results.get(url);
    return {
      alive,
      split: row && alive > 0
        ? {elite: row.eliteProxies, anonymous: row.anonymousProxies, transparent: row.transparentProxies}
        : undefined,
      // A broken pattern also yields zero, and its field already says so.
      suspect: alive === 0 && !judge.get('regex')?.invalid && this.schemeHasResults(judgeScheme(url), url),
    };
  }

  /** True from a save until every proxy was due for a check once. Until then a zero says nothing about a judge. */
  private awaitingResults(): boolean {
    const workspace = this.workspaces.current();
    const savedAt = workspace && Number(sessionStorage.getItem(savedAtKey(workspace.id)));
    const interval = workspace?.allowances?.check_interval_seconds;
    return !!savedAt && (!interval || Date.now() - savedAt < interval * 1000);
  }

  private aliveThrough(url: string): number {
    const row = this.results?.get(url);
    return row ? row.eliteProxies + row.anonymousProxies + row.transparentProxies : 0;
  }

  private loadResults(): void {
    this.graphql.fetchJudgeValidProxies().pipe(takeUntil(this.destroy$)).subscribe({
      next: rows => {
        this.results = rows ? new Map(rows.map(row => [row.judgeUrl.trim(), row])) : null;
        this.changeDetector.markForCheck();
      },
      error: () => {
        // Counts are a hint; the page stays usable without them.
        this.results = null;
        this.changeDetector.markForCheck();
      },
    });
  }

  private schemeHasResults(scheme: JudgeScheme | null, except: string): boolean {
    return this.judgesForm.controls.some(judge => {
      const url = judgeUrl(judge);
      return url !== except && judgeScheme(url) === scheme && this.aliveThrough(url) > 0;
    });
  }

  private enabledProtocols(): Set<CheckerProtocol> {
    const settings = this.settings;
    const checker = settings?.checker_settings;
    if (checker) {
      const enabled = new Set<CheckerProtocol>(checker.defaults?.protocols ?? []);
      // A tag rule can switch a protocol on for some proxies.
      for (const rule of checker.rules ?? []) {
        if (rule.mode !== 'remove') {
          rule.protocols.forEach(protocol => enabled.add(protocol));
        }
      }
      return enabled;
    }
    const flags: Record<CheckerProtocol, boolean | undefined> = {
      http: settings?.http_protocol,
      https: settings?.https_protocol,
      socks4: settings?.socks4_protocol,
      socks5: settings?.socks5_protocol,
    };
    return new Set(PROTOCOLS.filter(protocol => flags[protocol] ?? true));
  }

  private schemeFor(protocol: CheckerProtocol): JudgeScheme {
    const transport = String(this.settings?.checker_settings?.defaults?.transport ?? this.settings?.transport_protocol ?? '').toLowerCase();
    if (transport === 'quic' || transport === 'http3') {
      return 'https';
    }
    if (protocol === 'http' || protocol === 'https') {
      return protocol;
    }
    return (this.settings?.UseHttpsForSocks ?? true) ? 'https' : 'http';
  }

  private populateJudges(settings: UserSettings | undefined): void {
    this.settings = settings;
    this.loaded = !!settings;
    this.judgesForm.clear();

    const judges = settings?.judges ?? [];
    judges.forEach(judge => this.judgesForm.push(createJudgeGroup(this.fb, judge)));
    this.savedUrls = new Set(judges.map(judge => String(judge.url ?? '').trim()));

    this.savedJudges = JSON.stringify(serializeJudges(this.judgesForm));
    this.judgesForm.markAsPristine();
    this.changeDetector.markForCheck();
  }
}
