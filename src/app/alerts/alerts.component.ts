import {CommonModule, formatNumber} from '@angular/common';
import {Component, computed, DestroyRef, effect, ElementRef, inject, LOCALE_ID, signal, untracked, viewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmDropdownMenuImports} from '@spartan-ng/helm/dropdown-menu';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmPopoverImports} from '@spartan-ng/helm/popover';
import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {HlmTabsImports} from '@spartan-ng/helm/tabs';
import {Observable, Subscription, timer} from 'rxjs';
import {AlertChannel, AlertDelivery, AlertDestination, AlertDestinationWrite, AlertIncident, AlertMentionMode, AlertMetric, AlertRotator, AlertRule, AlertRuleWrite, AlertsPage} from '../models/Alert';
import {AlertsService} from '../services/alerts.service';
import {WorkspaceService} from '../services/workspace.service';
import {NotificationService} from '../services/notification-service.service';
import {SelectComponent} from '../shared/ui/select.component';
import {NotificationFocusService, parseNotificationTargetId} from '../shared/notification-focus.service';
import {PageLoadErrorComponent} from '../shared/page-load-error/page-load-error.component';
import {TIMESTAMP_FORMAT} from '../shared/date-formats';
import {formatTimeAgo} from '../shared/time-ago';
import {DialogComponent} from '../shared/ui/dialog.component';
import {TooltipComponent} from '../tooltip/tooltip.component';

const emptyPage = (): AlertsPage => ({rules: [], destinations: [], incidents: [], deliveries: [], next_cursor: 0});
const emptyRule = () => ({name: '', rotator_id: null as number | null, metric: 'usable_routes' as AlertMetric, threshold: null as number | null, enabled: true, destination_ids: [] as number[]});
/** Starting points in the editor. They sit next to the field, so they are easy to change. */
const defaultThresholds: Record<AlertMetric, number> = {usable_routes: 50, success_rate: 80, latency_ms: 1500};
const nameLimitBytes = 120;
const encoder = new TextEncoder();
/** Trims a generated name to the backend's byte limit without splitting a character. */
const clampBytes = (value: string, limit: number): string => {
  const characters = Array.from(value);
  while (encoder.encode(characters.join('')).length > limit) characters.pop();
  return characters.join('').trimEnd();
};
const emptyDestination = () => ({name: '', kind: 'email' as AlertChannel, enabled: true, target: '', signing_secret: '', clear_signing_secret: false, mention_mode: 'none' as AlertMentionMode, mention_id: ''});

@Component({
  selector: 'app-alerts', standalone: true,
  providers: [NotificationFocusService],
  imports: [CommonModule, FormsModule, HlmButton, HlmDropdownMenuImports, HlmInput, HlmPopoverImports, HlmSkeleton, HlmSwitch, HlmTabsImports, SelectComponent, PageLoadErrorComponent, DialogComponent, TooltipComponent],
  templateUrl: './alerts.component.html', styleUrls: ['./alerts.component.scss', './alerts-dialogs.component.scss'],
})
export class AlertsComponent {
  private readonly notificationFocus = inject(NotificationFocusService);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  readonly page = signal<AlertsPage>(emptyPage());
  readonly rotators = signal<AlertRotator[]>([]);
  readonly rotatorsLoading = signal(false);
  readonly rotatorsLoaded = signal(false);
  readonly rotatorsError = signal(false);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly loaded = signal(false);
  readonly activeSection = signal('rules');
  readonly highlightedIncidentId = this.notificationFocus.highlightedId;
  /** Rules know their open incident on every history page, so they are the source for what is open now. */
  readonly firingRules = computed(() => this.page().rules.filter(rule => rule.active_incident_id)
    .sort((a, b) => b.active_incident_id! - a.active_incident_id!));
  readonly openIncidentCount = computed(() => this.firingRules().length);
  /** Start times of open incidents, kept while an older history page without them is shown. */
  readonly openedAt = signal<ReadonlyMap<number, string>>(new Map());
  readonly incidents = computed(() => [...this.page().incidents].sort((a, b) =>
    Number(!!a.closed_at) - Number(!!b.closed_at) || Date.parse(b.opened_at) - Date.parse(a.opened_at) || b.id - a.id));
  readonly now = signal(Date.now());
  readonly destinationsById = computed(() => new Map(this.page().destinations.map(destination => [destination.id, destination])));
  /** Why no alert that is on can send a message. A single alert without a working destination is marked in its row. */
  readonly silentBecause = computed(() => {
    const {rules, destinations} = this.page();
    const watching = rules.filter(rule => rule.enabled);
    if (!watching.length || watching.some(rule => this.sendsTo(rule.destination_ids))) return '';
    if (!destinations.length) return 'there are no destinations';
    if (!destinations.some(destination => destination.enabled)) return 'all destinations are off';
    // Alerts without any destination were set up to only appear in the history.
    return watching.some(rule => rule.destination_ids.length) ? 'no alert uses a destination that is on' : '';
  });
  readonly sections = [
    {id: 'rules', label: 'Alerts'},
    {id: 'destinations', label: 'Destinations'},
    {id: 'history', label: 'History'},
  ];
  readonly confirmDelete = signal<{kind: 'rule' | 'destination'; id: number; name: string} | null>(null);
  readonly ruleDialogOpen = signal(false);
  readonly destinationDialogOpen = signal(false);
  /** The switch being saved shows its new position until the server answers. */
  readonly toggling = signal<{kind: 'rule' | 'destination'; id: number; enabled: boolean} | null>(null);
  /** Save and delete failures, shown inside the dialog that caused them. */
  readonly formError = signal('');
  readonly metrics: {value: AlertMetric; label: string}[] = [
    {value: 'usable_routes', label: 'Alive proxies'},
    {value: 'success_rate', label: 'Success rate'},
    {value: 'latency_ms', label: 'Latency'},
  ];
  readonly channels: {value: AlertChannel; label: string}[] = [
    {value: 'email', label: 'Email'},
    {value: 'slack', label: 'Slack'},
    {value: 'discord', label: 'Discord'},
    {value: 'webhook', label: 'Webhook'},
  ];
  /** Set by a save attempt, so an empty field only counts as an error after that. */
  submitted = false;
  targetTouched = false;
  revealTarget = false;
  rule = emptyRule();
  destination = emptyDestination();
  editingRuleId: number | null = null;
  editingDestinationId: number | null = null;
  cursor = 0;
  private requestVersion = 0;
  private rotatorsVersion = 0;
  private actionVersion = 0;
  private pageRequest?: Subscription;
  private rotatorsRequest?: Subscription;
  private requestedIncidentId: number | null = null;
  private requestedIncidentWorkspaceId?: number;
  /** The rule dialog was set aside to create a destination and reopens afterwards. */
  private resumeRuleDialog = false;
  private savedRule = '';
  private savedDestination = '';
  private opener: Element | null = null;

