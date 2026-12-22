import { ComponentFixture, TestBed } from '@angular/core/testing';

import {buildTopbarBreadcrumbs, TopbarComponent} from './topbar.component';
import {provideRouter, Router} from '@angular/router';
import {computed, signal} from '@angular/core';
import {OverlayContainer} from '@angular/cdk/overlay';
import {of, Subject, throwError} from 'rxjs';
import {WorkspaceService} from '../../services/workspace.service';
import {NotificationService} from '../../services/notification-service.service';
import {WorkspaceInvitationService} from '../../services/workspace-invitation.service';
import {AlertsService} from '../../services/alerts.service';
import {ReleaseFeed, ReleaseNote, UpdateNotificationService} from '../../services/update-notification.service';
import {AlertIncident, AlertsPage} from '../../models/Alert';
import {Workspace, WorkspaceInvitation} from '../../models/Workspace';
import {UnsavedChangesService} from '../../settings/unsaved-changes/unsaved-changes.service';
import {NotificationReadService} from '../../services/notification-read.service';

describe('TopbarComponent', () => {
  let component: TopbarComponent;
  let fixture: ComponentFixture<TopbarComponent>;
  let alerts: jasmine.SpyObj<AlertsService>;
  let updates: jasmine.SpyObj<UpdateNotificationService>;
  let current: ReturnType<typeof signal<Workspace | null>>;
  let workspaceList: ReturnType<typeof signal<Workspace[]>>;
  let switchTo: jasmine.Spy;
  let invitations: ReturnType<typeof signal<WorkspaceInvitation[]>>;
  let overlay: OverlayContainer;
  let unread: ReturnType<typeof signal<Set<string>>>;
  let reads: {loading: ReturnType<typeof signal<boolean>>; error: ReturnType<typeof signal<boolean>>;
    isUnread: (id: string) => boolean; load: jasmine.Spy; markRead: jasmine.Spy};
  const workspace = {id: 7, name: 'Production'} as Workspace;
  const invitation = {id: 1, workspace_name: 'Operations', inviter_email: 'owner@example.test', created_at: '2026-10-17T10:00:00Z'} as WorkspaceInvitation;
  const incident = {id: 2, rule_name: 'Minimum routes', scope_name: 'Production', opened_at: '2026-10-17T09:00:00Z'} as AlertIncident;
  const release = {id: 3, title: 'Faster checks', tagName: 'v2.4.0', publishedAt: '2026-10-17T08:00:00Z'} as ReleaseNote;
  const page: AlertsPage = {rules: [], destinations: [], incidents: [incident], deliveries: [], next_cursor: 0};
  const feed: ReleaseFeed = {releases: [release], latestTag: 'v2.4.0', backendBuild: {buildVersion: 'dev', builtAt: 'unknown'}};

  beforeEach(async () => {
    spyOn(window, 'matchMedia').and.returnValue({matches: true} as MediaQueryList);
    unread = signal(new Set(['invitation-1', 'alert-2', 'release-3']));
    reads = {
      loading: signal(false), error: signal(false),
      isUnread: id => unread().has(id), load: jasmine.createSpy('load'),
      markRead: jasmine.createSpy('markRead').and.callFake((id: string) => unread.update(ids => {
        const remaining = new Set(ids);
        remaining.delete(id);
        return remaining;
      })),
    };
    current = signal<Workspace | null>(workspace);
    workspaceList = signal<Workspace[]>([workspace]);
    switchTo = jasmine.createSpy('switchTo').and.returnValue(of(undefined));
    invitations = signal<WorkspaceInvitation[]>([invitation]);
    alerts = jasmine.createSpyObj<AlertsService>('AlertsService', ['load']);
    alerts.load.and.returnValue(of(page));
    updates = jasmine.createSpyObj<UpdateNotificationService>('UpdateNotificationService', ['fetchReleaseFeed']);
    updates.fetchReleaseFeed.and.returnValue(of(feed));
    await TestBed.configureTestingModule({
      imports: [TopbarComponent],
      providers: [
        provideRouter([
          {path: 'invitations', children: []},
          {path: 'alerts', children: []},
          {path: 'notifications', children: []},
        ]),
        {provide: AlertsService, useValue: alerts},
        {provide: UpdateNotificationService, useValue: updates},
        {
          provide: WorkspaceService,
          useValue: {
            workspaces: workspaceList,
            current,
            loading: signal(false),
            load: () => of([]),
            switchTo,
          },
        },
        {
          provide: WorkspaceInvitationService,
          useValue: {
            invitations,
            pendingCount: computed(() => invitations().length),
            loading: signal(false),
            error: signal(null),
            load: () => of([]),
          },
        },
        {provide: NotificationService, useValue: {showError: jasmine.createSpy('showError')}},
      ]
    })
    .overrideComponent(TopbarComponent, {set: {providers: [{provide: NotificationReadService, useValue: reads}]}})
    .compileComponents();

    fixture = TestBed.createComponent(TopbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    overlay = TestBed.inject(OverlayContainer);
  });

  async function openNotifications(): Promise<HTMLElement> {
    fixture.nativeElement.querySelector('.notifications-toggle').click();
    fixture.detectChanges();
    await fixture.whenStable();
    return overlay.getContainerElement().querySelector<HTMLElement>('.notification-panel')!;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
    expect(alerts.load).toHaveBeenCalledTimes(1);
  });

  describe('workspace switcher', () => {
    const lab = {id: 4, name: 'Personal lab'} as Workspace;
    const qa = {id: 5, name: 'QA team'} as Workspace;

    function switcher(target: ComponentFixture<TopbarComponent> = fixture): HTMLSelectElement {
      return target.nativeElement.querySelector('#workspace-select');
    }

    it('shows the active workspace when it is not the first one', () => {
      workspaceList.set([lab, qa]);
      current.set(qa);
      const reloaded = TestBed.createComponent(TopbarComponent);
      reloaded.detectChanges();

      expect(switcher(reloaded).value).toBe('5');
      expect(switcher(reloaded).selectedOptions[0].textContent?.trim()).toBe('QA team');

      current.set(lab);
      reloaded.detectChanges();
      expect(switcher(reloaded).value).toBe('4');
    });

    async function pick(id: string): Promise<HTMLSelectElement> {
      workspaceList.set([lab, qa]);
      current.set(lab);
      fixture.detectChanges();
      const select = switcher();
      select.value = id;
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      return select;
    }

    it('stays on the active workspace while the user keeps unsaved changes', async () => {
      const confirmLeave = spyOn(TestBed.inject(UnsavedChangesService), 'confirmLeave').and.resolveTo(false);
      const select = await pick('5');

      expect(confirmLeave).toHaveBeenCalledWith({reloads: true});
      expect(switchTo).not.toHaveBeenCalled();
      expect(select.value).toBe('4');
    });

    it('goes back to the active workspace when switching fails', async () => {
      switchTo.and.returnValue(throwError(() => new Error('denied')));
      const select = await pick('5');

      expect(switchTo).toHaveBeenCalledWith(5);
      expect(select.value).toBe('4');
      expect(TestBed.inject(NotificationService).showError).toHaveBeenCalledWith('Could not switch workspace: denied');
    });
  });

  it('opens a mixed feed and refreshes its sources when the bell is opened', async () => {
    const panel = await openNotifications();
    expect(panel).not.toBeNull();
    expect(Array.from(panel.querySelectorAll('.notification-item strong'), item => item.textContent?.trim()))
      .toEqual(['Join Operations', 'Minimum routes', 'Faster checks']);
    expect(updates.fetchReleaseFeed).toHaveBeenCalledTimes(2);
    expect(alerts.load).toHaveBeenCalledTimes(2);
    expect(panel.querySelector('.notification-item--invitation')?.getAttribute('href')).toBe('/invitations?invitation=1');
    expect(panel.querySelector('.notification-item--alert')?.getAttribute('href')).toBe('/alerts?section=history&incident=2');
    expect(panel.querySelector('.notification-item--release')?.getAttribute('href')).toBe('/notifications?release=3');
    expect(fixture.nativeElement.querySelector('.notifications-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('counts only unread events and marks just the clicked notification as read', async () => {
    unread.set(new Set(['invitation-1', 'alert-2', 'release-99']));
    fixture.detectChanges();
    expect(component.unreadCount()).toBe(2);
    const panel = await openNotifications();
    expect(reads.markRead).not.toHaveBeenCalled();
    expect(panel.querySelectorAll('.notification-item--unread').length).toBe(2);
    panel.querySelector<HTMLAnchorElement>('.notification-item--alert')!.click();
    await fixture.whenStable();
    expect(reads.markRead).toHaveBeenCalledOnceWith('alert-2');
    expect(component.unreadCount()).toBe(1);
    expect(component.notificationsState()).toBe('closed');
    expect(TestBed.inject(Router).url).toBe('/alerts?section=history&incident=2');
  });

  it('marks every unread notification as read from the panel header', async () => {
    unread.set(new Set(['invitation-1', 'alert-2']));
    fixture.detectChanges();
    const panel = await openNotifications();
    expect(panel.querySelector('.notification-panel__count')?.textContent?.trim()).toBe('2 new');
    panel.querySelector<HTMLButtonElement>('.notification-panel__mark-read')!.click();
    fixture.detectChanges();
    expect(reads.markRead.calls.allArgs()).toEqual([['invitation-1'], ['alert-2']]);
    expect(panel.querySelector('.notification-panel__mark-read')).toBeNull();
    expect(component.notificationsState()).toBe('open');
  });

  it('hides the badge when all five recent notifications are read and keeps their links', async () => {
    unread.set(new Set());
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.notifications-toggle__count')).toBeNull();
    const panel = await openNotifications();
    expect(panel.querySelectorAll('.notification-item').length).toBe(3);
    expect(panel.querySelector('.notification-item--unread')).toBeNull();
    expect(reads.markRead).not.toHaveBeenCalled();
  });

  it('refreshes read status on browser focus and reports a read-status failure', async () => {
    reads.load.calls.reset();
    window.dispatchEvent(new Event('focus'));
    expect(reads.load).toHaveBeenCalledWith(['invitation-1', 'alert-2', 'release-3']);
    reads.error.set(true);
    const panel = await openNotifications();
    expect(panel.querySelector('.notification-panel__error')?.textContent).toContain('read status');
  });

  it('keeps the invitation inbox reachable when invitations are outside the latest five', async () => {
    const releases = Array.from({length: 6}, (_, index) => ({...release, id: 10 + index, publishedAt: `2026-10-18T0${index}:00:00Z`}));
    updates.fetchReleaseFeed.and.returnValue(of({...feed, releases}));
    const panel = await openNotifications();
    expect(panel.querySelectorAll('.notification-item').length).toBe(5);
    expect(panel.querySelector('.notification-item--invitation')).toBeNull();
    const inbox = panel.querySelector<HTMLAnchorElement>('.notification-panel__invitations')!;
    expect(inbox.textContent).toContain('1 pending');
    inbox.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/invitations');
    expect(component.notificationsState()).toBe('closed');
  });

  it('updates the feed when an invitation leaves the inbox', async () => {
    const panel = await openNotifications();
    invitations.set([]);
    fixture.detectChanges();
    expect(panel.querySelector('.notification-item--invitation')).toBeNull();
    expect(panel.querySelector('.notification-panel__pending')).toBeNull();
  });

  it('keeps working sources visible when alerts fail and allows retry', async () => {
    alerts.load.and.returnValue(throwError(() => new Error('unavailable')));
    const panel = await openNotifications();
    expect(panel.querySelector('.notification-panel__error')?.textContent).toContain('Could not load alerts.');
    expect(panel.querySelector('.notification-item--invitation')).not.toBeNull();
    expect(panel.querySelector('.notification-item--release')).not.toBeNull();
    alerts.load.and.returnValue(of(page));
    panel.querySelector<HTMLButtonElement>('.notification-panel__error button')!.click();
    fixture.detectChanges();
    expect(panel.querySelector('.notification-panel__error')).toBeNull();
  });

  it('discards old workspace requests and clears workspace alerts on reset', () => {
    const oldRequest = new Subject<AlertsPage>();
    alerts.load.and.returnValues(oldRequest, of({...page, incidents: []}));
    component.refreshNotifications();
    current.set({id: 9, name: 'Development'} as Workspace);
    fixture.detectChanges();
    oldRequest.next(page);
    expect(component.alertIncidents()).toEqual([]);
    current.set(null);
    fixture.detectChanges();
    expect(component.alertsLoading()).toBeFalse();
    expect(component.alertIncidents()).toEqual([]);
    expect(component.recentNotifications().map(item => item.kind)).toEqual(['invitation', 'release']);
  });

  it('shows the empty state while preserving the invitation inbox link', async () => {
    invitations.set([]);
    alerts.load.and.returnValue(of({...page, incidents: []}));
    updates.fetchReleaseFeed.and.returnValue(of({...feed, releases: []}));
    const panel = await openNotifications();
    expect(panel.textContent).toContain('No notifications yet');
    expect(panel.querySelector('.notification-panel__invitations')?.getAttribute('href')).toBe('/invitations');
  });

  it('shows loading without starting duplicate release requests', async () => {
    const request = new Subject<ReleaseFeed>();
    updates.fetchReleaseFeed.and.returnValue(request);
    component.refreshNotifications();
    const callCount = updates.fetchReleaseFeed.calls.count();
    await openNotifications();
    expect(component.notificationsLoading()).toBeTrue();
    expect(updates.fetchReleaseFeed).toHaveBeenCalledTimes(callCount);
    fixture.destroy();
    expect(request.observed).toBeFalse();
  });

  it('names detail pages after their parent section until the page supplies a label', () => {
    expect(buildTopbarBreadcrumbs('/proxies/37530?sourceId=2')).toEqual([
      {label: 'Proxies', routerLink: '/proxies'},
      {label: 'Proxy details'},
    ]);
    expect(buildTopbarBreadcrumbs('/proxies/37530', '203.0.113.7:8080')).toEqual([
      {label: 'Proxies', routerLink: '/proxies'},
      {label: '203.0.113.7:8080'},
    ]);
    expect(buildTopbarBreadcrumbs('/scraper/12')).toEqual([
      {label: 'Scrape sources', routerLink: '/scraper'},
      {label: 'Source details'},
    ]);
  });

  it('uses the settings navigation names below a Settings link', () => {
    expect(buildTopbarBreadcrumbs('/plugins/geolite')).toEqual([
      {label: 'Settings', routerLink: '/settings'},
      {label: 'Plugins', routerLink: '/plugins'},
      {label: 'GeoLite'},
    ]);
    expect(buildTopbarBreadcrumbs('/global/blacklist')).toEqual([
      {label: 'Settings', routerLink: '/settings'},
      {label: 'Global blacklist'},
    ]);
    expect(buildTopbarBreadcrumbs('/checker/judges')).toEqual([
      {label: 'Settings', routerLink: '/settings'},
      {label: 'Judges'},
    ]);
    expect(buildTopbarBreadcrumbs('/notifications')).toEqual([{label: 'Releases'}]);
    expect(buildTopbarBreadcrumbs('/scraper')).toEqual([{label: 'Scrape sources'}]);
  });
});
