import {HlmSkeleton} from '@spartan-ng/helm/skeleton';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';
import {DialogComponent} from '../shared/ui/dialog.component';
import {DatePipe, DecimalPipe, NgTemplateOutlet, TitleCasePipe} from '@angular/common';
import {Component, DestroyRef, ElementRef, LOCALE_ID, OnInit, computed, effect, inject, signal, untracked, viewChild, viewChildren} from '@angular/core';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {interval} from 'rxjs';
import {FormsModule} from '@angular/forms';

import {finalize, map, switchMap} from 'rxjs/operators';
import {
  WorkspaceInvitation,
  WorkspaceInvitationResponse,
  WorkspaceInvitationWriteRequest,
  WorkspaceMember,
  WorkspaceMemberWriteRequest,
  WorkspaceRole,
  ROLE_DESCRIPTIONS,
} from '../models/Workspace';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {UserService} from '../services/authorization/user.service';
import {formatApproximateDuration} from '../shared/cadence-format';
import {PageLoadErrorComponent} from '../shared/page-load-error/page-load-error.component';
import {SaveBarComponent} from '../shared/save-bar/save-bar.component';
import {SelectComponent} from '../shared/ui/select.component';
import {VisibleRowsDirective} from '../shared/visible-rows.directive';
import {HasUnsavedChanges, UnsavedChangesService} from '../settings/unsaved-changes/unsaved-changes.service';
import {AllowanceForecastChartComponent, ForecastSeries} from './allowance-forecast-chart.component';
import {calendarDaysUntil} from './calendar-days';

/** The workspace pages. They share one component, so moving between them keeps the loaded workspace. */
export type WorkspaceSection = 'usage' | 'members' | 'general';

const SECTION_TITLES: Record<WorkspaceSection, string> = {usage: 'Usage', members: 'Members', general: 'General'};

/** The `section` parameter of the workspace route; /workspace has none. */
function sectionFromRoute(section: string | null): WorkspaceSection {
  return section === 'members' ? 'members' : section === 'settings' ? 'general' : 'usage';
}

/**
 * How long workspace data, including metered allowance usage, may be shown
 * before the page reloads it. The backend recomputes cadence every minute.
 */
export const WORKSPACE_USAGE_MAX_AGE_MS = 60_000;

type InvitationRole = WorkspaceInvitation['role'];

export type CadenceKind = 'checks' | 'scrapes';
export type CadenceUnit = 'minutes' | 'hours' | 'days';

export interface CadenceDraft {
  mode: 'automatic' | 'fixed';
  value: number;
  unit: CadenceUnit;
}

const CADENCE_KINDS: readonly CadenceKind[] = ['checks', 'scrapes'];
const cadenceUnitSeconds: Record<CadenceUnit, number> = {minutes: 60, hours: 3600, days: 86400};

/** Picks the largest unit that expresses a stored interval exactly. */
export function cadenceDraftFromSeconds(seconds: number): CadenceDraft {
  if (!seconds) {
    return {mode: 'automatic', value: 1, unit: 'hours'};
  }
  for (const unit of ['days', 'hours', 'minutes'] as CadenceUnit[]) {
    if (seconds % cadenceUnitSeconds[unit] === 0) {
      return {mode: 'fixed', value: seconds / cadenceUnitSeconds[unit], unit};
    }
  }
  return {mode: 'fixed', value: Math.max(1, Math.round(seconds / 60)), unit: 'minutes'};
}

/** The interval in seconds; 0 means automatic. */
function cadenceSeconds(draft: CadenceDraft): number {
  return draft.mode === 'automatic' ? 0 : Math.max(0, Math.round((Number(draft.value) || 0) * cadenceUnitSeconds[draft.unit]));
}

export interface AllowanceMeter {
  id: 'checks' | 'scrapes';
  label: string;
  unit: string;
  used: number;
  monthly: number;
  percent: number;
  exhausted: boolean;
  /** No monthly limit: no progress bar, and a fixed interval is required. */
  unlimited: boolean;
  /** What the saved schedule does. */
  cadence: string;
  /** Set when a fixed interval uses up the allowance before the month ends. */
  runOutWarning: string | null;
  /** Short schedule summary, such as "Automatic · every 14 minutes". */
  schedule: string;
  /** What happens by the end of the period, such as "Lasts the month"; empty when nothing runs. */
  outlook: string;
  outlookTone: 'ok' | 'warn' | 'stopped' | 'neutral';
  /** Line colour on the allowance chart. */
  color: string;
  /** No monthly limit and no fixed interval yet. */
  needsInterval: boolean;
}

/** Categorical colours for the allowance chart, validated for colour-vision deficiencies on the dark card. */
export const ALLOWANCE_SERIES_COLORS: Record<CadenceKind, string> = {checks: '#22a37a', scrapes: '#8f7ae0'};

export interface RouteUse {
  active: number;
  /** Stored but not counted against the limit. */
  paused: number;
  /** null when the workspace has no limit. */
  limit: number | null;
  available: number;
  percent: number;
}

/** What the access panel shows: a member, a pending invitation, or a new invitation. */
export type AccessPanel =
  | {kind: 'member'; userId: number}
  | {kind: 'invitation'; id: number}
  | {kind: 'invite'};

interface OwnershipChange {
  member: WorkspaceMember;
  role: WorkspaceRole;
}

