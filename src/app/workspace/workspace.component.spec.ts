import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ApplicationRef, Provider, signal} from '@angular/core';
import {provideRouter, Router} from '@angular/router';
import {RouterTestingHarness} from '@angular/router/testing';
import {of, Subject, throwError} from 'rxjs';
import {workspaceSection} from '../app.routes';
import {
  Workspace,
  WorkspaceInvitation,
  WorkspaceInvitationResponse,
  WorkspaceMember,
  WorkspaceRole,
} from '../models/Workspace';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {UserService} from '../services/authorization/user.service';
import {unsavedChangesGuard} from '../settings/unsaved-changes/unsaved-changes.guard';
import {UnsavedChangesService} from '../settings/unsaved-changes/unsaved-changes.service';
import {WORKSPACE_USAGE_MAX_AGE_MS, WorkspaceComponent, WorkspaceSection} from './workspace.component';

describe('WorkspaceComponent', () => {
  let component: WorkspaceComponent;
  let fixture: ComponentFixture<WorkspaceComponent>;
  let http: jasmine.SpyObj<HttpService>;
  let notification: jasmine.SpyObj<NotificationService>;
  let canAdminister: ReturnType<typeof signal<boolean>>;
  let isOwner: ReturnType<typeof signal<boolean>>;
  let canOperate: ReturnType<typeof signal<boolean>>;
  let current: ReturnType<typeof signal<Workspace | null>>;
  let providers: Provider[];

  const workspace: Workspace = {
    id: 17,
    name: 'Production',
    personal: false,
    role: 'owner',
    billing_admin: true,
    is_default: true,
    capacity: {
      active_routes: 750,
      stored_routes: 900,
      included_routes: 1000,
      additional_routes: 0,
      overage_routes: 0,
      activation_limit: 1000,
      overage_mode: 'disabled',
    },
    subscription: {
      plan_code: 'self-hosted',
      status: 'active',
      included_operators: 3,
      statistics_retention_days: 30,
      minimum_check_interval_seconds: 60,
      monthly_checks: 0,
      monthly_scrapes: 0,
      unlimited_checks: false,
      unlimited_scrapes: false,
      cancel_at_period_end: false,
    },
    allowances: {
      unlimited_checks: false,
      unlimited_scrapes: false,
      needs_check_interval: false,
      needs_scrape_interval: false,
      monthly_checks: 1500000,
      used_checks: 375000,
      checks_per_cycle: 750,
      check_interval_seconds: 5400,
      checks_exhausted: false,
      monthly_scrapes: 3000,
      used_scrapes: 3000,
      scrapes_per_cycle: 4,
      scrape_interval_seconds: 0,
      scrapes_exhausted: true,
      requested_check_interval_seconds: 0,
      requested_scrape_interval_seconds: 0,
      minimum_check_interval_seconds: 60,
      minimum_scrape_interval_seconds: 900,
      projected_monthly_checks: 1500000,
      projected_monthly_scrapes: 0,
      inherits_checks: true,
      inherits_scrapes: true,
      period_start: '2026-11-01T00:00:00Z',
      period_end: '2026-12-01T00:00:00Z',
      computed_at: '2026-11-12T08:00:00Z',
    },
    created_at: '2026-08-01T00:00:00Z',
  };

  const owner: WorkspaceMember = {
    user_id: 1,
    email: 'owner@example.test',
    role: 'owner',
    billing_admin: true,
    joined_at: '2026-08-01T00:00:00Z',
  };

  const operator: WorkspaceMember = {
    user_id: 2,
    email: 'operator@example.test',
    role: 'operator',
    billing_admin: false,
    joined_at: '2026-08-02T00:00:00Z',
  };

  const pending: WorkspaceInvitation = {
    id: 5,
    workspace_id: workspace.id,
    workspace_name: workspace.name,
    invitee_user_id: 9,
    invitee_email: 'pending@example.test',
    inviter_user_id: owner.user_id,
    inviter_email: owner.email,
    role: 'viewer',
    billing_admin: false,
    notification_status: 'failed',
    expires_at: '2026-11-20T00:00:00Z',
    created_at: '2026-11-13T00:00:00Z',
    updated_at: '2026-11-13T00:00:00Z',
  };

  beforeEach(async () => {
    // Render with the console skin that index.html enables, so layout checks see the real styles.
    document.documentElement.setAttribute('data-ui', 'console');
    canAdminister = signal(true);
    isOwner = signal(true);
    canOperate = signal(true);
    current = signal<Workspace | null>(workspace);
    http = jasmine.createSpyObj<HttpService>('HttpService', [
      'getWorkspaceMembers',
      'getWorkspaceInvitations',
      'createWorkspaceInvitation',
      'updateWorkspaceMember',
      'updateWorkspaceInvitation',
      'removeWorkspaceMember',
      'revokeWorkspaceInvitation',
      'renameWorkspace',
      'createWorkspace',
      'updateWorkspaceCadence',
      'updateWorkspaceAllowances',
    ]);
    http.getWorkspaceMembers.and.returnValue(of([owner, operator]));
    http.getWorkspaceInvitations.and.returnValue(of([]));
    http.updateWorkspaceMember.and.returnValue(of(undefined));
    http.removeWorkspaceMember.and.returnValue(of(undefined));
    http.renameWorkspace.and.returnValue(of(undefined));

    notification = jasmine.createSpyObj<NotificationService>('NotificationService', [
      'showError',
      'showSuccess',
      'showWarn',
    ]);

    providers = [
      {
        provide: WorkspaceService,
        useValue: {
          workspaces: signal([workspace]),
          current,
          loading: signal(false),
          canAdminister,
          canOperate,
          isOwner,
          load: () => of([workspace]),
          refresh: () => of([workspace]),
          switchTo: () => of(undefined),
        },
      },
      {provide: HttpService, useValue: http},
      {provide: NotificationService, useValue: notification},
    ];
    await TestBed.configureTestingModule({imports: [WorkspaceComponent], providers}).compileComponents();

    fixture = TestBed.createComponent(WorkspaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-ui');
    // The schedule panel renders in the CDK overlay outside the fixture.
    document.querySelectorAll('.cdk-overlay-container').forEach(container => container.replaceChildren());
  });

  it('edits member access in the side panel and saves it', async () => {
    show('members');
    const row = fixture.nativeElement.querySelector('button[aria-label="Change access for operator@example.test"]') as HTMLButtonElement;
    row.click();
    await settle();
    expect(component.panelMember()).toEqual(operator);
    const viewer = document.querySelector('.workspace-access-sheet input[name="member-role"][value="viewer"]') as HTMLInputElement;
    viewer.click();
    await settle();
    expect(component.isMemberDirty(operator)).toBeTrue();
    (document.querySelector('.workspace-access-sheet .access-save') as HTMLButtonElement).click();
    expect(http.updateWorkspaceMember).toHaveBeenCalledWith(workspace.id, operator.user_id, {
      role: 'viewer',
      billing_admin: false,
    });
    expect(component.accessPanel()).toBeNull();
  });
  it('docks the access panel to the right edge at full height', async () => {
    component.openMemberPanel(operator);
    await settle();
    await new Promise(resolve => setTimeout(resolve, 250));
    const sheet = document.querySelector('.workspace-access-sheet') as HTMLElement;
    const bounds = sheet.getBoundingClientRect();
    expect(bounds.width).toBeLessThan(document.documentElement.clientWidth);
    expect(Math.round(bounds.right)).toBe(document.documentElement.clientWidth);
    expect(Math.round(bounds.top)).toBe(0);
    expect(Math.round(bounds.height)).toBe(window.innerHeight);
    const avatar = sheet.querySelector('.access-head .avatar') as HTMLElement;
    expect(getComputedStyle(avatar).borderRadius).toBe('50%');
    expect(avatar.getBoundingClientRect().width).toBeGreaterThan(30);
  });

  it('drops unsaved access changes when the panel closes', () => {
    show('members');
    component.openMemberPanel(operator);
    component.setMemberRole(operator, 'viewer');
    expect(component.isMemberDirty(operator)).toBeTrue();
    component.closeAccessPanel();
    expect(component.accessPanel()).toBeNull();
    expect(component.memberEdits[operator.user_id].role).toBe('operator');
  });

  it('asks before an ownership change, and returns to the unchanged picker when cancelled', async () => {
    show('members');
    component.openMemberPanel(operator);
    await settle();
    const option = (role: WorkspaceRole) =>
      document.querySelector(`.workspace-access-sheet input[name="member-role"][value="${role}"]`) as HTMLInputElement;
    const ask = async () => {
      option('owner').focus();
      option('owner').click();
      await settle();
      expect(component.ownershipChange()).toEqual({member: operator, role: 'owner'});
      // Confirm and Cancel belong to the last dialog.
      return Array.from(document.querySelectorAll<HTMLButtonElement>('.cdk-overlay-container button'));
    };

    (await ask()).filter(button => button.textContent?.trim() === 'Cancel').at(-1)!.click();
    await settle();
    await waitUntil(() => document.activeElement === option('owner'));
    expect(option('operator').checked).toBeTrue();
    expect(component.isMemberDirty(operator)).toBeFalse();

    (await ask()).find(button => button.textContent?.trim() === 'Make owner')!.click();
    expect(http.updateWorkspaceMember).toHaveBeenCalledOnceWith(workspace.id, operator.user_id, {role: 'owner', billing_admin: true});
  });
  it('does not open the only owner, who has nothing to change', () => {
    show('members');
    const names = () => Array.from(fixture.nativeElement.querySelectorAll('button.people-row strong'), (name: any) => name.textContent.split(' ')[0]);
    expect(names()).not.toContain(owner.email);
    component.members.update(members => members.map(member => ({...member, role: 'owner' as const})));
    fixture.detectChanges();
    expect(names()).toContain(owner.email);
  });
  it('renders members as plain rows for a read-only workspace role', () => {
    show('members');
    isOwner.set(false);
    canAdminister.set(false);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.member-card .people-row--action')).toBeNull();
    expect(fixture.nativeElement.querySelector('.member-card .icon-chevron-right')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Operator');
    component.openMemberPanel(operator);
    expect(component.accessPanel()).toBeNull();
  });
  it('creates a pending invitation and surfaces an unknown-account error inline', async () => {
    show('members');
    const response: WorkspaceInvitationResponse = {
      invitation: {
        id: 8,
        workspace_id: workspace.id,
        workspace_name: workspace.name,
        invitee_user_id: 9,
        invitee_email: 'member@example.test',
        inviter_user_id: owner.user_id,
        inviter_email: owner.email,
        role: 'operator',
        billing_admin: false,
        notification_status: 'not_configured',
        expires_at: '2026-09-02T00:00:00Z',
        created_at: '2026-08-26T00:00:00Z',
        updated_at: '2026-08-26T00:00:00Z',
      },
    };
    http.createWorkspaceInvitation.and.returnValue(of(response));
    component.startInvite();
    component.inviteEmail = 'member@example.test';
    component.sendInvitation();

    expect(http.createWorkspaceInvitation).toHaveBeenCalledWith(workspace.id, {
      email: 'member@example.test',
      role: 'operator',
      billing_admin: false,
    });
    expect(component.invitations()).toEqual([response.invitation]);
    expect(component.accessPanel()).toBeNull();
    expect(component.inviteEmail).toBe('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[aria-label="Change invitation for member@example.test"]')).not.toBeNull();

    http.createWorkspaceInvitation.and.returnValue(throwError(() => ({error: {error: 'No Maglane account exists for that email address'}})));
    component.startInvite();
    component.inviteEmail = 'missing@example.test';
    component.sendInvitation();
    await settle();

    expect(component.inviteError()).toBe('No Maglane account exists for that email address');
    expect(component.accessPanel()).toEqual({kind: 'invite'});
    expect(document.querySelector('.workspace-access-sheet .field-error')?.textContent).toContain('No Maglane account');
    expect(document.activeElement?.id).toBe('workspace-invite-email');
    expect(notification.showError).not.toHaveBeenCalled();
  });

  it('always shows search and filters members and invitations by email', () => {
    show('members');
    expect(fixture.nativeElement.querySelector('.members-actions .search-field input')).not.toBeNull();
    component.memberSearch.set('OPERATOR@');
    expect(component.filteredMembers()).toEqual([operator]);
    expect(component.filteredInvitations()).toEqual([]);
  });

  it('runs member row dividers from card edge to card edge', () => {
    show('members');
    expect(getComputedStyle(fixture.nativeElement.querySelector('.member-card')).paddingLeft).toBe('0px');
    const card = fixture.nativeElement.querySelector('.member-card') as HTMLElement;
    const row = card.querySelector('.people-row') as HTMLElement;
    const cardBounds = card.getBoundingClientRect();
    const rowBounds = row.getBoundingClientRect();
    expect(Math.round(rowBounds.left)).toBe(Math.round(cardBounds.left + 1));
    expect(Math.round(rowBounds.right)).toBe(Math.round(cardBounds.right - 1));
  });

  it('marks the signed-in member as you', () => {
    TestBed.inject(UserService).email.set('owner@example.test');
    expect(component.isCurrentUser(owner)).toBeTrue();
    expect(component.isCurrentUser(operator)).toBeFalse();
  });
  it('starts with capacity and keeps administration in separate sections', () => {
    expect(component.section()).toBe('usage');
    expect(page().querySelector('h1')?.textContent).toBe('Usage');
    expect(page().querySelector('.settings-context p')?.textContent).toContain('Production');
    expect(page().querySelectorAll('.allowance-card .meter').length).toBe(3);
    expect(page().querySelector('.forecast-card app-allowance-forecast-chart')).not.toBeNull();
    expect(page().querySelector('.plan-card')).not.toBeNull();
    expect(page().querySelector('.meter--routes .meter__bar')).not.toBeNull();
    // Interval editing lives in the schedule panel, which has one way in.
    expect(page().querySelector('.schedule-block')).toBeNull();
    expect(buttonLabels()).toEqual(['Adjust schedule']);
    expect(page().querySelector('.people-card')).toBeNull();
    expect(page().querySelector('#workspace-name')).toBeNull();

    show('members');
    expect(page().querySelector('h1')?.textContent).toBe('Members');
    expect(page().querySelector('.settings-context p')?.textContent).toContain('2 members');
    expect(page().querySelector('.member-card')).not.toBeNull();
    expect(page().querySelector('.allowance-card')).toBeNull();
    expect(page().querySelector('#workspace-name')).toBeNull();

    show('general');
    expect(page().querySelector('h1')?.textContent).toBe('General');
    expect(page().querySelector('#workspace-name')).not.toBeNull();
    expect(page().querySelector('.allowance-card')).toBeNull();
    expect(page().querySelector('.people-card')).toBeNull();
  });

  it('describes the plan on Usage, and the workspace type and role on General, without pills', () => {
    const plan = page().querySelector('.plan-card') as HTMLElement;
    expect(plan.querySelector('h2')?.textContent).toBe('Self-hosted plan');
    expect(facts(plan)).toEqual({
      'Status': 'Active',
      'Included proxies': '1,000',
      'Overage policy': 'Disabled',
      'Included operators': '3',
      'Statistics kept for': '30 days',
      'Shortest check interval': '1 minute',
    });

    show('general');
    const summary = page().querySelector('.identity-card .settings-summary')?.textContent;
    expect(summary).toContain('Shared workspace, created Aug 1, 2026');
    expect(summary).toContain('Your role: Owner');
    expect(page().querySelector('[data-slot="badge"], .status-chip')).toBeNull();
  });

  it('names the shortest interval that applies to the workspace, not the one of the plan', () => {
    current.set({...workspace, allowances: {...workspace.allowances, minimum_check_interval_seconds: 600}});
    fixture.detectChanges();
    expect(facts(page().querySelector('.plan-card') as HTMLElement)['Shortest check interval']).toBe('10 minutes');
  });

  it('says what happens at the end of the billing period', () => {
    const subscription = {
      ...workspace.subscription, plan_code: 'team', current_period_start: '2026-11-06T12:00:00Z', current_period_end: '2026-12-05T12:00:00Z',
    };
    expect(component.billingPeriod()).toBeNull();
    current.set({...workspace, subscription: {...subscription, plan_code: 'self-hosted'}});
    expect(component.billingPeriod()).withContext('nothing is billed on a self-hosted instance').toBeNull();
    current.set({...workspace, subscription});
    expect(component.billingPeriod()).toBe('Nov 6, 2026 – Dec 5, 2026, then renews');
    current.set({...workspace, subscription: {...subscription, cancel_at_period_end: true}});
    expect(component.billingPeriod()).toBe('Nov 6, 2026 – Dec 5, 2026, then ends');
    fixture.detectChanges();
    expect(facts(page().querySelector('.plan-card') as HTMLElement)['Billing period']).toContain('then ends');
  });

  it('opens the invitation panel from Members, and from another section without a route', async () => {
    show('members');
    buttonNamed('Invite member').click();
    await settle();
    expect(component.accessPanel()).toEqual({kind: 'invite'});
    expect(document.querySelector('.workspace-access-sheet #workspace-invite-email')).not.toBeNull();
    component.closeAccessPanel();

    show('usage');
    await component.startInvite();
    expect(component.section()).toBe('members');
    expect(component.accessPanel()).toEqual({kind: 'invite'});
  });

  it('asks for an email address instead of sending an empty invitation', async () => {
    show('members');
    await component.startInvite();
    await settle();
    component.inviteEmail = '   ';
    (document.querySelector('#workspace-invite-form') as HTMLFormElement).requestSubmit();
    await settle();
    expect(http.createWorkspaceInvitation).not.toHaveBeenCalled();
    expect(document.querySelector('.workspace-access-sheet .field-error')?.textContent).toContain('Enter an email address.');
    expect(document.querySelector('#workspace-invite-email')?.getAttribute('aria-invalid')).toBe('true');
  });

  it('shows active, available and paused routes against the activation limit', () => {
    expect(component.routeUse()).toEqual({active: 750, limit: 1000, paused: 150, available: 250, percent: 75});
    const routes = page().querySelector('.meter--routes') as HTMLElement;
    expect(routes.textContent).toContain('75%');
    expect(routes.textContent).toContain('250 available');
    expect(routes.textContent).toContain('150 paused or archived, not counted');
    expect(routes.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('75');
    expect(page().querySelector('.card-warning')).toBeNull();
  });

  it('warns close to the route limit and at it, and shows no bar without a limit', () => {
    current.set({...workspace, capacity: {...workspace.capacity, active_routes: 800}});
    fixture.detectChanges();
    expect(page().querySelector('.card-warning')?.textContent).toContain('Close to the limit.');
    current.set({...workspace, capacity: {...workspace.capacity, active_routes: 1000, stored_routes: 1000}});
    fixture.detectChanges();
    expect(page().querySelector('.card-warning')?.textContent).toContain('Limit reached.');
    expect(page().querySelector('.meter--routes')?.textContent).not.toContain('paused');
    current.set({...workspace, capacity: {...workspace.capacity, activation_limit: null}});
    fixture.detectChanges();
    expect(page().querySelector('.card-warning')).toBeNull();
    expect(page().querySelector('.meter--routes')?.textContent).toContain('no limit');
    expect(page().querySelector('.meter--routes [role="progressbar"]')).toBeNull();
  });

  it('treats a limit of zero as reached', () => {
    current.set({...workspace, capacity: {...workspace.capacity, active_routes: 0, activation_limit: 0}});
    fixture.detectChanges();
    expect(page().querySelector('.card-warning')?.textContent).toContain('Limit reached.');
    expect(page().querySelector('.meter--routes [role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100');
  });

  it('projects allowance use from the stored cadence without recomputing it', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date('2026-11-16T00:00:00Z'));
      current.set({...workspace});
      const forecast = component.forecast()!;
      const [checks, scrapes] = forecast.series;
      expect(checks.used[1].percent).toBe(25);
      // 750 checks every 1.5 hours for the remaining 15 days is 180,000 more checks: 12% of 1.5M.
      expect(checks.projected[1].percent).toBeCloseTo(37, 5);
      expect(checks.runOutAt).toBeNull();
      // Used up: the line stays at 100% until the period ends.
      expect(scrapes.projected.every(point => point.percent === 100)).toBeTrue();
      expect(component.periodDaysLeft()).toBe(15);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('shows allowance usage and the derived cadence on Usage', () => {
    const [checks, scrapes] = component.allowanceMeters();
    expect(checks.percent).toBe(25);
    expect(checks.cadence).toBe('Each proxy is checked every 1.5 hours.');
    expect(scrapes.exhausted).toBeTrue();
    expect(scrapes.cadence).toContain('Allowance used. Scrapes resume on');
    expect(checks.schedule).toBe('Automatic · every 1.5 hours');
    expect(checks.outlook).toBe('Lasts the month');
    expect(scrapes.outlook).toContain('Used up · resumes');
    const card = page().querySelector('.allowance-card') as HTMLElement;
    expect(card.querySelectorAll('.meter__bar[role="progressbar"]').length).toBe(3);
    const value = card.querySelector('.meter__value') as HTMLElement;
    expect(value.textContent).toContain('375K');
    expect(value.textContent).toContain('of 1.5M');
    // The short form never hides the exact count.
    expect(value.title).toBe('375,000 of 1,500,000');
    expect(card.querySelector('.meter__bar')?.getAttribute('aria-valuetext')).toBe('375,000 of 1,500,000');
    expect(component.forecast()?.series.length).toBe(2);
  });

  it('shortens large numbers and names intervals in their largest exact unit', () => {
    expect([0, 3000, 99_999, 375_000, 1_820_000, 2_500_000_000].map(value => component.compactNumber(value)))
      .toEqual(['0', '3,000', '99,999', '375K', '1.82M', '2.5B']);
    expect([45, 60, 300, 5400, 7200, 86_400].map(value => component.formatInterval(value)))
      .toEqual(['45 seconds', '1 minute', '5 minutes', '90 minutes', '2 hours', '1 day']);
  });

  it('says that the interval is not known yet before the first calculation', () => {
    current.set({
      ...workspace,
      allowances: {...workspace.allowances, computed_at: undefined, checks_per_cycle: 0, used_checks: 0, used_scrapes: 0, scrapes_exhausted: false, scrapes_per_cycle: 0},
    });
    fixture.detectChanges();
    const [checks] = component.allowanceMeters();
    expect(checks.schedule).toBe('Automatic · interval not calculated yet');
    // Nothing runs yet, so there is nothing to promise or to draw.
    expect(checks.outlook).toBe('');
    expect(page().querySelector('app-allowance-forecast-chart')).toBeNull();
    expect(page().querySelector('.forecast-card')?.textContent).toContain('Appears here once checks or scrapes use the allowance.');
  });

  it('marks the days both allowances run out without overlapping labels', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date('2026-11-16T00:00:00Z'));
      current.set({
        ...workspace,
        allowances: {
          ...workspace.allowances,
          scrapes_exhausted: false,
          used_scrapes: 2500,
          checks_run_out_at: '2026-11-22T12:00:00Z',
          scrapes_run_out_at: '2026-11-21T12:00:00Z',
        },
      });
      fixture.detectChanges();
      const labels = Array.from(page().querySelectorAll<SVGTextElement>('.forecast-run-out-label'));
      expect(labels.map(label => label.textContent)).toEqual(['11/21', '11/22']);
      expect(labels[0].getBoundingClientRect().right).toBeLessThan(labels[1].getBoundingClientRect().left);
      expect(page().querySelector('.allowance-card')?.textContent).toContain('Runs out Nov 22, 2026');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('counts the days to the reset in calendar days', () => {
    jasmine.clock().install();
    try {
      const end = new Date(workspace.allowances.period_end);
      const at = (day: number, hour: number) => new Date(end.getFullYear(), end.getMonth(), end.getDate() + day, hour);
      jasmine.clock().mockDate(at(-1, 0));
      current.set({...workspace});
      expect(component.periodDaysLeft()).toBe(1);
      jasmine.clock().mockDate(at(0, 0));
      current.set({...workspace});
      expect(component.periodDaysLeft()).toBe(0);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('edits intervals in the schedule panel and keeps allowances for instance admins', async () => {
    const sheet = await openSheet();
    expect(sheet.querySelectorAll('.schedule-block').length).toBe(2);
    // Only instance administrators may change a workspace's allowances.
    expect(sheet.querySelector('.allowance-admin')).toBeNull();
    expect(footerButton().textContent?.trim()).toBe('Close');

    component.cadenceDrafts.checks = {mode: 'fixed', value: 10, unit: 'minutes'};
    component.allowanceChecks = 5;
    component.scheduleOpen.set(true);
    fixture.componentRef.changeDetectorRef.markForCheck();
    await settle();
    expect(footerButton().textContent?.trim()).toBe('Cancel');
    footerButton().click();
    await settle();
    expect(document.body.textContent).toContain('Discard your changes?');
    Array.from(document.querySelectorAll<HTMLButtonElement>('.app-dialog-panel button')).find(button => button.textContent!.trim() === 'Discard')!.click();
    expect(component.scheduleOpen()).toBeFalse();

    component.openSchedule();
    expect(component.cadenceChanged()).toBeFalse();
    expect(component.allowancesChanged()).toBeFalse();
  });

  it('describes the automatic schedule only while it applies', async () => {
    const sheet = await openSheet();
    const block = sheet.querySelector('.schedule-block') as HTMLElement;
    expect(block.textContent).toContain('Each proxy is checked every 1.5 hours.');
    modeButton(block, 'Fixed').click();
    await settle();
    expect(block.textContent).not.toContain('Each proxy is checked every 1.5 hours.');
  });

  it('accepts parts of an hour, but only whole minutes', () => {
    component.cadenceDrafts.checks = {mode: 'fixed', value: 1.5, unit: 'hours'};
    expect(component.cadenceDraftSeconds('checks')).toBe(5400);
    expect(component.cadenceError('checks')).toBeNull();
    component.cadenceDrafts.checks = {mode: 'fixed', value: 10.5, unit: 'minutes'};
    expect(component.cadenceError('checks')).not.toBeNull();
    component.saveCadence();
    expect(http.updateWorkspaceCadence).not.toHaveBeenCalled();
  });

  it('only allows saving allowances after they change', () => {
    expect(component.allowancesChanged()).toBeFalse();
    component.allowanceChecks = 2_000_000;
    expect(component.allowancesChanged()).toBeTrue();
    component.allowanceChecks = null;
    expect(component.allowancesChanged()).toBeFalse();
    component.allowanceUnlimitedScrapes = true;
    expect(component.allowancesChanged()).toBeTrue();
  });

  it('warns while editing a fixed interval that needs more than the allowance', async () => {
    expect(component.cadenceDrafts.checks.mode).toBe('automatic');
    expect(component.cadenceWarning('checks')).toBeNull();

    // 750 checks per cycle every 10 minutes is about 3.24M checks a month.
    component.cadenceDrafts.checks = {mode: 'fixed', value: 10, unit: 'minutes'};
    expect(component.cadenceError('checks')).toBeNull();
    expect(component.cadenceWarning('checks')).toContain('more than the allowance of 1,500,000');
    expect(component.cadenceWarning('checks')).toContain('Checks stop when the allowance is used up.');

    // Every 2 hours fits: about 270,000 checks a month.
    component.cadenceDrafts.checks = {mode: 'fixed', value: 2, unit: 'hours'};
    expect(component.cadenceWarning('checks')).toBeNull();

    component.openSchedule();
    fixture.detectChanges();
    await fixture.whenStable();
    // Drive the panel like a user: choose Fixed, then every 5 minutes for scrapes.
    const scrapes = document.querySelectorAll('.workspace-schedule-sheet .schedule-block')[1] as HTMLElement;
    modeButton(scrapes, 'Fixed').click();
    await settle();
    const value = scrapes.querySelector('input[type="number"]') as HTMLInputElement;
    value.value = '5';
    value.dispatchEvent(new Event('input'));
    (scrapes.querySelector('app-select button') as HTMLButtonElement).click();
    await settle();
    Array.from(document.querySelectorAll<HTMLElement>('hlm-select-item')).find(unit => unit.textContent?.trim() === 'minutes')!.click();
    await settle();
    expect(component.cadenceError('scrapes')).toContain('15 minutes');
    expect(scrapes.querySelector('.field-error')?.textContent).toContain('15 minutes');
    expect(document.querySelector('.workspace-schedule-sheet .cadence-save')?.hasAttribute('disabled')).toBeTrue();
  });

  it('saves fixed intervals and surfaces server warnings', () => {
    http.updateWorkspaceCadence.and.returnValue(of({
      check_interval_seconds: 600,
      scrape_interval_seconds: 0,
      warnings: ['This interval needs about 3240000 checks a month'],
    }));
    component.openSchedule();
    component.cadenceDrafts.checks = {mode: 'fixed', value: 10, unit: 'minutes'};
    component.saveCadence();
    expect(http.updateWorkspaceCadence).toHaveBeenCalledWith({check_interval_seconds: 600, scrape_interval_seconds: 0});
    expect(notification.showWarn).toHaveBeenCalledWith('This interval needs about 3240000 checks a month');
    expect(component.scheduleOpen()).toBeFalse();
  });

  it('keeps unsaved allowances when the intervals are saved', () => {
    http.updateWorkspaceCadence.and.callFake(() => {
      current.set({...workspace, allowances: {...workspace.allowances, requested_check_interval_seconds: 7200}});
      return of({check_interval_seconds: 7200, scrape_interval_seconds: 0, warnings: []});
    });
    component.openSchedule();
    component.cadenceDrafts.checks = {mode: 'fixed', value: 2, unit: 'hours'};
    component.allowanceChecks = 2_000_000;
    component.saveCadence();
    expect(component.scheduleOpen()).toBeTrue();
    expect(component.cadenceChanged()).toBeFalse();
    expect(component.allowanceChecks).toBe(2_000_000);
  });

  it('keeps unsaved intervals when the allowances are saved, and adapts the others to the allowance', () => {
    http.updateWorkspaceAllowances.and.callFake((_, request) => {
      current.set({
        ...workspace,
        subscription: {...workspace.subscription, unlimited_scrapes: true},
        allowances: {...workspace.allowances, unlimited_scrapes: true},
      });
      return of({...request, workspace_id: workspace.id});
    });
    component.openSchedule();
    component.cadenceDrafts.checks = {mode: 'fixed', value: 2, unit: 'hours'};
    component.allowanceUnlimitedScrapes = true;
    component.saveAllowances();
    expect(component.allowancesChanged()).toBeFalse();
    expect(component.cadenceDrafts.checks).toEqual({mode: 'fixed', value: 2, unit: 'hours'});
    // Without a limit there is no automatic interval.
    expect(component.cadenceDrafts.scrapes).toEqual({mode: 'fixed', value: 1, unit: 'hours'});
  });

  it('requires a fixed interval for a workspace without a monthly limit', async () => {
    current.set({
      ...workspace,
      subscription: {...workspace.subscription, unlimited_checks: true},
      allowances: {
        ...workspace.allowances,
        unlimited_checks: true,
        needs_check_interval: true,
        inherits_checks: false,
        used_checks: 90_000_000,
        check_interval_seconds: 3600,
      },
    });
    component.openSchedule();
    fixture.detectChanges();

    const [checks] = component.allowanceMeters();
    expect(checks.unlimited).toBeTrue();
    expect(checks.runOutWarning).toBeNull();
    expect(checks.cadence).toBe('No monthly limit. Until you choose an interval, each proxy is checked every hour.');
    // The editor starts on the hourly interval and offers to save it.
    expect(component.cadenceDrafts.checks).toEqual({mode: 'fixed', value: 1, unit: 'hours'});
    expect(component.cadenceChanged()).toBeTrue();
    const meter = page().querySelector('.meter') as HTMLElement;
    expect(meter.textContent).toContain('no limit');
    expect(meter.querySelector('.meter__bar')).toBeNull();
    // Only metrics with a monthly limit are forecast.
    expect(component.forecast()?.series.map(series => series.id)).toEqual(['scrapes']);
    expect(page().querySelector('.allowance-card .card-warning')?.textContent).toContain('Until you choose an interval');
    await fixture.whenStable();
    const block = document.querySelector('.workspace-schedule-sheet .schedule-block') as HTMLElement;
    expect(block.querySelector('.allowance-tag--unlimited')?.textContent).toContain('No limit');
    expect(modeButton(block, 'Automatic').disabled).toBeTrue();
    // No allowance, so no over-allowance warning even at the fastest interval.
    component.cadenceDrafts.checks = {mode: 'fixed', value: 1, unit: 'minutes'};
    expect(component.cadenceWarning('checks')).toBeNull();
    component.cadenceDrafts.checks = {mode: 'automatic', value: 1, unit: 'hours'};
    expect(component.cadenceError('checks')).toContain('choose a fixed interval');
  });

  it('reloads usage in the background without discarding interval drafts', () => {
    jasmine.clock().install();
    try {
      const service = TestBed.inject(WorkspaceService);
      const load = spyOn(service, 'load').and.returnValue(of([workspace]));
      const background = TestBed.createComponent(WorkspaceComponent);
      background.detectChanges();
      background.componentInstance.cadenceDrafts.checks = {mode: 'fixed', value: 10, unit: 'minutes'};
      load.calls.reset();

      jasmine.clock().tick(WORKSPACE_USAGE_MAX_AGE_MS);
      expect(load).toHaveBeenCalledOnceWith(false, WORKSPACE_USAGE_MAX_AGE_MS);
      expect(background.componentInstance.cadenceDrafts.checks).toEqual({mode: 'fixed', value: 10, unit: 'minutes'});

      background.destroy();
      jasmine.clock().tick(WORKSPACE_USAGE_MAX_AGE_MS);
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('lists pending invitations and opens them in the panel', async () => {
    component.invitations.set([pending]);
    component.invitationEdits[pending.id] = {role: 'viewer', billing_admin: false};
    show('members');
    const row = fixture.nativeElement.querySelector('button[aria-label="Change invitation for pending@example.test"]') as HTMLButtonElement;
    expect(row.textContent).toContain('Email not sent');
    row.click();
    await settle();
    expect(component.panelInvitation()).toEqual(pending);
    expect(document.querySelector('.workspace-access-sheet button[aria-label="Revoke invitation for pending@example.test"]')).not.toBeNull();
  });
  it('keeps an invitation draft when the panel is closed and reopened', () => {
    component.startInvite();
    component.inviteEmail = 'draft@example.test';
    component.closeAccessPanel();
    expect(component.accessPanel()).toBeNull();
    component.startInvite();
    expect(http.createWorkspaceInvitation).not.toHaveBeenCalled();
    expect(component.inviteEmail).toBe('draft@example.test');
  });
  it('renames the workspace from the save bar and only offers it after a change', async () => {
    show('general');
    expect(page().querySelector('.save-bar')).toBeNull();
    await type('#workspace-name', '  Staging ');
    expect(component.hasUnsavedChanges()).toBeTrue();
    buttonNamed('Discard').click();
    await settle();
    expect(component.hasUnsavedChanges()).toBeFalse();
    expect((page().querySelector('#workspace-name') as HTMLInputElement).value).toBe('Production');

    await type('#workspace-name', '   ');
    expect(page().querySelector('.save-bar')?.textContent).toContain('Enter a name to save.');
    buttonNamed('Save changes').click();
    expect(http.renameWorkspace).not.toHaveBeenCalled();

    await type('#workspace-name', '  Staging ');
    buttonNamed('Save changes').click();
    await settle();
    expect(http.renameWorkspace).toHaveBeenCalledOnceWith(workspace.id, 'Staging');
    expect(notification.showSuccess).toHaveBeenCalledWith('Workspace renamed');
    expect(page().querySelector('.save-bar')).toBeNull();
  });

  it('creates another workspace from a dialog and switches to it', async () => {
    const service = TestBed.inject(WorkspaceService);
    const switchTo = spyOn(service, 'switchTo').and.returnValue(of(undefined));
    const created = new Subject<Workspace>();
    http.createWorkspace.and.returnValue(created);
    show('general');
    buttonNamed('New workspace').click();
    await settle();
    const form = document.querySelector('#create-workspace-form') as HTMLFormElement;
    form.requestSubmit();
    await settle();
    expect(document.querySelector('#new-workspace-error')?.textContent).toContain('Enter a name.');
    expect(http.createWorkspace).not.toHaveBeenCalled();

    component.newWorkspaceName = ' Research ';
    form.requestSubmit();
    await settle();
    expect(http.createWorkspace).toHaveBeenCalledOnceWith('Research');
    component.closeCreate();
    expect(component.createOpen()).withContext('stays open while creating').toBeTrue();
    created.next({...workspace, id: 18, name: 'Research'});
    created.complete();
    expect(switchTo).toHaveBeenCalledOnceWith(18);
  });

  describe('for each role', () => {
    beforeEach(() => {
      http.getWorkspaceMembers.and.returnValue(of([owner, {...operator, user_id: 3, email: 'admin@example.test', role: 'admin'}, operator]));
      http.getWorkspaceInvitations.and.returnValue(of([pending, {...pending, id: 6, invitee_email: 'billing@example.test', billing_admin: true}]));
      http.getWorkspaceInvitations.calls.reset();
    });

    it('lets a viewer look at every section without offering changes', async () => {
      signInAs('viewer');
      expect(buttonLabels()).toEqual([]);

      show('members');
      expect(rowLabels()).toEqual([]);
      expect(page().querySelectorAll('.member-card .people-row').length).toBe(3);
      expect(buttonLabels()).toEqual([]);
      expect(page().querySelector('.pending-card')).toBeNull();
      expect(http.getWorkspaceInvitations).not.toHaveBeenCalled();
      await component.startInvite();
      expect(component.accessPanel()).toBeNull();

      show('general');
      expect(page().querySelector('#workspace-name')).toBeNull();
      expect(page().querySelector('.identity-card')?.textContent).toContain('Production');
      expect(buttonLabels()).toEqual(['New workspace']);
      component.nameDraft = 'Renamed';
      expect(component.hasUnsavedChanges()).toBeFalse();
      component.renameWorkspace();
      expect(http.renameWorkspace).not.toHaveBeenCalled();
    });

    it('lets an operator change the schedule only', () => {
      signInAs('operator');
      expect(buttonLabels()).toEqual(['Adjust schedule']);
      show('members');
      expect(rowLabels()).toEqual([]);
      expect(page().querySelector('.pending-card')).toBeNull();
      show('general');
      expect(page().querySelector('#workspace-name')).toBeNull();
    });

    it('lets an admin manage operators, viewers and the name, but not billing', async () => {
      signInAs('admin');
      expect(buttonLabels()).toEqual(['Adjust schedule']);

      show('members');
      expect(rowLabels()).toEqual(['Change access for operator@example.test', 'Change invitation for pending@example.test']);
      buttonNamed('Invite member').click();
      await settle();
      expect(rolesOffered()).toEqual(['Operator', 'Viewer']);
      expect(document.querySelector('.workspace-access-sheet hlm-switch')).toBeNull();
      component.closeAccessPanel();

      show('general');
      expect(page().querySelector('#workspace-name')).not.toBeNull();
    });

    it('lets an owner manage everybody and billing access', async () => {
      signInAs('owner');
      expect(buttonLabels()).toEqual(['Adjust schedule']);

      show('members');
      expect(rowLabels()).toEqual([
        'Change access for admin@example.test',
        'Change access for operator@example.test',
        'Change invitation for billing@example.test',
        'Change invitation for pending@example.test',
      ]);
      buttonNamed('Invite member').click();
      await settle();
      expect(rolesOffered()).toEqual(['Admin', 'Operator', 'Viewer']);
      expect(document.querySelector('.workspace-access-sheet hlm-switch')).not.toBeNull();
      component.closeAccessPanel();

      show('general');
      expect(page().querySelector('#workspace-name')).not.toBeNull();
    });
  });

  describe('on its routes', () => {
    let harness: RouterTestingHarness;

    beforeEach(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        providers: [
          ...providers,
          provideRouter([{matcher: workspaceSection, component: WorkspaceComponent, canDeactivate: [unsavedChangesGuard]}]),
        ],
      }).compileComponents();
      http.getWorkspaceMembers.calls.reset();
      harness = await RouterTestingHarness.create();
    });

    it('takes the section from the URL and keeps the loaded workspace between sections', async () => {
      component = await harness.navigateByUrl('/workspace', WorkspaceComponent);
      expect(component.section()).toBe('usage');
      for (const [url, title] of [['/workspace/members', 'Members'], ['/workspace/settings', 'General'], ['/workspace', 'Usage']]) {
        expect(await harness.navigateByUrl(url, WorkspaceComponent)).withContext(url).toBe(component);
        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).withContext(url).toBe(title);
      }
      expect(http.getWorkspaceMembers).toHaveBeenCalledTimes(1);
    });

    it('opens a section directly from its URL', async () => {
      component = await harness.navigateByUrl('/workspace/settings', WorkspaceComponent);
      expect(component.section()).toBe('general');
      expect(harness.routeNativeElement?.querySelector('#workspace-name')).not.toBeNull();
    });

    it('opens the schedule for ?schedule once, and removes it from the URL', async () => {
      const router = TestBed.inject(Router);
      component = await harness.navigateByUrl('/workspace?schedule', WorkspaceComponent);
      await waitUntil(() => router.url === '/workspace');
      expect(component.scheduleOpen()).toBeTrue();

      component.closeSchedule();
      await harness.navigateByUrl('/workspace?schedule', WorkspaceComponent);
      await waitUntil(() => router.url === '/workspace');
      expect(component.scheduleOpen()).withContext('from the page itself').toBeTrue();
    });

    it('waits for the workspace before it opens the schedule for ?schedule', async () => {
      current.set(null);
      component = await harness.navigateByUrl('/workspace?schedule', WorkspaceComponent);
      expect(component.scheduleOpen()).toBeFalse();
      current.set({...workspace, allowances: {...workspace.allowances, requested_check_interval_seconds: 600}});
      TestBed.inject(ApplicationRef).tick();
      expect(component.scheduleOpen()).toBeTrue();
      expect(component.cadenceDrafts.checks).toEqual({mode: 'fixed', value: 10, unit: 'minutes'});
    });

    it('does not open the schedule for a viewer', async () => {
      canOperate.set(false);
      component = await harness.navigateByUrl('/workspace?schedule', WorkspaceComponent);
      await waitUntil(() => TestBed.inject(Router).url === '/workspace');
      expect(component.scheduleOpen()).toBeFalse();
    });

    it('opens the invitation panel after navigating to Members', async () => {
      component = await harness.navigateByUrl('/workspace', WorkspaceComponent);
      await component.startInvite();
      expect(TestBed.inject(Router).url).toBe('/workspace/members');
      expect(component.section()).toBe('members');
      expect(component.accessPanel()).toEqual({kind: 'invite'});
      TestBed.inject(ApplicationRef).tick();
      expect(document.querySelector('.workspace-access-sheet #workspace-invite-email')).not.toBeNull();

      component.memberSearch.set('operator');
      await harness.navigateByUrl('/workspace/settings', WorkspaceComponent);
      expect(component.memberSearch()).toBe('');
    });

    it('asks before a changed name is lost and stays on General when the user keeps it', async () => {
      const unsaved = TestBed.inject(UnsavedChangesService);
      component = await harness.navigateByUrl('/workspace/settings', WorkspaceComponent);
      const loggedIn = UserService.isLoggedIn();
      UserService.setLoggedIn(true);
      try {
        component.nameDraft = 'Staging';
        const kept = component.startInvite();
        await waitUntil(() => unsaved.asking());
        unsaved.resolve(false);
        await kept;
        expect(component.section()).toBe('general');
        expect(component.accessPanel()).toBeNull();
        expect(component.nameDraft).toBe('Staging');

        const discarded = component.startInvite();
        await waitUntil(() => unsaved.asking());
        unsaved.resolve(true);
        await discarded;
        expect(component.section()).toBe('members');
        expect(component.accessPanel()).toEqual({kind: 'invite'});
        expect(component.nameDraft).toBeNull();
      } finally {
        UserService.setLoggedIn(loggedIn);
      }
    });
  });

  /** Runs change detection for the fixture and the overlay views attached to the application. */
  async function settle(): Promise<void> {
    TestBed.inject(ApplicationRef).tick();
    await fixture.whenStable();
  }

  function page(): HTMLElement {
    return fixture.nativeElement;
  }

  function show(section: WorkspaceSection): void {
    component.section.set(section);
    fixture.detectChanges();
  }

  async function openSheet(): Promise<HTMLElement> {
    component.openSchedule();
    fixture.detectChanges();
    await fixture.whenStable();
    return document.querySelector('.workspace-schedule-sheet') as HTMLElement;
  }

  function modeButton(block: HTMLElement, name: 'Automatic' | 'Fixed'): HTMLButtonElement {
    return Array.from(block.querySelectorAll<HTMLButtonElement>('.mode-switch button')).find(button => button.textContent?.trim() === name)!;
  }

  /** The button that closes the schedule panel. */
  function footerButton(): HTMLButtonElement {
    return Array.from(document.querySelectorAll<HTMLButtonElement>('.workspace-schedule-sheet button'))
      .find(button => ['Cancel', 'Close'].includes(button.textContent!.trim()))!;
  }

  /** Renders the page again for a member with this role. */
  function signInAs(role: WorkspaceRole): void {
    isOwner.set(role === 'owner');
    canAdminister.set(role === 'owner' || role === 'admin');
    canOperate.set(role !== 'viewer');
    current.set({...workspace, role});
    fixture = TestBed.createComponent(WorkspaceComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  /** The page's buttons, without the member and invitation rows. */
  function buttonLabels(): string[] {
    return Array.from(page().querySelectorAll('button:not(.people-row)')).map(button => button.textContent!.trim());
  }

  function rowLabels(): string[] {
    return Array.from(page().querySelectorAll('button.people-row')).map(row => row.getAttribute('aria-label')!);
  }

  function rolesOffered(): string[] {
    return Array.from(document.querySelectorAll('.workspace-access-sheet .role-option strong')).map(role => role.textContent!);
  }

  function buttonNamed(name: string): HTMLButtonElement {
    return Array.from(page().querySelectorAll('button')).find(button => button.textContent!.trim() === name)!;
  }

  function facts(card: HTMLElement): Record<string, string> {
    return Object.fromEntries(Array.from(card.querySelectorAll('.plan-facts > div'))
      .map(row => [row.querySelector('dt')!.textContent!.trim(), row.querySelector('dd')!.textContent!.trim()]));
  }

  async function type(selector: string, value: string): Promise<void> {
    // The form registers a new field asynchronously.
    await settle();
    const input = page().querySelector(selector) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  async function waitUntil(condition: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50 && !condition(); attempt++) {
      await new Promise(resolve => setTimeout(resolve));
    }
    expect(condition()).toBeTrue();
  }
});