  constructor(private readonly api: AlertsService, public readonly workspace: WorkspaceService,
              private readonly notification: NotificationService, private readonly destroyRef: DestroyRef,
              private readonly route: ActivatedRoute, private readonly router: Router) {
    effect(() => {
      const workspaceId = workspace.current()?.id;
      untracked(() => {
        this.notificationFocus.clear();
        this.pageRequest?.unsubscribe(); this.rotatorsRequest?.unsubscribe();
        this.requestVersion++; this.rotatorsVersion++; this.actionVersion++; this.page.set(emptyPage()); this.rotators.set([]);
        this.rotatorsLoading.set(false); this.rotatorsLoaded.set(false); this.rotatorsError.set(false);
        this.loading.set(!!workspaceId);
        this.loaded.set(false); this.busy.set(false); this.error.set(''); this.cursor = 0;
        this.activeSection.set(this.requestedIncidentId ? 'history' : this.sectionFromRoute(this.route.snapshot.queryParamMap.get('section')));
        this.openedAt.set(new Map()); this.toggling.set(null);
        this.resumeRuleDialog = false; this.cancelRule(); this.cancelDestination(); this.confirmDelete.set(null); this.formError.set('');
        if (workspaceId) { this.load(); this.loadRotators(); }
      });
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(destroyRef)).subscribe(params => {
      const id = parseNotificationTargetId(params.get('incident'));
      this.requestedIncidentId = id;
      this.notificationFocus.cancelPending();
      this.activeSection.set(this.requestedIncidentId ? 'history' : this.sectionFromRoute(params.get('section')));
      if (this.requestedIncidentId) {
        this.notificationFocus.clear();
        this.requestedIncidentWorkspaceId = this.workspace.current()?.id;
        if (this.cursor || (this.loaded() && !this.loading() && !this.page().incidents.some(incident => incident.id === id))) {
          this.load();
        } else {
          this.focusRequestedIncident();
        }
      } else if (this.activeSection() !== 'history') {
        this.notificationFocus.clear();
      }
    });
    // A switch flips before it reports a click, so a click during a save is stopped on its way in.
    // Disabling the switch instead would drop the keyboard focus.
    this.host.addEventListener('click', event => {
      if (this.busy() && (event.target as Element).closest('[role="switch"]')) event.stopPropagation();
    }, true);
    timer(60_000, 60_000).pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
      if (!this.busy() && !this.loading() && this.cursor === 0 && this.loaded()) this.load(0, true);
    });
  }

  load(before = 0, silent = false): void {
    const workspaceId = this.workspace.current()?.id;
    if (!workspaceId) return;
    this.pageRequest?.unsubscribe();
    const version = ++this.requestVersion;
    this.cursor = before; this.error.set('');
    if (!silent) this.loading.set(true);
    this.pageRequest = this.api.load(before).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: page => {
        if (version !== this.requestVersion || workspaceId !== this.workspace.current()?.id) return;
        this.page.set(page); this.loaded.set(true); this.loading.set(false); this.now.set(Date.now());
        this.openedAt.update(known => new Map([...known, ...page.incidents.map(incident => [incident.id, incident.opened_at] as const)]));
        this.focusRequestedIncident();
      },
      error: err => {
        if (version !== this.requestVersion || workspaceId !== this.workspace.current()?.id) return;
        const message = this.loaded()
          ? 'Could not refresh alerts. Showing the last loaded alert rules and incident history.'
          : 'Alert rules and incident history are unavailable.';
        this.error.set(`${message} ${this.errorMessage(err, 'Check the backend connection and try again.')}`);
        this.loading.set(false);
      },
    });
  }
  refresh(): void { this.load(); this.loadRotators(); }
  selectSection(tab: string): void {
    const section = this.sections.find(section => 'alerts-' + section.id === tab);
    if (section) {
      this.activeSection.set(section.id);
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {section: section.id === 'rules' ? null : section.id, incident: null},
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }
  /** The button that leads here disappears with its tab, so the focus moves on to the opened tab. */
  showDestinations(): void {
    this.selectSection('alerts-destinations');
    this.host.querySelector<HTMLElement>('[data-section="destinations"]')?.focus();
  }
  /** The same link as in the notification bell, so the incident is scrolled to and highlighted. */
  showIncident(id: number): void {
    void this.router.navigate([], {relativeTo: this.route, queryParams: {section: 'history', incident: id}, queryParamsHandling: 'merge'});
  }
  private sectionFromRoute(section: string | null): string {
    return this.sections.some(candidate => candidate.id === section) ? section! : 'rules';
  }
  private focusRequestedIncident(): void {
    const id = this.requestedIncidentId;
    if (!id || !this.loaded() || this.loading() || this.error() || this.activeSection() !== 'history') return;
    const workspaceId = this.workspace.current()?.id;
    if (this.requestedIncidentWorkspaceId !== undefined && this.requestedIncidentWorkspaceId !== workspaceId) {
      this.consumeIncidentLink(id);
      return;
    }
    const version = this.requestVersion;
    this.notificationFocus.schedule({
      id,
      selector: `#alert-incident-${id}`,
      isCurrent: () => this.requestedIncidentId === id && this.requestVersion === version && this.workspace.current()?.id === workspaceId && this.activeSection() === 'history',
      onMissing: () => {
        const next = this.page().next_cursor;
        // The exclusive history cursor can jump straight to this incident.
        if (next && id < next && this.cursor !== id + 1) this.load(id + 1);
        else this.consumeIncidentLink(id);
      },
      onFocused: () => this.consumeIncidentLink(id),
    });
  }
  private consumeIncidentLink(id: number): void {
    // Let another click on the same notification replay the highlight.
    this.requestedIncidentId = null;
    if (this.route.snapshot.queryParamMap.get('incident') === String(id)) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: {section: 'history', incident: null},
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }
  loadRotators(): void {
    const workspaceId = this.workspace.current()?.id;
    if (!workspaceId || this.rotatorsLoading()) return;
    const version = ++this.rotatorsVersion;
    this.rotatorsLoading.set(true); this.rotatorsError.set(false);
    this.rotatorsRequest = this.api.rotators().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rotators => {
        if (version !== this.rotatorsVersion || workspaceId !== this.workspace.current()?.id) return;
        this.rotators.set(rotators); this.rotatorsLoaded.set(true); this.rotatorsLoading.set(false);
      },
      error: () => {
        if (version !== this.rotatorsVersion || workspaceId !== this.workspace.current()?.id) return;
        this.rotatorsError.set(true); this.rotatorsLoading.set(false);
      },
    });
  }
  metricLabel(metric: AlertMetric): string { return this.metrics.find(option => option.value === metric)!.label; }
  comparison(metric: AlertMetric): string { return metric === 'latency_ms' ? 'above' : 'below'; }
  amount(metric: AlertMetric, value: number): string { return formatNumber(value, this.locale, '1.0-2') + this.unit(metric).replace(' ', '\u00a0'); }
  /** "Alive proxies below 50 for 2 min". Two minutes is fixed on the server. */
  conditionSentence(rule: Pick<AlertRule, 'metric' | 'threshold'>): string {
    return `${this.metricLabel(rule.metric)} ${this.comparison(rule.metric)} ${this.amount(rule.metric, rule.threshold)} for 2 min`;
  }
  /** "Alive proxies at 35 now, below the limit of 50" */
  measuredSentence({metric, threshold}: Pick<AlertRule, 'metric' | 'threshold'>, value: number | null, moment = ''): string {
    const limit = this.amount(metric, threshold);
    if (value === null) return `${this.metricLabel(metric)} not measured right now, the limit is ${limit}`;
    const past = metric === 'latency_ms' ? value > threshold : value < threshold;
    return `${this.metricLabel(metric)} at ${this.amount(metric, value)}${moment}, ${past ? this.comparison(metric) : 'back within'} the limit of ${limit}`;
  }
  /** One line for a page without open incidents. It only sounds calm when everything is measured. */
  quietSummary(): {tone: string; text: string} {
    const watching = this.page().rules.filter(rule => rule.enabled);
    if (!watching.length) return {tone: 'neutral', text: 'All alerts are switched off.'};
    const pending = watching.filter(rule => rule.breach_since).length;
    const unknown = watching.filter(rule => rule.status === 'unknown').length;
    return {
      tone: pending ? 'warning' : unknown ? 'neutral' : 'healthy',
      text: ['No open incidents.',
        pending ? `${pending} ${pending === 1 ? 'alert is' : 'alerts are'} past the limit.` : '',
        unknown ? `${unknown} ${unknown === 1 ? 'alert has' : 'alerts have'} no data.` : ''].filter(Boolean).join(' '),
    };
  }
  timeAgo(value: string): string { return formatTimeAgo(value, this.now()) ?? ''; }
  scopeName(id: number | null): string {
    if (id === null) return 'Whole workspace';
    return this.rotators().find(r => r.id === id)?.name
      ?? (this.rotatorsLoaded() && !this.rotatorsError() && !this.rotatorsLoading() ? `Deleted rotator #${id}` : `Rotator #${id}`);
  }
  missingDraftRotator(): boolean { return this.rule.rotator_id !== null && !this.rotators().some(r => r.id === this.rule.rotator_id); }
  scopeOptions(): {label: string; value: number | null}[] {
    return [
      {label: 'Whole workspace', value: null},
      ...(this.missingDraftRotator() ? [{label: this.scopeName(this.rule.rotator_id), value: this.rule.rotator_id}] : []),
      ...this.rotators().map(rotator => ({label: rotator.name, value: rotator.id})),
    ];
  }
  channelIcon(channel: AlertChannel): string {
    switch (channel) {
      case 'email': return 'icon-mail';
      case 'slack': return 'icon-slack';
      case 'discord': return 'icon-discord';
      case 'webhook': return 'icon-code';
    }
  }
  channelLabel(kind: AlertChannel): string { return this.channels.find(option => option.value === kind)!.label; }
  statusLabel(rule: AlertRule): string {
    if (rule.status === 'disabled') return 'Off';
    if (rule.active_incident_id) return rule.recovery_since ? 'Recovering' : 'Open';
    if (rule.status === 'unknown') return 'No data';
    return rule.breach_since ? 'Past limit' : 'OK';
  }
  statusTone(rule: AlertRule): string {
    if (rule.status === 'disabled') return 'neutral';
    if (rule.active_incident_id) return rule.recovery_since ? 'warning' : 'danger';
    if (rule.breach_since) return 'warning';
    return rule.status === 'healthy' ? 'healthy' : 'neutral';
  }
  toneIcon(tone: string): string {
    return tone === 'danger' ? 'icon-triangle-alert' : tone === 'warning' ? 'icon-clock' : tone === 'healthy' ? 'icon-circle-check' : 'icon-circle-minus';
  }
  statusIcon(rule: AlertRule): string { return this.statusLabel(rule) === 'No data' ? 'icon-circle-help' : this.toneIcon(this.statusTone(rule)); }
  /** The destinations a rule still has, active ones first. Deleted ones stay in its ID list. */
  attachedDestinations(rule: AlertRule): AlertDestination[] {
    return rule.destination_ids.flatMap(id => this.destinationsById().get(id) ?? []).sort((a, b) => Number(b.enabled) - Number(a.enabled));
  }
  private sendsTo(destinationIds: number[]): boolean { return destinationIds.some(id => this.destinationsById().get(id)?.enabled); }
  isToggling(kind: 'rule' | 'destination', id: number): boolean {
    const toggling = this.toggling();
    return toggling?.kind === kind && toggling.id === id;
  }
  isOn(kind: 'rule' | 'destination', item: AlertRule | AlertDestination): boolean {
    return this.isToggling(kind, item.id) ? this.toggling()!.enabled : item.enabled;
  }
  toggleRule(rule: AlertRule, enabled: boolean): void {
    if (!this.workspace.canOperate() || this.busy()) return;
    this.toggling.set({kind: 'rule', id: rule.id, enabled});
    const payload: AlertRuleWrite = {
      name: rule.name, rotator_id: rule.rotator_id, metric: rule.metric, threshold: rule.threshold, enabled,
      destination_ids: this.attachedDestinationIds(rule),
    };
    const message = enabled ? 'Alert switched on.' : rule.active_incident_id ? 'Alert switched off and its open incident closed.' : 'Alert switched off.';
    this.mutate(this.api.saveRule(rule.id, payload), message, saved => {
      this.page.update(page => ({...page, rules: page.rules.map(item => item.id === saved.id ? saved : item)}));
    }, this.error);
  }
  toggleDestination(destination: AlertDestination, enabled: boolean): void {
    if (!this.workspace.canAdminister() || this.busy()) return;
    this.toggling.set({kind: 'destination', id: destination.id, enabled});
    // The server keeps the target, secret, and mention when they are left out.
    const payload: AlertDestinationWrite = {name: destination.name, kind: destination.kind, enabled};
    this.mutate(this.api.saveDestination(destination.id, payload), enabled ? 'Destination switched on.' : 'Destination switched off.', saved => {
      this.page.update(page => ({...page, destinations: page.destinations.map(item => item.id === saved.id ? saved : item)}));
    }, this.error);
  }
  /** The server rejects a rule that still lists a deleted destination. */
  private attachedDestinationIds(rule: AlertRule): number[] { return rule.destination_ids.filter(id => this.destinationsById().has(id)); }
  unit(metric: AlertMetric): string { return metric === 'success_rate' ? '%' : metric === 'latency_ms' ? ' ms' : ''; }
  newRule(): void {
    if (!this.workspace.canOperate()) return;
    this.rememberOpener();
    this.cancelRule();
    const active = this.page().destinations.filter(destination => destination.enabled);
    this.openRuleEditor({...emptyRule(), threshold: defaultThresholds.usable_routes, destination_ids: active.length === 1 ? [active[0].id] : []});
  }
  editRule(rule: AlertRule): void {
    if (!this.workspace.canOperate()) return;
    this.rememberOpener();
    this.activeSection.set('rules');
    this.editingRuleId = rule.id;
    // A name that only repeats the condition stays automatic, so it follows when the condition changes.
    const name = rule.name === this.suggestedRuleName(rule) ? '' : rule.name;
    this.openRuleEditor({...rule, name, destination_ids: this.attachedDestinationIds(rule)});
  }
  private openRuleEditor(rule: typeof this.rule): void {
    this.rule = rule; this.savedRule = JSON.stringify(rule); this.submitted = false;
    this.formError.set(''); this.ruleDialogOpen.set(true);
  }
  editingRule(): AlertRule | undefined { return this.page().rules.find(rule => rule.id === this.editingRuleId); }
  cancelRule(): void { this.editingRuleId = null; this.rule = emptyRule(); this.ruleDialogOpen.set(false); }
  ruleChanged(): boolean { return JSON.stringify(this.rule) !== this.savedRule; }
  /** Programmatic closes have already handled the draft. */
  ruleDialogVisibilityChanged(visible: boolean): void {
    if (!visible && this.ruleDialogOpen()) this.cancelRule();
  }
  private dialogOpen(): boolean { return this.ruleDialogOpen() || this.destinationDialogOpen() || !!this.confirmDelete(); }
  private rememberOpener(): void { if (!this.dialogOpen()) this.opener = document.activeElement; }
  /** One dialog can hand over to the next, and the CDK then has nothing left to return focus to. */
  restoreFocus(): void {
    if (this.dialogOpen() || document.activeElement !== document.body) return;
    (this.opener instanceof HTMLElement && this.opener.isConnected ? this.opener : this.heading().nativeElement).focus();
  }
  /** Shows the first field that stops a save, also when it sits in a closed disclosure. */
  private focusField(id: string): void {
    const field = document.getElementById(id);
    field?.closest('details')?.setAttribute('open', '');
    field?.focus();
  }
  changeMetric(metric: AlertMetric): void {
    if (this.rule.metric === metric) return;
    const saved = this.editingRule();
    this.rule.metric = metric; this.rule.threshold = saved?.metric === metric ? saved.threshold : defaultThresholds[metric];
  }
  thresholdVerb(metric: AlertMetric): string {
    return metric === 'usable_routes' ? 'drop below' : metric === 'success_rate' ? 'drops below' : 'rises above';
  }
  thresholdUnit(metric: AlertMetric): string { return metric === 'success_rate' ? '%' : metric === 'latency_ms' ? 'ms' : 'proxies'; }
  thresholdError(): string {
    if (this.rule.threshold === null) return this.submitted ? 'Enter a number.' : '';
    if (this.validThreshold()) return '';
    if (this.rule.metric === 'usable_routes') return 'Enter a whole number from 1 to 1,000,000,000.';
    if (this.rule.metric === 'latency_ms') return 'Enter a value above 0 and up to 65,535 ms.';
    return 'Enter a percentage from 0 to 100.';
  }
  draftScopeHint(): string {
    const {metric, rotator_id: rotatorId} = this.rule;
    if (this.rotatorsLoading()) return 'Loading your rotating proxies…';
    if (this.rotatorsError()) return 'Your rotating proxies could not be loaded.';
    if (metric === 'usable_routes') return '';
    const checks = metric === 'latency_ms' ? 'Average of successful checks' : 'Share of successful checks';
    return rotatorId === null ? `${checks} in the last 15 minutes.`
      : `${checks} in the last 15 minutes, for every proxy with this rotator's protocol.`;
  }
  sendsNothing(): boolean {
    return this.rule.destination_ids.length > 0 && !this.sendsTo(this.rule.destination_ids);
  }
  /** Used as the rule name when the name field is left blank. */
  suggestedRuleName({metric, threshold, rotator_id: rotatorId}: Pick<typeof this.rule, 'metric' | 'threshold' | 'rotator_id'> = this.rule): string {
    if (threshold === null || !this.validThreshold({metric, threshold})) return '';
    const unit = metric === 'usable_routes' ? '' : this.unit(metric);
    const name = `${this.metricLabel(metric)} ${this.comparison(metric)} ${threshold}${unit} · ${this.scopeName(rotatorId)}`;
    return clampBytes(name, nameLimitBytes);
  }
  ruleName(): string { return this.rule.name.trim() || this.suggestedRuleName(); }
  canSaveRule(): boolean { return this.workspace.canOperate() && !this.busy() && this.validThreshold() && !!this.ruleName(); }
  selectDestination(id: number, selected: boolean): void {
    this.rule.destination_ids = selected ? [...new Set([...this.rule.destination_ids, id])] : this.rule.destination_ids.filter(value => value !== id);
  }
  saveRule(): void {
    if (!this.canSaveRule() || this.rule.threshold === null) {
      this.submitted = true; this.focusField('alert-rule-threshold');
      return;
    }
    const payload: AlertRuleWrite = {...this.rule, name: this.ruleName(), threshold: this.rule.threshold};
    const created = this.editingRuleId === null;
    this.mutate(this.api.saveRule(this.editingRuleId, payload), created ? 'Alert created.' : 'Alert saved.', () => {
      this.cancelRule();
      if (this.activeSection() !== 'rules') this.selectSection('alerts-rules');
    });
  }
  newDestination(): void {
    if (!this.workspace.canAdminister()) return;
    this.editingDestinationId = null;
    this.openDestinationEditor(emptyDestination());
  }
  private openDestinationEditor(destination: typeof this.destination): void {
    if (!this.resumeRuleDialog) this.rememberOpener();
    this.destination = destination; this.savedDestination = JSON.stringify(destination);
    this.targetTouched = false; this.revealTarget = false; this.submitted = false;
    this.formError.set(''); this.destinationDialogOpen.set(true);
  }
  /** Sets the rule draft aside, creates a destination, then returns with it selected. */
  newDestinationFromRule(): void {
    if (!this.workspace.canAdminister() || !this.ruleDialogOpen()) return;
    this.resumeRuleDialog = true;
    this.ruleDialogOpen.set(false);
    this.newDestination();
  }
  resumesRule(): boolean { return this.resumeRuleDialog; }
  editDestination(destination: AlertDestination): void {
    if (!this.workspace.canAdminister()) return;
    this.activeSection.set('destinations');
    this.editingDestinationId = destination.id;
    this.openDestinationEditor({...emptyDestination(), name: destination.name, kind: destination.kind, enabled: destination.enabled, mention_mode: destination.mention_mode ?? 'none', mention_id: destination.mention_id ?? ''});
  }
  editingDestination(): AlertDestination | undefined { return this.destinationsById().get(this.editingDestinationId ?? 0); }
  cancelDestination(): void {
    this.editingDestinationId = null; this.destination = emptyDestination(); this.targetTouched = false; this.submitted = false;
    this.destinationDialogOpen.set(false);
    if (this.resumeRuleDialog) {
      this.resumeRuleDialog = false;
      this.formError.set(''); this.ruleDialogOpen.set(true);
    }
  }
  destinationChanged(): boolean { return JSON.stringify(this.destination) !== this.savedDestination; }
  destinationDialogVisibilityChanged(visible: boolean): void {
    if (!visible && this.destinationDialogOpen()) this.cancelDestination();
  }
  targetLabel(kind: AlertChannel): string {
    switch (kind) {
      case 'email': return 'Email address';
      case 'slack': return 'Slack incoming webhook URL';
      case 'discord': return 'Discord webhook URL';
      case 'webhook': return 'Endpoint URL';
    }
  }
  targetPlaceholder(kind: AlertChannel): string {
    switch (kind) {
      case 'email': return 'ops@example.com';
      case 'slack': return 'https://hooks.slack.com/services/…';
      case 'discord': return 'https://discord.com/api/webhooks/…';
      case 'webhook': return 'https://alerts.example.com/maglane';
    }
  }
  targetHint(kind: AlertChannel): string {
    switch (kind) {
      case 'email': return 'Email delivery requires SMTP to be configured on the server.';
      case 'slack': return 'In Slack, add the Incoming Webhooks app to a channel and copy its webhook URL.';
      case 'discord': return 'In Discord, open Channel settings → Integrations → Webhooks and copy the webhook URL.';
      case 'webhook': return 'Maglane sends a JSON POST request when an incident opens and when it recovers.';
    }
  }
  /** Mirrors the server's checks so mistakes show before saving. The server still validates. */
  targetError(): string {
    const target = this.destination.target.trim();
    if (!target) return this.editingDestinationId === null ? 'Required.' : '';
    if (target.length > 4096) return 'Must be at most 4,096 characters.';
    if (this.destination.kind === 'email') {
      return /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(target) && target.length <= 254 ? '' : 'Enter one email address, like ops@example.com.';
    }
    let url: URL;
    try { url = new URL(target); } catch { return 'Enter a full URL starting with https://.'; }
    if (url.hash) return 'Remove the # fragment from the URL.';
    const host = url.hostname.toLowerCase();
    if (this.destination.kind === 'slack' && (url.protocol !== 'https:' || url.port || !['hooks.slack.com', 'hooks.slack-gov.com'].includes(host) || !url.pathname.startsWith('/services/'))) {
      return 'Use a Slack incoming webhook URL that starts with https://hooks.slack.com/services/.';
    }
    if (this.destination.kind === 'discord' && (url.protocol !== 'https:' || url.port || host !== 'discord.com' || !url.pathname.startsWith('/api/webhooks/'))) {
      return 'Use a Discord webhook URL that starts with https://discord.com/api/webhooks/.';
    }
    if (this.destination.kind === 'webhook' && url.protocol !== 'https:' && url.protocol !== 'http:') return 'Use an https:// URL.';
    return '';
  }
  /** Used as the destination name when the name field is left blank. A second one of the same kind gets a number. */
  suggestedDestinationName(): string {
    const taken = new Set(this.page().destinations.filter(({id}) => id !== this.editingDestinationId).map(({name}) => name));
    const base = this.destinationNameFromTarget();
    for (let suffix = '', number = 2; ; suffix = ` ${number++}`) {
      const name = clampBytes(base, nameLimitBytes - suffix.length) + suffix;
      if (!taken.has(name)) return name;
    }
  }
  private destinationNameFromTarget(): string {
    const target = this.destination.target.trim();
    const valid = !!target && !this.targetError();
    switch (this.destination.kind) {
      case 'email': return valid ? target : 'Email';
      case 'slack': return 'Slack channel';
      case 'discord': return 'Discord channel';
      case 'webhook': return valid ? `Webhook · ${new URL(target).hostname}` : 'Webhook';
    }
  }
  destinationName(): string { return this.destination.name.trim() || this.suggestedDestinationName(); }
  canSaveDestination(): boolean {
    return this.workspace.canAdminister() && !this.busy() && !this.targetError() && this.validMention() && !!this.destinationName();
  }
  saveDestination(): void {
    if (!this.canSaveDestination()) {
      this.targetTouched = true; this.submitted = true;
      this.focusField(this.targetError() ? 'alert-destination-target' : 'alert-mention-id');
      return;
    }
    const payload: AlertDestinationWrite = {name: this.destinationName(), kind: this.destination.kind, enabled: this.destination.enabled};
    if (this.destination.target.trim()) payload.target = this.destination.target.trim();
    if (this.destination.kind === 'webhook' && (this.destination.signing_secret || this.destination.clear_signing_secret)) {
      payload.signing_secret = this.destination.clear_signing_secret ? '' : this.destination.signing_secret;
    }
    if (this.destination.kind === 'discord' || this.destination.kind === 'slack') {
      payload.mention_mode = this.destination.mention_mode;
      payload.mention_id = this.needsMentionId() ? this.destination.mention_id.trim() : '';
    }
    const created = this.editingDestinationId === null;
    this.mutate(this.api.saveDestination(this.editingDestinationId, payload), created ? 'Destination added.' : 'Destination saved.', saved => {
      if (created && this.resumeRuleDialog && saved?.id) this.rule.destination_ids = [...new Set([...this.rule.destination_ids, saved.id])];
      this.cancelDestination();
    });
  }
  changeChannel(kind: AlertChannel): void {
    if (this.editingDestinationId !== null) return;
    this.destination.kind = kind; this.destination.mention_mode = 'none'; this.destination.mention_id = '';
    // A webhook URL is a secret and would be readable in the email field.
    this.destination.target = ''; this.revealTarget = false;
    this.destination.signing_secret = ''; this.targetTouched = false;
  }
  mentionOptions(): {value: AlertMentionMode; label: string}[] {
    const options: {value: AlertMentionMode; label: string}[] = [{value: 'none', label: 'No mention'}, {value: 'here', label: '@here'}, {value: 'everyone', label: '@everyone'}];
    return this.destination.kind === 'discord' ? [...options, {value: 'role', label: 'Role by ID'}]
      : [...options, {value: 'channel', label: '@channel'}, {value: 'user_group', label: 'User group by ID'}];
  }
  needsMentionId(): boolean { return this.destination.mention_mode === 'role' || this.destination.mention_mode === 'user_group'; }
  validMention(): boolean {
    const {kind, mention_mode: mode, mention_id: rawId} = this.destination;
    if (kind !== 'discord' && kind !== 'slack') return mode === 'none';
    if (!this.mentionOptions().some(option => option.value === mode)) return false;
    const id = rawId.trim();
    if (mode === 'role') return /^[1-9][0-9]{0,19}$/.test(id) && BigInt(id) <= 18446744073709551615n;
    if (mode === 'user_group') return /^S[A-Z0-9]{1,31}$/.test(id);
    return true;
  }
  mentionError(): string {
    if (this.validMention() || (!this.submitted && !this.destination.mention_id)) return '';
    return this.destination.mention_mode === 'role' ? 'Enter the numeric role ID.' : 'Enter a group ID, like S0123456789.';
  }
  /** Current values of the options behind the disclosure. */
  destinationOptions(): string {
    const {kind, enabled, signing_secret: secret, clear_signing_secret: clear} = this.destination;
    const signed = !clear && (!!secret || !!this.editingDestination()?.signing_configured);
    return [
      kind === 'webhook' ? (signed ? 'signed' : 'not signed') : '',
      kind === 'slack' || kind === 'discord' ? this.mentionLabel(this.destination) || 'no mention' : '',
      enabled ? 'on' : 'off',
    ].filter(Boolean).join(', ');
  }
  mentionLabel(destination: Pick<AlertDestination, 'mention_mode' | 'mention_id'>): string {
    if (destination.mention_mode === 'role') return 'Role ' + destination.mention_id;
    if (destination.mention_mode === 'user_group') return 'User group ' + destination.mention_id;
    return destination.mention_mode && destination.mention_mode !== 'none' ? '@' + destination.mention_mode : '';
  }
  deleteConfirmed(): void {
    const item = this.confirmDelete();
    if (!item || (item.kind === 'rule' ? !this.workspace.canOperate() : !this.workspace.canAdminister())) return;
    this.mutate(item.kind === 'rule' ? this.api.deleteRule(item.id) : this.api.deleteDestination(item.id), item.kind === 'rule' ? 'Alert deleted.' : 'Destination deleted.', () => {
      this.confirmDelete.set(null);
      if (item.kind === 'rule' && this.editingRuleId === item.id) this.cancelRule();
      if (item.kind === 'destination') {
        if (this.editingDestinationId === item.id) this.cancelDestination();
        this.rule.destination_ids = this.rule.destination_ids.filter(id => id !== item.id);
      }
    });
  }
  requestDelete(kind: 'rule' | 'destination', id: number, name: string): void {
    this.rememberOpener();
    this.formError.set(''); this.confirmDelete.set({kind, id, name});
  }
  /** What the confirmation says besides the name. */
  deleteConsequences({kind, id}: {kind: 'rule' | 'destination'; id: number}): string[] {
    if (kind === 'rule') {
      const firing = this.page().rules.some(rule => rule.id === id && rule.active_incident_id);
      return [...(firing ? ['Its open incident closes without a recovery message.'] : []), 'Past incidents stay in the history.'];
    }
    const using = this.rulesUsingDestination(id);
    if (!using.length) return ['No alert uses it.'];
    const silenced = using.filter(rule => this.attachedDestinations(rule).length === 1);
    return [
      `${using.length === 1 ? '1 alert sends' : `${using.length} alerts send`} messages here: ${this.ruleNamesUsingDestination(id)}.`,
      ...(silenced.length ? [`${silenced.length === using.length ? (using.length === 1 ? 'It has' : 'They have') : `${silenced.length} of them ${silenced.length === 1 ? 'has' : 'have'}`} no other destination and will only appear in the history.`] : []),
      'Messages still waiting to be sent are canceled.',
    ];
  }
  rulesUsingDestination(id: number): AlertRule[] { return this.page().rules.filter(rule => rule.destination_ids.includes(id)); }
  ruleNamesUsingDestination(id: number): string {
    const names = this.rulesUsingDestination(id).map(rule => rule.name);
    return names.length > 6 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', ');
  }
  validThreshold({metric, threshold: value}: Pick<typeof this.rule, 'metric' | 'threshold'> = this.rule): boolean {
    if (value === null || !Number.isFinite(value)) return false;
    if (metric === 'usable_routes') return Number.isInteger(value) && value >= 1 && value <= 1_000_000_000;
    if (metric === 'latency_ms') return value > 0 && value <= 65535;
    return value >= 0 && value <= 100;
  }
  /** An open incident takes its state from its alert, so it reads the same here as in the list of alerts. */
  private openRule(incident: AlertIncident): AlertRule | undefined { return this.firingRules().find(rule => rule.active_incident_id === incident.id); }
  incidentTone(incident: AlertIncident): string {
    const rule = this.openRule(incident);
    if (rule) return this.statusTone(rule);
    return !incident.closed_at ? 'danger' : incident.close_reason === 'recovered' ? 'healthy' : 'neutral';
  }
  incidentLabel(incident: AlertIncident): string {
    const rule = this.openRule(incident);
    if (rule) return this.statusLabel(rule);
    return !incident.closed_at ? 'Open' : incident.close_reason === 'recovered' ? 'Recovered' : 'Closed';
  }
  incidentSentence(incident: AlertIncident): string {
    const opening = this.measuredSentence(incident, incident.opening_value, incident.closed_at ? '' : ' when it opened');
    if (incident.close_reason === 'configuration_changed') return `${opening}. Closed because the alert was changed.`;
    const current = this.openRule(incident)?.last_value ?? null;
    if (current !== null) return `${opening}, now ${this.amount(incident.metric, current)}`;
    return incident.closing_value === null ? opening : `${opening}, recovered at ${this.amount(incident.metric, incident.closing_value)}`;
  }
  /** Incidents mostly close on the day they opened, so the date is not repeated. */
  closedFormat(incident: AlertIncident): string {
    return new Date(incident.opened_at).toDateString() === new Date(incident.closed_at!).toDateString() ? 'HH:mm' : TIMESTAMP_FORMAT;
  }
  deliveriesFor(incident: AlertIncident): AlertDelivery[] { return this.page().deliveries.filter(delivery => delivery.incident_id === incident.id); }
  deliverySummary(deliveries: AlertDelivery[]): {failed: boolean; text: string} {
    const count = (...statuses: string[]) => deliveries.filter(delivery => statuses.includes(delivery.status)).length;
    const [label, matching] = ([['failed', count('failed')], ['waiting', count('pending', 'processing')], ['canceled', count('canceled')]] as const)
      .find(([, matches]) => matches) ?? ['sent', deliveries.length];
    const share = matching === deliveries.length ? '' : `${matching} of `;
    return {failed: label === 'failed', text: `${share}${deliveries.length} message${deliveries.length === 1 ? '' : 's'} ${label}`};
  }
  canRetry(delivery: AlertDelivery, incident: AlertIncident): boolean {
    return delivery.status === 'failed' && this.workspace.canAdminister() && incident.close_reason !== 'configuration_changed'
      && this.page().rules.some(r => r.id === incident.rule_id && r.revision === incident.rule_revision)
      && this.page().destinations.some(d => d.id === delivery.destination_id && d.enabled)
      && !this.page().deliveries.some(d => d.incident_id === delivery.incident_id && d.destination_id === delivery.destination_id && d.id > delivery.id);
  }
  retryDelivery(id: number): void {
    if (this.workspace.canAdminister()) this.mutate(this.api.retryDelivery(id), 'Notification queued for retry.', () => {}, this.error);
  }
  /** Failures go to `errorTarget`: the open dialog's notice by default, or the page notice. */
  private mutate<T>(request: Observable<T>, message: string, done: (result: T) => void = () => {}, errorTarget = this.formError): void {
    if (this.busy()) return;
    const workspaceId = this.workspace.current()?.id;
    const version = ++this.actionVersion;
    this.busy.set(true); errorTarget.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (workspaceId !== this.workspace.current()?.id || version !== this.actionVersion) return;
        this.busy.set(false); this.toggling.set(null); done(result); this.notification.showSuccess(message); this.load(this.cursor);
      },
      error: err => {
        if (workspaceId !== this.workspace.current()?.id || version !== this.actionVersion) return;
        this.busy.set(false); this.toggling.set(null); errorTarget.set(this.errorMessage(err));
      },
    });
  }
  private errorMessage(err: unknown, fallback = 'Could not load or save alerts. Try again.'): string {
    const response = err as {error?: {error?: string; message?: string}};
    return response?.error?.error || response?.error?.message || fallback;
  }
}