@Component({
  selector: 'app-workspace',
  standalone: true,
  imports: [
    HlmButton, HlmInput, HlmSkeleton, HlmSwitch,
    DialogComponent,
    PageLoadErrorComponent,
    SaveBarComponent,
    SelectComponent,
    VisibleRowsDirective,
    AllowanceForecastChartComponent,
    FormsModule,
    DatePipe,
    DecimalPipe,
    NgTemplateOutlet,
    TitleCasePipe,
  ],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss',
})
export class WorkspaceComponent implements OnInit, HasUnsavedChanges {
  readonly members = signal<WorkspaceMember[]>([]);
  readonly invitations = signal<WorkspaceInvitation[]>([]);
  readonly loadingMembers = signal(false);
  readonly loadingInvitations = signal(false);
  readonly membersError = signal<string | null>(null);
  readonly invitationsError = signal<string | null>(null);
  readonly workspaceError = signal<string | null>(null);
  readonly inviteError = signal<string | null>(null);
  /** Whether the workspace name is being saved. */
  readonly saving = signal(false);
  readonly creatingWorkspace = signal(false);
  readonly sendingInvitation = signal(false);
  readonly savingMemberIds = signal<Record<number, boolean>>({});
  readonly savingInvitationIds = signal<Record<number, boolean>>({});
  readonly section = signal<WorkspaceSection>('usage');
  readonly title = computed(() => SECTION_TITLES[this.section()]);
  readonly createOpen = signal(false);
  readonly createError = signal<string | null>(null);
  readonly memberSearch = signal('');
  readonly removalTarget = signal<WorkspaceMember | null>(null);
  readonly revokeTarget = signal<WorkspaceInvitation | null>(null);
  readonly ownershipChange = signal<OwnershipChange | null>(null);
  readonly removingMember = signal(false);
  readonly revokingInvitation = signal(false);
  readonly savingAllowances = signal(false);
  readonly isInstanceAdmin = UserService.isAdmin();
  readonly savingCadence = signal(false);
  readonly scheduleOpen = signal(false);
  readonly canAdjustSchedule = computed(() => this.workspaces.canOperate() || this.isInstanceAdmin);
  /** Whether the monthly allowances are unfolded in the schedule panel. */
  readonly allowancesOpen = signal(false);
  readonly accessPanel = signal<AccessPanel | null>(null);
  /** Why the last attempt to save in a side sheet failed. */
  readonly sheetError = signal('');
  readonly roleDescriptions = ROLE_DESCRIPTIONS;
  readonly cadenceUnits: CadenceUnit[] = ['minutes', 'hours', 'days'];
  cadenceDrafts: Record<CadenceKind, CadenceDraft> = {
    checks: cadenceDraftFromSeconds(0),
    scrapes: cadenceDraftFromSeconds(0),
  };
  allowanceChecks: number | null = null;
  allowanceScrapes: number | null = null;
  allowanceUnlimitedChecks = false;
  allowanceUnlimitedScrapes = false;

  readonly allowanceMeters = computed<AllowanceMeter[]>(() => {
    const allowances = this.workspaces.current()?.allowances;
    if (!allowances) {
      return [];
    }
    const resumes = this.formatDate(allowances.period_end);
    const meter = (
      id: AllowanceMeter['id'], label: string, unit: string, used: number, monthly: number,
      exhausted: boolean, intervalSeconds: number, perCycle: number,
      plural: string, singular: string, verb: string,
    ): AllowanceMeter => {
      let cadence: string;
      const fixed = id === 'checks'
        ? allowances.requested_check_interval_seconds > 0
        : allowances.requested_scrape_interval_seconds > 0;
      const unlimited = id === 'checks' ? allowances.unlimited_checks : allowances.unlimited_scrapes;
      const needsInterval = id === 'checks' ? allowances.needs_check_interval : allowances.needs_scrape_interval;
      if (needsInterval) {
        cadence = `No monthly limit. Until you choose an interval, each ${singular} is ${verb} every hour.`;
      } else if (exhausted) {
        cadence = `Allowance used. ${label} resume on ${resumes}.`;
      } else if (!allowances.computed_at) {
        cadence = 'Cadence is calculated within a minute.';
      } else if (perCycle === 0) {
        cadence = `No active ${plural} yet.`;
      } else {
        cadence = `${fixed ? 'Fixed interval: each' : 'Each'} ${singular} is ${verb} ${formatApproximateDuration(intervalSeconds)}.`;
      }
      const runOut = id === 'checks' ? allowances.checks_run_out_at : allowances.scrapes_run_out_at;
      const runOutWarning = !exhausted && runOut
        ? `At this interval the allowance runs out around ${this.formatDate(runOut)}, and ${label.toLowerCase()} stop until next month.`
        : null;
      const mode = fixed ? 'Fixed' : 'Automatic';
      const schedule = needsInterval
        ? 'No interval chosen · hourly for now'
        : !allowances.computed_at ? `${mode} · interval not calculated yet`
          : perCycle === 0 ? `${mode} · no active ${plural}`
            : intervalSeconds > 0 ? `${mode} · ${formatApproximateDuration(intervalSeconds)}` : mode;
      let outlook = perCycle > 0 ? 'Lasts the month' : '';
      let outlookTone: AllowanceMeter['outlookTone'] = 'ok';
      if (unlimited) {
        outlook = 'No monthly limit';
        outlookTone = 'neutral';
      } else if (exhausted) {
        outlook = `Used up · resumes ${resumes}`;
        outlookTone = 'stopped';
      } else if (runOut) {
        outlook = `Runs out ${this.formatDate(runOut)}`;
        outlookTone = 'warn';
      }
      return {
        id, label, unit, used, monthly, exhausted, unlimited, cadence,
        schedule, outlook, outlookTone, color: ALLOWANCE_SERIES_COLORS[id], needsInterval,
        runOutWarning: unlimited ? null : runOutWarning,
        percent: unlimited ? 0 : monthly > 0 ? Math.min(100, Math.round((used / monthly) * 100)) : 100,
      };
    };
    return [
      meter('checks', 'Checks', 'checks', allowances.used_checks, allowances.monthly_checks,
        allowances.checks_exhausted, allowances.check_interval_seconds,
        allowances.checks_per_cycle, 'proxies', 'proxy', 'checked'),
      meter('scrapes', 'Scrapes', 'scrapes', allowances.used_scrapes, allowances.monthly_scrapes,
        allowances.scrapes_exhausted, allowances.scrape_interval_seconds,
        allowances.scrapes_per_cycle, 'sources', 'source', 'scraped'),
    ];
  });

  readonly allowanceSummary = computed(() => this.allowanceMeters()
    .map(meter => `${meter.unlimited ? 'unlimited' : this.compactNumber(meter.monthly)} ${meter.unit}`)
    .join(', '));

  /** Allowance use and its projection for every metric that has a monthly limit. */
  readonly forecast = computed(() => {
    const allowances = this.workspaces.current()?.allowances;
    if (!allowances) {
      return null;
    }
    const start = Date.parse(allowances.period_start);
    const end = Date.parse(allowances.period_end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return null;
    }
    const now = Math.min(Math.max(Date.now(), start), end);
    const series = this.allowanceMeters()
      .filter(meter => !meter.unlimited && meter.monthly > 0)
      .map(meter => this.forecastSeries(meter, start, end, now));
    return {start, end, now, series};
  });

  /** Whether any line of the forecast leaves zero, so the chart has something to show. */
  readonly forecastHasData = computed(() =>
    !!this.forecast()?.series.some(series => series.projected.some(point => point.percent > 0)));

  readonly periodDaysLeft = computed(() => {
    const forecast = this.forecast();
    return forecast ? calendarDaysUntil(forecast.end, forecast.now) : 0;
  });

  /** Active routes against the activation limit; paused routes do not count. */
  readonly routeUse = computed<RouteUse | null>(() => {
    const capacity = this.workspaces.current()?.capacity;
    if (!capacity) {
      return null;
    }
    const active = capacity.active_routes;
    const limit = capacity.activation_limit;
    return {
      active,
      limit,
      paused: Math.max(0, capacity.stored_routes - active),
      available: Math.max(0, (limit ?? 0) - active),
      // A limit of 0 allows no active proxies, so it is always used up.
      percent: limit === null ? 0 : limit > 0 ? Math.min(100, Math.round((active / limit) * 100)) : 100,
    };
  });

  readonly routeWarning = computed(() => {
    const percent = this.routeUse()?.percent ?? 0;
    if (percent >= 100) {
      return 'Limit reached. New proxies stay paused until there is room.';
    }
    return percent >= 80 ? 'Close to the limit. New proxies stay paused once it is reached.' : null;
  });

  /** The subscription period and what happens at its end; null when there is none, or nothing to bill. */
  readonly billingPeriod = computed(() => {
    const subscription = this.workspaces.current()?.subscription;
    if (subscription?.plan_code === 'self-hosted') {
      return null;
    }
    if (!subscription?.current_period_end) {
      return subscription?.cancel_at_period_end ? 'Ends with the current period' : null;
    }
    const start = subscription.current_period_start;
    return `${start ? `${this.formatDate(start)} – ` : 'Until '}${this.formatDate(subscription.current_period_end)}, `
      + (subscription.cancel_at_period_end ? 'then ends' : 'then renews');
  });

  readonly panelMember = computed(() => {
    const panel = this.accessPanel();
    return panel?.kind === 'member' ? this.members().find(member => member.user_id === panel.userId) ?? null : null;
  });

  readonly panelInvitation = computed(() => {
    const panel = this.accessPanel();
    return panel?.kind === 'invitation' ? this.invitations().find(invitation => invitation.id === panel.id) ?? null : null;
  });

  readonly ownerCount = computed(() => this.members().filter(member => member.role === 'owner').length);

  /** The edited workspace name; null while it shows the saved one. */
  nameDraft: string | null = null;
  newWorkspaceName = '';
  inviteEmail = '';
  inviteRole: InvitationRole = 'operator';
  inviteBillingAdmin = false;
  memberEdits: Record<number, WorkspaceMemberWriteRequest> = {};
  invitationEdits: Record<number, WorkspaceInvitationWriteRequest> = {};

  readonly ownerMemberRoles: WorkspaceRole[] = ['owner', 'admin', 'operator', 'viewer'];
  readonly ownerInvitationRoles: InvitationRole[] = ['admin', 'operator', 'viewer'];
  readonly adminRoles: InvitationRole[] = ['operator', 'viewer'];

  constructor(
    readonly workspaces: WorkspaceService,
    private readonly http: HttpService,
    private readonly notification: NotificationService,
  ) {
    this.route?.paramMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(params => this.showSection(sectionFromRoute(params.get('section'))));
    effect(() => {
      if (this.scheduleRequested() && this.workspaces.current()) {
        untracked(() => this.openRequestedSchedule());
      }
    });
  }

  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  /** Missing where the page is rendered without its route, such as in isolated tests. */
  private readonly route = inject(ActivatedRoute, {optional: true});
  /** Other pages link to the schedule panel with ?schedule. */
  private readonly scheduleRequested = this.route
    ? toSignal(this.route.queryParamMap.pipe(map(params => params.has('schedule'))), {initialValue: false})
    : signal(false);
  private readonly inviteEmailField = viewChild<ElementRef<HTMLInputElement>>('inviteEmailField');
  private readonly roleOptions = viewChildren<ElementRef<HTMLInputElement>>('roleOption');
  private readonly unsaved = inject(UnsavedChangesService);
  private readonly user = inject(UserService);
  /** The app locale, so dates built in code match the date pipe. */
  readonly locale = inject(LOCALE_ID);

  ngOnInit(): void {
    this.loadWorkspace();
    // Usage and cadence change while the page is open. Reload them in the
    // background without resetting drafts the user is editing.
    interval(WORKSPACE_USAGE_MAX_AGE_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      this.workspaces.load(false, WORKSPACE_USAGE_MAX_AGE_MS).subscribe({error: () => undefined});
    });
  }

  loadWorkspace(force = false): void {
    this.workspaceError.set(null);
    this.workspaces.load(force, WORKSPACE_USAGE_MAX_AGE_MS).subscribe({
      next: () => this.syncCurrentWorkspace(),
      error: error => this.workspaceError.set(this.errorMessage(error)),
    });
  }

  syncCurrentWorkspace(): void {
    const current = this.workspaces.current();
    if (!current) {
      this.members.set([]);
      this.invitations.set([]);
      return;
    }
    this.loadMembers();
    if (this.workspaces.canAdminister()) {
      this.loadInvitations();
    } else {
      this.invitations.set([]);
      this.invitationsError.set(null);
    }
  }

  /** Always starts from the saved schedule, so closing the panel drops what was not saved. */
  openSchedule(): void {
    this.cadenceDrafts = {checks: this.savedCadence('checks'), scrapes: this.savedCadence('scrapes')};
    this.resetAllowanceDrafts();
    this.allowancesOpen.set(false);
    this.sheetError.set('');
    this.scheduleOpen.set(true);
  }

  closeSchedule(): void {
    if (!this.savingCadence() && !this.savingAllowances()) {
      this.scheduleOpen.set(false);
    }
  }

  /** Large counts in short form, such as 1.82M; smaller ones in full. */
  compactNumber(value: number): string {
    const [divisor, unit] = value >= 1_000_000_000 ? [1_000_000_000, 'B']
      : value >= 1_000_000 ? [1_000_000, 'M']
        : value >= 100_000 ? [1000, 'K'] : [1, ''];
    return (value / divisor).toLocaleString(this.locale, {maximumFractionDigits: 2}) + unit;
  }

  /** An interval in its largest exact unit, such as "5 minutes". */
  formatInterval(seconds: number): string {
    const {value, unit} = seconds % 60 ? {value: seconds, unit: 'seconds'} : cadenceDraftFromSeconds(seconds);
    return `${value.toLocaleString(this.locale)} ${value === 1 ? unit.slice(0, -1) : unit}`;
  }

  /** Opens the invitation panel on Members. */
  async startInvite(): Promise<void> {
    if (!this.workspaces.canAdminister()) {
      return;
    }
    if (this.section() !== 'members') {
      if (!this.route) {
        this.showSection('members');
      } else if (!await this.router.navigate(['/workspace/members'])) {
        return;
      }
    }
    this.sheetError.set('');
    this.inviteError.set(null);
    this.accessPanel.set({kind: 'invite'});
  }

  hasUnsavedChanges(): boolean {
    return this.section() === 'general' && this.workspaces.canAdminister() && this.nameChanged();
  }

  nameChanged(): boolean {
    return this.nameDraft !== null && this.nameDraft.trim() !== this.workspaces.current()?.name;
  }

  openMemberPanel(member: WorkspaceMember): void {
    if (!this.canEditMember(member)) {
      return;
    }
    this.sheetError.set('');
    this.memberEdits[member.user_id] = {role: member.role, billing_admin: member.billing_admin};
    this.accessPanel.set({kind: 'member', userId: member.user_id});
  }

  openInvitationPanel(invitation: WorkspaceInvitation): void {
    if (!this.canManageInvitation(invitation)) {
      return;
    }
    this.sheetError.set('');
    this.invitationEdits[invitation.id] = this.invitationDraft(invitation);
    this.accessPanel.set({kind: 'invitation', id: invitation.id});
  }

  /** Closes the access panel and drops its unsaved edits. */
  closeAccessPanel(): void {
    const panel = this.accessPanel();
    if (this.accessPanelBusy()) {
      return;
    }
    const member = this.panelMember();
    const invitation = this.panelInvitation();
    if (member) {
      this.memberEdits[member.user_id] = {role: member.role, billing_admin: member.billing_admin};
    }
    if (invitation) {
      this.invitationEdits[invitation.id] = this.invitationDraft(invitation);
    }
    if (panel?.kind === 'invite') {
      this.inviteError.set(null);
    }
    this.accessPanel.set(null);
  }

  accessPanelDirty(): boolean {
    const member = this.panelMember();
    const invitation = this.panelInvitation();
    return (!!member && this.isMemberDirty(member)) || (!!invitation && this.invitationDirty(invitation));
  }

  accessPanelBusy(): boolean {
    const member = this.panelMember();
    const invitation = this.panelInvitation();
    return (!!member && !!this.savingMemberIds()[member.user_id])
      || (!!invitation && !!this.savingInvitationIds()[invitation.id])
      || (this.accessPanel()?.kind === 'invite' && this.sendingInvitation());
  }

  /** Saves the member or invitation access edited in the panel. */
  saveAccessPanel(): void {
    const member = this.panelMember();
    const invitation = this.panelInvitation();
    if (member) {
      this.saveMember(member);
    } else if (invitation) {
      this.saveInvitation(invitation);
    }
  }

  closeCreate(): void {
    if (!this.creatingWorkspace()) {
      this.createOpen.set(false);
      this.createError.set(null);
      this.newWorkspaceName = '';
    }
  }

  /** Switches to the new workspace, which reloads the page. */
  async createWorkspace(): Promise<void> {
    const name = this.newWorkspaceName.trim();
    if (this.creatingWorkspace()) {
      return;
    }
    this.createError.set(name ? null : 'Enter a name.');
    if (!name || !await this.unsaved.confirmLeave({reloads: true})) {
      return;
    }
    this.creatingWorkspace.set(true);
    this.http.createWorkspace(name).pipe(
      switchMap(created => this.workspaces.refresh().pipe(
        switchMap(() => this.workspaces.switchTo(created.id)),
      )),
      finalize(() => this.creatingWorkspace.set(false)),
    ).subscribe({
      error: error => {
        this.unsaved.stay();
        this.createError.set(`Could not create the workspace: ${this.errorMessage(error)}`);
      },
    });
  }

  renameWorkspace(): void {
    const current = this.workspaces.current();
    const name = this.nameDraft?.trim();
    if (!current || !name || name === current.name || !this.workspaces.canAdminister() || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.http.renameWorkspace(current.id, name).pipe(
      switchMap(() => this.workspaces.refresh()),
      finalize(() => this.saving.set(false)),
    ).subscribe({
      next: () => {
        this.nameDraft = null;
        this.notification.showSuccess('Workspace renamed');
      },
      error: error => this.showError('Could not rename workspace', error),
    });
  }

  readonly retryMembers = () => this.loadMembers();
  readonly retryInvitations = () => this.loadInvitations();

  loadMembers(): void {
    const current = this.workspaces.current();
    if (!current) {
      return;
    }
    this.loadingMembers.set(true);
    this.membersError.set(null);
    this.http.getWorkspaceMembers(current.id).pipe(
      finalize(() => this.loadingMembers.set(false)),
    ).subscribe({
      next: members => {
        this.members.set(members);
        this.memberEdits = Object.fromEntries(members.map(member => [member.user_id, {
          role: member.role,
          billing_admin: member.billing_admin,
        }]));
      },
      error: error => this.membersError.set(this.errorMessage(error)),
    });
  }

  filteredMembers(): WorkspaceMember[] {
    const query = this.memberSearch().trim().toLowerCase();
    return query ? this.members().filter(member => member.email.toLowerCase().includes(query)) : this.members();
  }

  filteredInvitations(): WorkspaceInvitation[] {
    const query = this.memberSearch().trim().toLowerCase();
    return query
      ? this.invitations().filter(invitation => invitation.invitee_email.toLowerCase().includes(query))
      : this.invitations();
  }

  isCurrentUser(member: WorkspaceMember): boolean {
    const email = this.user.email();
    return !!email && member.email.toLowerCase() === email.toLowerCase();
  }

  setMemberRole(member: WorkspaceMember, role: WorkspaceRole): void {
    if (!this.canEditMember(member)) {
      return;
    }
    if ((member.role === 'owner') !== (role === 'owner')) {
      this.ownershipChange.set({member, role});
      // The click moved the picker, but the role only changes once the user confirms.
      const current = this.memberEdits[member.user_id]?.role ?? member.role;
      for (const {nativeElement: option} of this.roleOptions()) {
        option.checked = option.value === current;
      }
      return;
    }
    this.updateMemberDraft(member.user_id, {role});
  }

  setMemberBilling(member: WorkspaceMember, billingAdmin: boolean): void {
    if (!this.canEditMemberBilling(member)) {
      return;
    }
    this.updateMemberDraft(member.user_id, {billing_admin: billingAdmin});
  }

  confirmOwnershipChange(): void {
    const change = this.ownershipChange();
    if (!change) {
      return;
    }
    const currentDraft = this.memberEdits[change.member.user_id] ?? {
      role: change.member.role,
      billing_admin: change.member.billing_admin,
    };
    const payload: WorkspaceMemberWriteRequest = {
      ...currentDraft,
      role: change.role,
      billing_admin: change.role === 'owner' ? true : currentDraft.billing_admin,
    };
    this.ownershipChange.set(null);
    this.saveMember(change.member, payload);
  }

  saveMember(member: WorkspaceMember, override?: WorkspaceMemberWriteRequest): void {
    const current = this.workspaces.current();
    const payload = override ?? this.memberEdits[member.user_id];
    if (!current || !payload || !this.canEditMember(member) || this.savingMemberIds()[member.user_id]) {
      return;
    }
    if (!override && !this.isMemberDirty(member)) {
      return;
    }
    this.sheetError.set('');
    this.setBusy(this.savingMemberIds, member.user_id, true);
    this.http.updateWorkspaceMember(current.id, member.user_id, payload).pipe(
      finalize(() => this.setBusy(this.savingMemberIds, member.user_id, false)),
    ).subscribe({
      next: () => {
        this.members.update(members => members.map(candidate => candidate.user_id === member.user_id
          ? {...candidate, role: payload.role, billing_admin: payload.billing_admin}
          : candidate));
        this.memberEdits[member.user_id] = {...payload};
        this.closePanelFor({kind: 'member', userId: member.user_id});
        this.notification.showSuccess('Member access updated');
        this.workspaces.refresh().subscribe({error: () => undefined});
      },
      error: error => this.sheetError.set(`Could not change the access: ${this.errorMessage(error)}`),
    });
  }

  requestMemberRemoval(member: WorkspaceMember): void {
    if (!this.canEditMember(member) || this.savingMemberIds()[member.user_id]) {
      return;
    }
    this.removalTarget.set(member);
  }

  confirmMemberRemoval(): void {
    const current = this.workspaces.current();
    const member = this.removalTarget();
    if (!current || !member || !this.canEditMember(member) || this.removingMember()) {
      return;
    }
    this.removingMember.set(true);
    this.http.removeWorkspaceMember(current.id, member.user_id).pipe(
      finalize(() => this.removingMember.set(false)),
    ).subscribe({
      next: () => {
        this.members.update(members => members.filter(candidate => candidate.user_id !== member.user_id));
        delete this.memberEdits[member.user_id];
        this.removalTarget.set(null);
        this.closePanelFor({kind: 'member', userId: member.user_id});
        this.notification.showSuccess('Workspace member removed');
        this.workspaces.refresh().subscribe({
          next: () => {
            if (this.workspaces.current()?.id !== current.id) {
              this.syncCurrentWorkspace();
            }
          },
          error: () => undefined,
        });
      },
      error: error => this.showError('Could not remove workspace member', error),
    });
  }

  /** Whether the current user may change the role of this member or remove them. The only owner has to stay. */
  canEditMember(member: WorkspaceMember): boolean {
    if (this.workspaces.isOwner()) {
      return member.role !== 'owner' || this.ownerCount() > 1;
    }
    return this.workspaces.current()?.role === 'admin'
      && (member.role === 'operator' || member.role === 'viewer')
      && !member.billing_admin;
  }

  canEditMemberBilling(member: WorkspaceMember): boolean {
    return this.workspaces.isOwner() && member.role !== 'owner';
  }

  memberRoleOptions(): WorkspaceRole[] {
    return this.workspaces.isOwner() ? this.ownerMemberRoles : this.adminRoles;
  }

  isMemberDirty(member: WorkspaceMember): boolean {
    const edit = this.memberEdits[member.user_id];
    return !!edit && (edit.role !== member.role || edit.billing_admin !== member.billing_admin);
  }

  loadInvitations(): void {
    const current = this.workspaces.current();
    if (!current || !this.workspaces.canAdminister()) {
      return;
    }
    this.loadingInvitations.set(true);
    this.invitationsError.set(null);
    this.http.getWorkspaceInvitations(current.id).pipe(
      finalize(() => this.loadingInvitations.set(false)),
    ).subscribe({
      next: invitations => {
        this.invitations.set(this.sortInvitations(invitations));
        this.resetInvitationEdits(invitations);
      },
      error: error => this.invitationsError.set(this.errorMessage(error)),
    });
  }

  sendInvitation(): void {
    const current = this.workspaces.current();
    const email = this.inviteEmail.trim();
    if (!current || !this.workspaces.canAdminister() || this.sendingInvitation()) {
      return;
    }
    if (!email) {
      this.inviteError.set('Enter an email address.');
      return;
    }
    this.inviteError.set(null);
    this.sendingInvitation.set(true);
    this.http.createWorkspaceInvitation(current.id, {
      email,
      role: this.inviteRole,
      billing_admin: this.workspaces.isOwner() && this.inviteBillingAdmin,
    }).pipe(
      finalize(() => this.sendingInvitation.set(false)),
    ).subscribe({
      next: response => {
        this.invitations.update(invitations => this.sortInvitations([...invitations, response.invitation]));
        this.invitationEdits[response.invitation.id] = this.invitationDraft(response.invitation);
        this.inviteEmail = '';
        this.inviteRole = 'operator';
        this.inviteBillingAdmin = false;
        this.closePanelFor({kind: 'invite'});
        this.showInvitationResult('Invitation created', response);
      },
      error: error => {
        this.inviteError.set(this.errorMessage(error));
        // The button that was pressed is disabled while sending, which drops its focus.
        this.inviteEmailField()?.nativeElement.focus();
      },
    });
  }

  canManageInvitation(invitation: WorkspaceInvitation): boolean {
    if (this.workspaces.isOwner()) {
      return true;
    }
    return this.workspaces.current()?.role === 'admin'
      && invitation.role !== 'admin'
      && !invitation.billing_admin;
  }

  invitationRoleOptions(): InvitationRole[] {
    return this.workspaces.isOwner() ? this.ownerInvitationRoles : this.adminRoles;
  }

  setInvitationRole(invitation: WorkspaceInvitation, role: InvitationRole): void {
    if (!this.canManageInvitation(invitation)) {
      return;
    }
    this.invitationEdits[invitation.id] = {
      ...(this.invitationEdits[invitation.id] ?? this.invitationDraft(invitation)),
      role,
    };
  }

  setInvitationBilling(invitation: WorkspaceInvitation, billingAdmin: boolean): void {
    if (!this.workspaces.isOwner() || !this.canManageInvitation(invitation)) {
      return;
    }
    this.invitationEdits[invitation.id] = {
      ...(this.invitationEdits[invitation.id] ?? this.invitationDraft(invitation)),
      billing_admin: billingAdmin,
    };
  }

  invitationDirty(invitation: WorkspaceInvitation): boolean {
    const edit = this.invitationEdits[invitation.id];
    return !!edit && (edit.role !== invitation.role || edit.billing_admin !== invitation.billing_admin);
  }

  saveInvitation(invitation: WorkspaceInvitation): void {
    const current = this.workspaces.current();
    const payload = this.invitationEdits[invitation.id];
    if (!current || !payload || !this.canManageInvitation(invitation) || !this.invitationDirty(invitation) || this.savingInvitationIds()[invitation.id]) {
      return;
    }
    this.sheetError.set('');
    this.setBusy(this.savingInvitationIds, invitation.id, true);
    this.http.updateWorkspaceInvitation(current.id, invitation.id, payload).pipe(
      finalize(() => this.setBusy(this.savingInvitationIds, invitation.id, false)),
    ).subscribe({
      next: response => {
        this.invitations.update(invitations => invitations.map(candidate => candidate.id === invitation.id ? response.invitation : candidate));
        this.invitationEdits[invitation.id] = this.invitationDraft(response.invitation);
        this.closePanelFor({kind: 'invitation', id: invitation.id});
        this.showInvitationResult('Invitation updated', response);
      },
      error: error => this.sheetError.set(`Could not change the invitation: ${this.errorMessage(error)}`),
    });
  }

  requestInvitationRevoke(invitation: WorkspaceInvitation): void {
    if (!this.canManageInvitation(invitation) || this.savingInvitationIds()[invitation.id]) {
      return;
    }
    this.revokeTarget.set(invitation);
  }

  confirmInvitationRevoke(): void {
    const current = this.workspaces.current();
    const invitation = this.revokeTarget();
    if (!current || !invitation || !this.canManageInvitation(invitation) || this.revokingInvitation()) {
      return;
    }
    this.revokingInvitation.set(true);
    this.http.revokeWorkspaceInvitation(current.id, invitation.id).pipe(
      finalize(() => this.revokingInvitation.set(false)),
    ).subscribe({
      next: () => {
        this.invitations.update(invitations => invitations.filter(candidate => candidate.id !== invitation.id));
        delete this.invitationEdits[invitation.id];
        this.revokeTarget.set(null);
        this.closePanelFor({kind: 'invitation', id: invitation.id});
        this.notification.showSuccess('Invitation revoked');
      },
      error: error => this.showError('Could not revoke invitation', error),
    });
  }

  notificationLabel(status: WorkspaceInvitation['notification_status']): string {
    switch (status) {
      case 'queued': return 'Email queued';
      case 'failed': return 'Email not sent';
      default: return 'Email not configured';
    }
  }

  /** The draft interval in seconds; 0 means automatic. */
  cadenceDraftSeconds(kind: CadenceKind): number {
    return cadenceSeconds(this.cadenceDrafts[kind]);
  }

  /**
   * Whether to put the saved schedule into words. The editor already shows a fixed interval, and once
   * another mode is chosen the words no longer fit.
   */
  describesSchedule(meter: AllowanceMeter): boolean {
    return !this.workspaces.canOperate() || meter.exhausted || meter.needsInterval
      || (this.savedCadenceSeconds(meter.id) === 0 && this.cadenceDrafts[meter.id].mode === 'automatic');
  }

  /** Whether the workspace has no monthly limit for checks or scrapes. */
  isUnlimited(kind: CadenceKind): boolean {
    const allowances = this.workspaces.current()?.allowances;
    return !!allowances && (kind === 'checks' ? allowances.unlimited_checks : allowances.unlimited_scrapes);
  }

  cadenceError(kind: CadenceKind): string | null {
    const allowances = this.workspaces.current()?.allowances;
    const seconds = this.cadenceDraftSeconds(kind);
    if (!allowances) {
      return null;
    }
    if (this.cadenceDrafts[kind].mode === 'automatic') {
      return this.isUnlimited(kind) ? 'This workspace has no monthly limit, so choose a fixed interval.' : null;
    }
    const minimum = kind === 'checks' ? allowances.minimum_check_interval_seconds : allowances.minimum_scrape_interval_seconds;
    if (seconds <= 0) {
      return 'Enter an interval.';
    }
    if (seconds < minimum) {
      return `The fastest interval this workspace allows is ${formatApproximateDuration(minimum).replace(/^every /, '')}.`;
    }
    if (seconds > 31 * 86400) {
      return 'The interval can be at most 31 days.';
    }
    if (seconds % 60 !== 0) {
      return 'Use whole minutes.';
    }
    return null;
  }

  /**
   * Warns while editing when a fixed interval would use more than the monthly
   * allowance. It is approximate: it uses the current number of active proxies
   * times enabled protocols (or subscribed sources) per cycle.
   */
  cadenceWarning(kind: CadenceKind): string | null {
    const allowances = this.workspaces.current()?.allowances;
    const seconds = this.cadenceDraftSeconds(kind);
    if (!allowances || seconds <= 0 || this.cadenceError(kind) || this.isUnlimited(kind)) {
      return null;
    }
    const perCycle = kind === 'checks' ? allowances.checks_per_cycle : allowances.scrapes_per_cycle;
    const monthly = kind === 'checks' ? allowances.monthly_checks : allowances.monthly_scrapes;
    const used = kind === 'checks' ? allowances.used_checks : allowances.used_scrapes;
    if (perCycle <= 0) {
      return null;
    }
    const start = new Date(allowances.period_start).getTime();
    const end = new Date(allowances.period_end).getTime();
    const projected = Math.ceil(perCycle * ((end - start) / 1000) / seconds);
    if (projected <= monthly) {
      return null;
    }
    const noun = kind === 'checks' ? 'checks' : 'scrapes';
    const cycles = Math.max(0, monthly - used) / perCycle;
    const runOut = Date.now() + cycles * seconds * 1000;
    const when = runOut < end
      ? ` At the current usage it runs out around ${this.formatDate(runOut)}.`
      : '';
    return `This interval needs about ${projected.toLocaleString(this.locale)} ${noun} a month, more than the allowance of ${monthly.toLocaleString(this.locale)}. `
      + `${kind === 'checks' ? 'Checks' : 'Scraping'} stop when the allowance is used up.${when}`;
  }

  cadenceChanged(): boolean {
    return CADENCE_KINDS.some(kind => this.cadenceDraftSeconds(kind) !== this.savedCadenceSeconds(kind));
  }

  saveCadence(): void {
    if (this.savingCadence() || this.cadenceError('checks') || this.cadenceError('scrapes')) {
      return;
    }
    this.sheetError.set('');
    this.savingCadence.set(true);
    this.http.updateWorkspaceCadence({
      check_interval_seconds: this.cadenceDraftSeconds('checks'),
      scrape_interval_seconds: this.cadenceDraftSeconds('scrapes'),
    }).pipe(
      switchMap(response => this.workspaces.refresh().pipe(switchMap(() => [response]))),
      finalize(() => this.savingCadence.set(false)),
    ).subscribe({
      next: response => {
        // The panel stays open while it still holds an unsaved allowance.
        this.scheduleOpen.set(this.allowancesChanged());
        this.notification.showSuccess('Intervals saved. They apply within a minute.');
        for (const warning of response.warnings ?? []) {
          this.notification.showWarn(warning);
        }
      },
      error: error => this.sheetError.set(`Could not save the schedule: ${this.errorMessage(error)}`),
    });
  }

  /** Whether the instance admin changed a workspace allowance from its saved value. */
  allowancesChanged(): boolean {
    const subscription = this.workspaces.current()?.subscription;
    if (!subscription) {
      return false;
    }
    return this.normalizeAllowance(this.allowanceChecks) !== subscription.monthly_checks
      || this.normalizeAllowance(this.allowanceScrapes) !== subscription.monthly_scrapes
      || this.allowanceUnlimitedChecks !== (subscription.unlimited_checks ?? false)
      || this.allowanceUnlimitedScrapes !== (subscription.unlimited_scrapes ?? false);
  }

  saveAllowances(): void {
    const current = this.workspaces.current();
    if (!current || this.savingAllowances() || !this.allowancesChanged()) {
      return;
    }
    const normalize = (value: number | null) => this.normalizeAllowance(value);
    const before = {checks: this.savedCadence('checks'), scrapes: this.savedCadence('scrapes')};
    this.sheetError.set('');
    this.savingAllowances.set(true);
    this.http.updateWorkspaceAllowances(current.id, {
      monthly_checks: normalize(this.allowanceChecks),
      monthly_scrapes: normalize(this.allowanceScrapes),
      unlimited_checks: this.allowanceUnlimitedChecks,
      unlimited_scrapes: this.allowanceUnlimitedScrapes,
    }).pipe(
      switchMap(() => this.workspaces.refresh()),
      finalize(() => this.savingAllowances.set(false)),
    ).subscribe({
      next: () => {
        this.resetAllowanceDrafts();
        // Edited intervals stay. The others follow the allowance, which decides whether automatic is possible.
        for (const kind of CADENCE_KINDS) {
          if (this.cadenceDraftSeconds(kind) === cadenceSeconds(before[kind])) {
            this.cadenceDrafts[kind] = this.savedCadence(kind);
          }
        }
        this.notification.showSuccess('Allowances saved. Cadence updates within a minute.');
      },
      error: error => this.sheetError.set(`Could not save the allowances: ${this.errorMessage(error)}`),
    });
  }

  /** Opens the panel once, and drops ?schedule so a reload or Back does not open it again. */
  private openRequestedSchedule(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {schedule: null},
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (this.canAdjustSchedule()) {
      this.openSchedule();
    }
  }

  private savedCadenceSeconds(kind: CadenceKind): number {
    const allowances = this.workspaces.current()?.allowances;
    return (kind === 'checks' ? allowances?.requested_check_interval_seconds : allowances?.requested_scrape_interval_seconds) ?? 0;
  }

  /** The saved interval as the editor starts with it. */
  private savedCadence(kind: CadenceKind): CadenceDraft {
    const seconds = this.savedCadenceSeconds(kind);
    // Without a monthly limit there is nothing to spread, so the editor starts
    // on the hourly interval the workspace already runs at and offers to save it.
    return !seconds && this.isUnlimited(kind) ? {mode: 'fixed', value: 1, unit: 'hours'} : cadenceDraftFromSeconds(seconds);
  }

  private resetAllowanceDrafts(): void {
    const subscription = this.workspaces.current()?.subscription;
    this.allowanceChecks = subscription?.monthly_checks || null;
    this.allowanceScrapes = subscription?.monthly_scrapes || null;
    this.allowanceUnlimitedChecks = subscription?.unlimited_checks ?? false;
    this.allowanceUnlimitedScrapes = subscription?.unlimited_scrapes ?? false;
  }

  private showSection(section: WorkspaceSection): void {
    this.section.set(section);
    this.memberSearch.set('');
    this.nameDraft = null;
  }

  private formatDate(value: string | number): string {
    return new Date(value).toLocaleDateString(this.locale, {dateStyle: 'medium'});
  }

  private forecastSeries(meter: AllowanceMeter, start: number, end: number, now: number): ForecastSeries {
    const allowances = this.workspaces.current()!.allowances;
    const perCycle = meter.id === 'checks' ? allowances.checks_per_cycle : allowances.scrapes_per_cycle;
    const interval = meter.id === 'checks' ? allowances.check_interval_seconds : allowances.scrape_interval_seconds;
    const runOutIso = meter.id === 'checks' ? allowances.checks_run_out_at : allowances.scrapes_run_out_at;
    const usedPercent = meter.exhausted ? 100 : Math.min(100, (meter.used / meter.monthly) * 100);
    const used = [{time: start, percent: 0}, {time: now, percent: usedPercent}];
    if (meter.exhausted) {
      return {id: meter.id, label: meter.label, color: meter.color, used, projected: [{time: now, percent: 100}, {time: end, percent: 100}], runOutAt: null};
    }
    const parsedRunOut = runOutIso ? Date.parse(runOutIso) : NaN;
    const runOutAt = Number.isFinite(parsedRunOut) && parsedRunOut < end ? Math.max(now, parsedRunOut) : null;
    if (runOutAt !== null) {
      return {
        id: meter.id, label: meter.label, color: meter.color, used, runOutAt,
        projected: [{time: now, percent: usedPercent}, {time: runOutAt, percent: 100}, {time: end, percent: 100}],
      };
    }
    // Cycles still to run this period at the current cadence, in allowance percent.
    const perSecond = perCycle > 0 && interval > 0 ? perCycle / interval : 0;
    const projectedEnd = Math.min(100, usedPercent + ((perSecond * (end - now)) / 1000 / meter.monthly) * 100);
    return {
      id: meter.id, label: meter.label, color: meter.color, used, runOutAt: null,
      projected: [{time: now, percent: usedPercent}, {time: end, percent: projectedEnd}],
    };
  }

  /** Closes the access panel when it still shows the entity that was just saved or removed. */
  private closePanelFor(target: AccessPanel): void {
    const panel = this.accessPanel();
    if (!panel || panel.kind !== target.kind) {
      return;
    }
    if ((panel.kind === 'member' && target.kind === 'member' && panel.userId !== target.userId)
      || (panel.kind === 'invitation' && target.kind === 'invitation' && panel.id !== target.id)) {
      return;
    }
    this.accessPanel.set(null);
  }

  /** Empty, negative or fractional entries are stored as whole numbers; 0 means the instance default. */
  private normalizeAllowance(value: number | null): number {
    return Math.max(0, Math.round(Number(value) || 0));
  }

  private updateMemberDraft(userId: number, update: Partial<WorkspaceMemberWriteRequest>): void {
    const fallback = this.members().find(member => member.user_id === userId);
    if (!fallback) {
      return;
    }
    this.memberEdits[userId] = {
      ...(this.memberEdits[userId] ?? {role: fallback.role, billing_admin: fallback.billing_admin}),
      ...update,
    };
  }

  private resetInvitationEdits(invitations: WorkspaceInvitation[]): void {
    this.invitationEdits = Object.fromEntries(invitations.map(invitation => [invitation.id, this.invitationDraft(invitation)]));
  }

  private invitationDraft(invitation: WorkspaceInvitation): WorkspaceInvitationWriteRequest {
    return {role: invitation.role, billing_admin: invitation.billing_admin};
  }

  private sortInvitations(invitations: WorkspaceInvitation[]): WorkspaceInvitation[] {
    return [...invitations].sort((left, right) => left.invitee_email.localeCompare(right.invitee_email));
  }

  private setBusy(
    target: {update: (updateFn: (value: Record<number, boolean>) => Record<number, boolean>) => void},
    id: number,
    busy: boolean,
  ): void {
    target.update(current => {
      const next = {...current};
      if (busy) {
        next[id] = true;
      } else {
        delete next[id];
      }
      return next;
    });
  }

  private showInvitationResult(successMessage: string, response: WorkspaceInvitationResponse): void {
    if (response.warning) {
      this.notification.showWarn(`${successMessage}. ${response.warning}`);
      return;
    }
    this.notification.showSuccess(successMessage);
  }

  private showError(prefix: string, error: any): void {
    this.notification.showError(`${prefix}: ${this.errorMessage(error)}`);
  }

  private errorMessage(error: any): string {
    return error?.error?.error ?? error?.error?.message ?? error?.message ?? 'Unknown error';
  }
}
