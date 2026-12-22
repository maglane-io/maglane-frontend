import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {of, Subject, throwError} from 'rxjs';
import {AlertsComponent} from './alerts.component';
import {AlertsService} from '../services/alerts.service';
import {WorkspaceService} from '../services/workspace.service';
import {NotificationService} from '../services/notification-service.service';
import {AlertDelivery, AlertDestination, AlertIncident, AlertRotator, AlertRule, AlertsPage} from '../models/Alert';
import {Workspace} from '../models/Workspace';
import {provideRouter, Router} from '@angular/router';

describe('AlertsComponent', () => {
  let fixture: ComponentFixture<AlertsComponent>;
  let component: AlertsComponent;
  let api: jasmine.SpyObj<AlertsService>;
  let current: ReturnType<typeof signal<Workspace | null>>;
  let canOperate: ReturnType<typeof signal<boolean>>;
  let canAdminister: ReturnType<typeof signal<boolean>>;
  let page: AlertsPage;
  const workspace = {id: 7, name: 'Production'} as Workspace;
  const rule: AlertRule = {id: 1, revision: 1, name: 'Minimum routes', rotator_id: null, metric: 'usable_routes', threshold: 50, enabled: true, destination_ids: [2], status: 'unknown', unknown_reason: 'Waiting for evaluation', last_value: null, sample_count: 0, last_evaluated_at: null, breach_since: null, recovery_since: null, active_incident_id: null};
  const incident = (id: number): AlertIncident => ({id, rule_id: 1, rule_revision: 1, rule_name: `Incident ${id}`, scope_name: 'Production', metric: 'usable_routes', threshold: 50, opening_value: 0, closing_value: null, opened_at: '2026-10-17T09:00:00Z', closed_at: null, close_reason: ''});

  const text = (selector: string, root: ParentNode = fixture.nativeElement) =>
    root.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const show = async (changes: Partial<AlertsPage> = {}) => {
    page = {...page, ...changes}; component.load(); await settle();
  };
  const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };

  beforeEach(async () => {
    current = signal<Workspace | null>(workspace); canOperate = signal(true); canAdminister = signal(true);
    page = {rules: [{...rule}], destinations: [{id: 2, name: 'Ops', kind: 'email', enabled: true, target_configured: true, signing_configured: false, mention_mode: 'none', mention_id: ''}], incidents: [], deliveries: [], next_cursor: 0};
    api = jasmine.createSpyObj<AlertsService>('AlertsService', ['load', 'rotators', 'saveRule', 'deleteRule', 'saveDestination', 'deleteDestination', 'retryDelivery']);
    api.load.and.callFake(() => of(page)); api.rotators.and.returnValue(of([]));
    api.saveRule.and.returnValue(of(rule)); api.deleteRule.and.returnValue(of(undefined));
    api.saveDestination.and.returnValue(of(page.destinations[0])); api.deleteDestination.and.returnValue(of(undefined)); api.retryDelivery.and.returnValue(of(undefined));
    await TestBed.configureTestingModule({animationsEnabled: true, imports: [AlertsComponent], providers: [
      provideRouter([]),
      {provide: AlertsService, useValue: api},
      {provide: WorkspaceService, useValue: {current, canOperate, canAdminister}},
      {provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showSuccess'])},
    ]}).compileComponents();
    fixture = TestBed.createComponent(AlertsComponent); component = fixture.componentInstance; fixture.detectChanges();
  });

  it('opens incident history from a notification link and keeps tab changes in the URL', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?section=history');
    fixture.detectChanges();
    expect(component.activeSection()).toBe('history');
    current.set({id: 9, name: 'Development'} as Workspace);
    fixture.detectChanges();
    expect(component.activeSection()).toBe('history');
    component.selectSection('alerts-rules');
    await fixture.whenStable();
    expect(router.url).toBe('/');
    expect(component.activeSection()).toBe('rules');
    for (const [url, section] of [['/?section=destinations', 'destinations'], ['/?section=unknown', 'rules'], ['/?section=history&other=1', 'history']]) {
      await router.navigateByUrl(url); fixture.detectChanges();
      expect(component.activeSection()).toBe(section);
      expect(fixture.nativeElement.querySelector(`[hlmTabsContent="alerts-${section}"]`).hidden).toBeFalse();
    }
  });

  it('waits for history data before scrolling to, focusing, and highlighting the exact incident', async () => {
    spyOn(window, 'matchMedia').and.returnValue({matches: true} as MediaQueryList);
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    const request = new Subject<AlertsPage>();
    api.load.and.returnValue(request);
    component.load();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?incident=9');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(scroll).not.toHaveBeenCalled();

    request.next({...page, incidents: [incident(10), incident(9)]});
    request.complete();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const target = fixture.nativeElement.querySelector('#alert-incident-9') as HTMLElement;
    expect(scroll).toHaveBeenCalledOnceWith({behavior: 'auto', block: 'center', inline: 'nearest'});
    expect(scroll.calls.mostRecent().object).toBe(target);
    expect(document.activeElement).toBe(target);
    expect(target.classList).toContain('incident--highlighted');
    expect(fixture.nativeElement.querySelector('#alert-incident-10').classList).not.toContain('incident--highlighted');
    expect(router.url).toBe('/?section=history');
  });

  it('replays the highlight for another click and does not replay it on background refresh', async () => {
    spyOn(window, 'matchMedia').and.returnValue({matches: false} as MediaQueryList);
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    page = {...page, incidents: [incident(9)]};
    component.load();
    const router = TestBed.inject(Router);
    for (let click = 0; click < 2; click++) {
      await router.navigateByUrl('/?section=history&incident=9');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.highlightedIncidentId()).toBe(9);
      expect(scroll.calls.count()).toBe(click + 1);
    }
    expect(scroll).toHaveBeenCalledWith(jasmine.objectContaining({behavior: 'smooth'}));
    component.load(0, true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(scroll.calls.count()).toBe(2);
    component.selectSection('alerts-rules');
    await fixture.whenStable();
    expect(component.highlightedIncidentId()).toBeNull();
  });

  it('returns from an older history page to find the notification incident', async () => {
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    api.load.and.returnValue(of({...page, incidents: [incident(8)]}));
    component.load(50);
    api.load.and.returnValue(of({...page, incidents: [incident(101)]}));
    await TestBed.inject(Router).navigateByUrl('/?section=history&incident=101');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.load).toHaveBeenCalledWith(0);
    expect(component.cursor).toBe(0);
    expect(scroll.calls.mostRecent().object).toBe(fixture.nativeElement.querySelector('#alert-incident-101'));
  });

  it('finds an incident that moved to an older page since the notification loaded', async () => {
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    api.load.and.returnValues(
      of({...page, incidents: [incident(100)], next_cursor: 50}),
      of({...page, incidents: [incident(9)]}),
    );
    await TestBed.inject(Router).navigateByUrl('/?section=history&incident=9');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.load).toHaveBeenCalledWith(10);
    expect(component.cursor).toBe(10);
    expect(scroll.calls.mostRecent().object).toBe(fixture.nativeElement.querySelector('#alert-incident-9'));
  });

  it('does not highlight another incident when a link is invalid or no longer available', async () => {
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    page = {...page, incidents: [incident(10)]};
    component.load();
    const router = TestBed.inject(Router);
    for (const id of ['invalid', '-1', '1.5', '9007199254740992', '9']) {
      await router.navigateByUrl('/?section=history&incident=' + id);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.highlightedIncidentId()).toBeNull();
    }
    expect(scroll).not.toHaveBeenCalled();
  });

  it('cancels a pending incident highlight when the workspace changes', async () => {
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView');
    const oldRequest = new Subject<AlertsPage>();
    api.load.and.returnValue(oldRequest);
    component.load();
    await TestBed.inject(Router).navigateByUrl('/?section=history&incident=9');
    api.load.and.returnValue(of({...page, incidents: [incident(9)]}));
    current.set({id: 8, name: 'Development'} as Workspace);
    fixture.detectChanges();
    await fixture.whenStable();
    oldRequest.next({...page, incidents: [incident(9)]});
    oldRequest.complete();
    expect(component.highlightedIncidentId()).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('swaps the skeleton for content when alert data arrives', async () => {
    fixture.destroy();
    const request = new Subject<AlertsPage>();
    api.load.and.returnValue(request);
    fixture = TestBed.createComponent(AlertsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();

    const stage: HTMLElement = fixture.nativeElement.querySelector('.loading-stage');
    const skeleton: HTMLElement = fixture.nativeElement.querySelector('.alerts-skeleton');
    expect(skeleton).not.toBeNull();

    request.next(page);
    request.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    const content: HTMLElement = fixture.nativeElement.querySelector('.loading-stage__content');
    expect(fixture.nativeElement.querySelector('.loading-stage')).toBe(stage);
    expect(content.querySelector('.alert-panel')).not.toBeNull();
    expect(content.style.transform).toBe('');
    expect(getComputedStyle(skeleton).position).toBe('absolute');
    expect(skeleton.classList).toContain('loading-stage__leave');
    expect(content.classList).toContain('loading-stage__enter');

    await Promise.all([...content.getAnimations(), ...skeleton.getAnimations()].map(animation => animation.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(fixture.nativeElement.querySelector('.alerts-skeleton')).toBeNull();
  });

  it('keeps the settled content visible during an alert refresh', async () => {
    await fixture.whenStable();
    const stage = fixture.nativeElement.querySelector('.loading-stage');
    const content: HTMLElement = fixture.nativeElement.querySelector('.loading-stage__content');
    await Promise.all(content.getAnimations().map(animation => animation.finished));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    const request = new Subject<AlertsPage>();
    api.load.and.returnValue(request);
    component.refresh();
    fixture.detectChanges();
    request.next(page);
    request.complete();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.loading-stage')).toBe(stage);
    expect(fixture.nativeElement.querySelector('.loading-stage__content')).toBe(content);
    expect(content.getAnimations()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.alerts-skeleton')).toBeNull();
  });

  it('gives viewers read-only incident and rule access', () => {
    canOperate.set(false); canAdminister.set(false); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Minimum routes');
    expect(fixture.nativeElement.querySelectorAll('form, [role="switch"], .row-actions, [data-action]').length).toBe(0);
    component.rule = {...rule}; component.saveRule(); component.saveDestination();
    expect(api.saveRule).not.toHaveBeenCalled(); expect(api.saveDestination).not.toHaveBeenCalled();
  });

  it('lets operators edit rules while keeping destinations read-only', () => {
    canAdminister.set(false); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-action="new-rule"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-action="new-destination"]')).toBeNull();
    component.editDestination(page.destinations[0]); expect(component.editingDestinationId).toBeNull();
    expect(component.destinationDialogOpen()).toBeFalse();
    component.newRule(); expect(component.ruleDialogOpen()).toBeTrue();
    component.newDestinationFromRule(); expect(component.destinationDialogOpen()).toBeFalse(); expect(component.ruleDialogOpen()).toBeTrue();
    component.rule = {...rule}; component.saveRule(); expect(api.saveRule).toHaveBeenCalled();
  });

  it('creates and edits rules in a side sheet with the usual values filled in', async () => {
    expect(document.querySelector('form[aria-label="Alert rule"]')).toBeNull();
    (fixture.nativeElement.querySelector('[data-action="new-rule"]') as HTMLButtonElement).click();
    await settle();
    expect(component.ruleDialogOpen()).toBeTrue();
    expect(document.querySelector('.side-sheet form[aria-label="Alert rule"]')).not.toBeNull();
    expect(text('.alert-dialog__title', document)).toBe('New alert');
    expect(component.rule).toEqual(jasmine.objectContaining({metric: 'usable_routes', threshold: 50, rotator_id: null, enabled: true, destination_ids: [2]}));
    expect(text('.condition', document)).toContain('drop below');
    component.changeMetric('latency_ms'); expect(component.rule.threshold).toBe(1500);
    component.changeMetric('success_rate'); expect(component.rule.threshold).toBe(80);
    component.cancelRule();

    component.editRule(rule); await settle();
    expect(text('.alert-dialog__title', document)).toBe('Edit alert');
    component.changeMetric('latency_ms'); component.changeMetric('usable_routes'); expect(component.rule.threshold).toBe(50);
    component.saveRule();
    expect(api.saveRule).toHaveBeenCalledWith(1, jasmine.objectContaining({name: 'Minimum routes'}));
    expect(component.ruleDialogOpen()).toBeFalse(); expect(component.editingRuleId).toBeNull();
  });

  it('asks before a dismissed editor loses input', async () => {
    const press = async (label: string) => {
      Array.from(document.querySelectorAll<HTMLButtonElement>('.app-dialog-panel[data-state="open"] button'))
        .filter(button => button.textContent!.trim() === label).at(-1)!.click();
      await settle();
    };
    const asked = () => document.body.textContent!.includes('Discard your changes?');
    const type = async (selector: string, value: string) => {
      const field = document.querySelector<HTMLInputElement>(selector)!;
      field.value = value; field.dispatchEvent(new Event('input')); await settle();
    };
    component.newRule(); await settle();
    await press('Cancel');
    expect(asked()).toBeFalse(); expect(component.ruleDialogOpen()).toBeFalse();

    component.newRule(); await settle();
    await type('#alert-rule-threshold', '10'); await press('Cancel');
    expect(asked()).toBeTrue(); await press('Keep editing');
    expect(component.ruleDialogOpen()).toBeTrue(); expect(component.rule.threshold).toBe(10);
    await press('Cancel'); await press('Discard');
    expect(component.ruleDialogOpen()).toBeFalse(); expect(component.rule.threshold).toBeNull();

    // A destination that was started from an alert goes back to that alert.
    component.newRule(); await settle(); await type('#alert-rule-threshold', '11');
    component.newDestinationFromRule(); await settle();
    await type('#alert-destination-target', 'ops@example.com');
    await press('Back to alert'); await press('Keep editing');
    expect(component.destination.target).toBe('ops@example.com'); expect(component.destinationDialogOpen()).toBeTrue();
    await press('Back to alert'); await press('Discard');
    expect(component.destination.target).toBe(''); expect(component.ruleDialogOpen()).toBeTrue(); expect(component.rule.threshold).toBe(11);
  });

  it('points at the field that stops a save instead of disabling the button', async () => {
    component.newRule(); component.rule.threshold = null; await settle();
    const form = document.querySelector('form[aria-label="Alert rule"]')!;
    expect(text('#alert-rule-hint', form)).not.toBe('Enter a number.');
    expect((document.querySelector('button[form="alert-rule-form"]') as HTMLButtonElement).disabled).toBeFalse();
    form.dispatchEvent(new Event('submit')); await settle();
    expect(api.saveRule).not.toHaveBeenCalled();
    expect(text('#alert-rule-hint', form)).toBe('Enter a number.');
    expect(document.activeElement?.id).toBe('alert-rule-threshold');
    component.cancelRule();

    component.newDestination(); component.changeChannel('discord'); component.destination.target = 'https://discord.com/api/webhooks/1/x';
    component.destination.mention_mode = 'role'; await settle();
    component.saveDestination(); await settle();
    expect(api.saveDestination).not.toHaveBeenCalled();
    expect(text('#alert-mention-hint', document)).toBe('Enter the numeric role ID.');
    expect(document.activeElement?.id).toBe('alert-mention-id');
    expect(document.querySelector<HTMLDetailsElement>('.more-options')!.open).toBeTrue();
  });

  it('offers to add a destination inside the alert editor when none exists', async () => {
    await show({destinations: [], rules: []});
    expect(text('.empty h2')).toBe('No alerts yet');
    component.newRule(); await settle();
    const form = document.querySelector('form[aria-label="Alert rule"]')!;
    expect(component.rule.destination_ids).toEqual([]);
    expect(form.textContent).toContain('You have no destinations yet.');
    Array.from(form.querySelectorAll('button')).find(button => button.textContent?.includes('Add destination'))!.click();
    expect(component.destinationDialogOpen()).toBeTrue(); expect(component.resumesRule()).toBeTrue();
    component.cancelDestination(); canAdminister.set(false); await settle();
    expect(document.querySelector('form[aria-label="Alert rule"]')!.textContent).toContain('An admin can add one.');
    expect(document.querySelector('form[aria-label="Alert rule"]')!.textContent).not.toContain('Add destination');
  });

  it('describes every condition and measurement in one sentence', () => {
    const conditions = [
      {metric: 'usable_routes' as const, threshold: 1250, sentence: 'Alive proxies below 1,250 for 2 min', past: 35, within: 1250,
        measured: 'Alive proxies at 35, below the limit of 1,250', recovered: 'Alive proxies at 1,250, back within the limit of 1,250'},
      {metric: 'success_rate' as const, threshold: 90, sentence: 'Success rate below 90% for 2 min', past: 76.3, within: 98,
        measured: 'Success rate at 76.3%, below the limit of 90%', recovered: 'Success rate at 98%, back within the limit of 90%'},
      {metric: 'latency_ms' as const, threshold: 1200, sentence: 'Latency above 1,200\u00a0ms for 2 min', past: 1480.5, within: 420,
        measured: 'Latency at 1,480.5\u00a0ms, above the limit of 1,200\u00a0ms', recovered: 'Latency at 420\u00a0ms, back within the limit of 1,200\u00a0ms'},
    ];
    for (const condition of conditions) {
      expect(component.conditionSentence(condition)).toBe(condition.sentence);
      expect(component.measuredSentence(condition, condition.past)).toBe(condition.measured);
      expect(component.measuredSentence(condition, condition.within)).toBe(condition.recovered);
    }
    expect(component.measuredSentence(rule, 35, ' now')).toBe('Alive proxies at 35 now, below the limit of 50');
    expect(component.measuredSentence(rule, null)).toBe('Alive proxies not measured right now, the limit is 50');
  });

  it('shows open incidents first, in red with an icon, the measured value, and the start', async () => {
    await show({
      rules: [
        {...rule, id: 1, name: 'Healthy', status: 'healthy', last_value: 60},
        {...rule, id: 3, name: 'Older incident', status: 'breaching', last_value: 35, active_incident_id: 8},
        {...rule, id: 4, name: 'Newer incident', status: 'healthy', last_value: 70, active_incident_id: 9, recovery_since: '2026-10-17T10:00:00Z'},
      ],
      incidents: [incident(9), incident(8)],
    });
    expect(text('.firing h2')).toBe('2 open incidents');
    const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.firing-row'));
    expect(rows.map(row => text('h3', row))).toEqual(['Newer incident', 'Older incident']);
    expect(rows.map(row => text('.firing-row__since', row).startsWith('Recovering · '))).toEqual([true, false]);
    expect(rows[1].textContent).toContain('Alive proxies at 35 now, below the limit of 50');
    expect(rows[1].querySelector('time')!.getAttribute('datetime')).toBe('2026-10-17T09:00:00Z');
    expect(fixture.nativeElement.querySelector('.quiet-summary')).toBeNull();
    // An older history page does not list the open incident, but its start is still known.
    api.load.and.returnValue(of({...page, incidents: [incident(1)]})); component.load(2); await settle();
    expect(fixture.nativeElement.querySelectorAll('.firing-row time').length).toBe(2);
  });

  it('opens the incident of a firing alert in the history', async () => {
    spyOn(HTMLElement.prototype, 'scrollIntoView');
    await show({rules: [{...rule, status: 'breaching', last_value: 35, active_incident_id: 9}], incidents: [incident(9)]});
    (fixture.nativeElement.querySelector('.firing-row button') as HTMLButtonElement).click();
    await settle();
    expect(component.activeSection()).toBe('history'); expect(component.highlightedIncidentId()).toBe(9);
    expect(TestBed.inject(Router).url).toBe('/?section=history');
  });

  it('describes an open incident with the same state in the list and the history, and tells its values apart', async () => {
    const breaching = {...rule, status: 'breaching', last_value: 35, active_incident_id: 9};
    const open = {...incident(9), opening_value: 20};
    const status = (row: string) => text(`${row} .status`);
    await show({rules: [breaching], incidents: [open]});
    expect([status('.rule-row'), status('.incident')]).toEqual(['Open', 'Open']);
    expect(text('.firing-row p')).toBe('Alive proxies at 35 now, below the limit of 50');
    expect(text('.incident__copy p')).toBe('Alive proxies at 20 when it opened, below the limit of 50, now 35');
    await show({rules: [{...breaching, status: 'healthy', last_value: 60, recovery_since: '2026-10-17T10:00:00Z'}]});
    expect([status('.rule-row'), status('.incident')]).toEqual(['Recovering', 'Recovering']);
    await show({rules: [{...breaching, status: 'unknown', last_value: null}]});
    expect(text('.incident__copy p')).toBe('Alive proxies at 20 when it opened, below the limit of 50');
  });

  it('outlines a linked incident without changing its colour', async () => {
    spyOn(HTMLElement.prototype, 'scrollIntoView');
    // The page's colours come from the global stylesheet, which is not loaded here.
    for (const [token, colour] of [['--ui-text-2', 'rgb(200, 200, 200)'], ['--status-bad-soft', 'rgb(40, 10, 10)']]) fixture.nativeElement.style.setProperty(token, colour);
    await show({incidents: [incident(9), incident(8)]});
    await TestBed.inject(Router).navigateByUrl('/?section=history&incident=9'); await settle();
    const [linked, other] = [9, 8].map(id => getComputedStyle(fixture.nativeElement.querySelector('#alert-incident-' + id)));
    expect(linked.outlineStyle).toBe('solid'); expect(other.outlineStyle).toBe('none');
    expect(linked.backgroundColor).toBe('rgb(40, 10, 10)'); expect(linked.animationName).toBe('none');
  });

  it('says once when no alert can send a message, and why', async () => {
    const [on] = page.destinations, off = {...on, id: 3, name: 'Spare', enabled: false};
    const uses = (...ids: number[]) => ({...rule, destination_ids: ids});
    const note = () => text('.silent-note p');
    for (const [changes, expected] of [
      [{rules: [uses(3), uses()], destinations: [off]}, 'No messages are sent: all destinations are off.'],
      [{rules: [uses()], destinations: []}, 'No messages are sent: there are no destinations.'],
      [{rules: [uses(3), uses(99)], destinations: [on, off]}, 'No messages are sent: no alert uses a destination that is on.'],
      [{rules: [uses(3), uses(2, 3)], destinations: [on, off]}, ''],
      [{rules: [uses()], destinations: [on]}, ''],
      [{rules: [{...uses(3), enabled: false, status: 'disabled'}], destinations: [off]}, ''],
      [{rules: [], destinations: [off]}, ''],
    ] as [Partial<AlertsPage>, string][]) {
      await show(changes);
      expect(note()).toBe(expected);
    }
  });

  it('leads from the note in the incident panel to the destinations', async () => {
    await show({rules: [{...rule, status: 'breaching', last_value: 35, active_incident_id: 9}], destinations: [{...page.destinations[0], enabled: false}], incidents: [incident(9)]});
    expect(fixture.nativeElement.querySelectorAll('.silent-note').length).toBe(1);
    (fixture.nativeElement.querySelector('.firing .silent-note button') as HTMLButtonElement).click(); await settle();
    expect(component.activeSection()).toBe('destinations');
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[role="tab"][aria-selected="true"]'));
  });

  it('says why an alert has no data, and when each value was measured', async () => {
    const reason = 'Fewer than 20 check samples in the last 15 minutes', measured = '2026-10-17T09:00:00Z';
    await show({rules: [{...rule, unknown_reason: reason, last_evaluated_at: measured}]});
    expect(text('.rule-row .status')).toBe('No data'); expect(text('.rule-row .unknown-reason')).toBe(reason);
    expect(fixture.nativeElement.querySelector('.col-now time').getAttribute('datetime')).toBe(measured);
  });

  it('answers a quiet page in one line that names missing data', async () => {
    const healthy = {...rule, status: 'healthy', last_value: 60};
    await show({rules: [healthy]});
    expect(text('.quiet-summary')).toBe('No open incidents.'); expect(fixture.nativeElement.querySelector('.firing')).toBeNull();
    await show({rules: [healthy, {...rule, id: 3}, {...rule, id: 4, status: 'breaching', breach_since: '2026-10-17T09:00:00Z'}]});
    expect(text('.quiet-summary')).toBe('No open incidents. 1 alert is past the limit. 1 alert has no data.');
    await show({rules: [{...rule, enabled: false, status: 'disabled'}]});
    expect(text('.quiet-summary')).toBe('All alerts are switched off.');
  });

  it('lists history open first, then newest first, with a status in words', async () => {
    const closed = (id: number, day: number, changes: Partial<AlertIncident> = {}) => ({
      ...incident(id), opened_at: `2026-10-${day}T09:00:00Z`, closed_at: `2026-10-${day}T10:00:00Z`, close_reason: 'recovered', closing_value: 64, ...changes,
    });
    await show({incidents: [closed(12, 14), closed(11, 16, {close_reason: 'configuration_changed', closing_value: null}), {...incident(10), opened_at: '2026-10-10T09:00:00Z'}, closed(9, 15), incident(8)]});
    const rows: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.incident'));
    expect(rows.map(row => row.id)).toEqual(['alert-incident-8', 'alert-incident-10', 'alert-incident-11', 'alert-incident-9', 'alert-incident-12']);
    expect(rows.map(row => text('.status', row))).toEqual(['Open', 'Open', 'Closed', 'Recovered', 'Recovered']);
    expect(rows.map(row => row.querySelector('.status .icon-triangle-alert') !== null)).toEqual([true, true, false, false, false]);
    expect(rows[2].textContent).toContain('Closed because the alert was changed.');
    expect(rows[3].textContent).toContain('Alive proxies at 0, below the limit of 50, recovered at 64');
  });

  it('sums up message deliveries and opens failures of an open incident', async () => {
    const delivery = (id: number, incidentId: number, changes: Partial<AlertDelivery> = {}): AlertDelivery =>
      ({id, incident_id: incidentId, destination_id: 2, destination_name: 'Ops', kind: 'email', event: 'opened', status: 'sent', attempts: 1, last_error: '', sent_at: null, ...changes});
    expect(component.deliverySummary([delivery(1, 9)])).toEqual({failed: false, text: '1 message sent'});
    expect(component.deliverySummary([delivery(1, 9), delivery(2, 9, {status: 'processing'})]).text).toBe('1 of 2 messages waiting');
    expect(component.deliverySummary([delivery(1, 9, {status: 'canceled'})]).text).toBe('1 message canceled');
    await show({
      incidents: [incident(9), {...incident(8), closed_at: '2026-10-17T10:00:00Z', close_reason: 'recovered'}],
      deliveries: [delivery(1, 9), delivery(2, 9, {status: 'failed', last_error: 'SMTP delivery failed'}), delivery(3, 8, {status: 'failed'})],
    });
    const [open, closed]: HTMLDetailsElement[] = Array.from(fixture.nativeElement.querySelectorAll('.deliveries'));
    expect(text('summary', open)).toBe('1 of 2 messages failed'); expect(open.open).toBeTrue();
    expect(open.textContent).toContain('SMTP delivery failed'); expect(closed.open).toBeFalse();
  });

  it('switches a rule off and on without touching its other settings', async () => {
    await show({rules: [{...rule, destination_ids: [2, 99], active_incident_id: 9}]});
    const pending = new Subject<AlertRule>(); api.saveRule.and.returnValue(pending);
    const toggle = () => fixture.nativeElement.querySelector('.rule-row [role="switch"]') as HTMLButtonElement;
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    toggle().click(); await settle();
    expect(api.saveRule).toHaveBeenCalledOnceWith(1, {name: 'Minimum routes', rotator_id: null, metric: 'usable_routes', threshold: 50, enabled: false, destination_ids: [2]});
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    page = {...page, rules: [{...rule, enabled: false, status: 'disabled'}]};
    pending.next(page.rules[0]); pending.complete(); await settle();
    expect(toggle().getAttribute('aria-checked')).toBe('false'); expect(text('.rule-row .status')).toBe('Off');
    expect(TestBed.inject(NotificationService).showSuccess).toHaveBeenCalledWith('Alert switched off and its open incident closed.');
  });

  it('ignores another click on a switch while it is being saved, and keeps the focus on it', async () => {
    await fixture.whenStable();
    const pending = new Subject<AlertRule>(); api.saveRule.and.returnValue(pending);
    const toggle = fixture.nativeElement.querySelector('.rule-row [role="switch"]') as HTMLButtonElement;
    toggle.focus(); toggle.click(); await settle();
    toggle.click(); await settle();
    expect(toggle.getAttribute('aria-checked')).toBe('false'); expect(document.activeElement).toBe(toggle);
    page = {...page, rules: [{...rule, enabled: false, status: 'disabled'}]};
    pending.next(page.rules[0]); pending.complete(); await settle();
    expect(api.saveRule).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute('aria-checked')).toBe('false'); expect(document.activeElement).toBe(toggle);
  });

  it('switches a destination on and off in its row without sending its saved settings', async () => {
    const pager: AlertDestination = {...page.destinations[0], name: 'Pager', kind: 'discord', enabled: false, mention_mode: 'role', mention_id: '165511591545143296'};
    // The alert has the same ID, but only the destination may move.
    await show({destinations: [pager], rules: [{...rule, id: 2, enabled: false}]});
    const pending = new Subject<AlertDestination>(); api.saveDestination.and.returnValue(pending);
    const toggle = (row = '.destination-row') => fixture.nativeElement.querySelector(row + ' [role="switch"]') as HTMLButtonElement;
    toggle().click(); await settle();
    expect(api.saveDestination).toHaveBeenCalledOnceWith(2, {name: 'Pager', kind: 'discord', enabled: true});
    expect(toggle().getAttribute('aria-checked')).toBe('true'); expect(toggle('.rule-row').getAttribute('aria-checked')).toBe('false');
    page = {...page, destinations: [{...pager, enabled: true}]};
    pending.next(page.destinations[0]); pending.complete(); await settle();
    expect(toggle().getAttribute('aria-checked')).toBe('true'); expect(text('.destination-row .status')).toBe('On');

    const failing = new Subject<AlertDestination>(); api.saveDestination.and.returnValue(failing);
    toggle().click(); await settle();
    failing.error(new HttpErrorResponse({status: 400, error: {error: 'Not allowed.'}})); await settle();
    expect(toggle().getAttribute('aria-checked')).toBe('true'); expect(text('.inline-notice--error')).toContain('Not allowed.');
    canAdminister.set(false); fixture.detectChanges();
    expect(toggle()).toBeNull();
  });

  it('puts a switch back and says why when saving it fails', async () => {
    const pending = new Subject<AlertRule>(); api.saveRule.and.returnValue(pending);
    const toggle = fixture.nativeElement.querySelector('.rule-row [role="switch"]') as HTMLButtonElement;
    toggle.click(); await settle();
    pending.error(new HttpErrorResponse({status: 400, error: {error: 'Rotator is gone.'}})); await settle();
    expect(toggle.getAttribute('aria-checked')).toBe('true'); expect(api.load).toHaveBeenCalledTimes(1);
    expect(text('.inline-notice--error')).toContain('Rotator is gone.');
  });

  it('names the item and the consequence before deleting it', async () => {
    const dialogText = () => Array.from(document.querySelectorAll('.app-dialog-panel')).at(-1)?.textContent?.replace(/\s+/g, ' ') ?? '';
    const confirm = () => Array.from(document.querySelectorAll('.app-dialog-footer button')).at(-1) as HTMLButtonElement;
    await show({rules: [
      {...rule, active_incident_id: 9},
      {...rule, id: 3, name: 'Latency', destination_ids: [2, 4]},
    ], destinations: [...page.destinations, {...page.destinations[0], id: 4, name: 'Spare'}, {...page.destinations[0], id: 5, name: 'Unused'}]});

    component.requestDelete('rule', 1, 'Minimum routes'); await settle();
    expect(dialogText()).toContain('Delete alert “Minimum routes”?');
    expect(dialogText()).toContain('Its open incident closes without a recovery message.');
    expect(confirm().textContent).toContain('Delete alert'); expect(api.deleteRule).not.toHaveBeenCalled();
    confirm().click(); await settle();
    expect(api.deleteRule).toHaveBeenCalledOnceWith(1); expect(component.confirmDelete()).toBeNull();
    expect(component.deleteConsequences({kind: 'rule', id: 3})).toEqual(['Past incidents stay in the history.']);

    component.requestDelete('destination', 2, 'Ops'); await settle();
    expect(dialogText()).toContain('Delete destination “Ops”?');
    expect(dialogText()).toContain('2 alerts send messages here: Minimum routes, Latency.');
    expect(dialogText()).toContain('1 of them has no other destination and will only appear in the history.');
    expect(dialogText()).toContain('Messages still waiting to be sent are canceled.');
    confirm().click(); await settle();
    expect(api.deleteDestination).toHaveBeenCalledOnceWith(2);
    expect(component.deleteConsequences({kind: 'destination', id: 5})).toEqual(['No alert uses it.']);
  });

  it('names a rule after its condition when the name is blank', () => {
    api.rotators.and.returnValue(of([{id: 12, name: 'Production pool', protocol: 'http'}])); component.loadRotators();
    component.newRule();
    expect(component.canSaveRule()).toBeTrue();
    component.rule.threshold = null;
    expect(component.canSaveRule()).toBeFalse();
    component.changeMetric('success_rate'); component.rule.threshold = 120;
    expect(component.thresholdError()).toContain('0 to 100'); expect(component.canSaveRule()).toBeFalse();
    component.rule.threshold = 95; component.rule.rotator_id = 12;
    expect(component.suggestedRuleName()).toBe('Success rate below 95% · Production pool');
    expect(component.canSaveRule()).toBeTrue();
    component.saveRule();
    expect(api.saveRule).toHaveBeenCalledWith(null, jasmine.objectContaining({name: 'Success rate below 95% · Production pool', metric: 'success_rate', threshold: 95, rotator_id: 12}));
    component.newRule(); component.rule.threshold = 5; component.rule.rotator_id = 12;
    component.rotators.set([{id: 12, name: 'é'.repeat(200), protocol: 'http'}]);
    expect(new TextEncoder().encode(component.suggestedRuleName()).length).toBeLessThanOrEqual(120);
  });

  it('keeps an automatic rule name in step with an edited condition, and a chosen name as it is', () => {
    component.editRule({...rule, name: 'Alive proxies below 50 · Whole workspace'});
    expect(component.rule.name).toBe('');
    component.rule.threshold = 80; component.saveRule();
    expect(api.saveRule).toHaveBeenCalledWith(1, jasmine.objectContaining({name: 'Alive proxies below 80 · Whole workspace'}));
    component.editRule(rule); component.rule.threshold = 80; component.saveRule();
    expect(api.saveRule).toHaveBeenCalledWith(1, jasmine.objectContaining({name: 'Minimum routes'}));
  });

  it('numbers automatic destination names that are already used', async () => {
    const webhook = {...page.destinations[0], kind: 'webhook' as const};
    await show({destinations: [{...webhook, id: 2, name: 'Webhook · hooks.test'}, {...webhook, id: 3, name: 'Webhook · hooks.test 2'}]});
    component.newDestination(); component.changeChannel('webhook'); component.destination.target = 'https://hooks.test/a';
    expect(component.suggestedDestinationName()).toBe('Webhook · hooks.test 3');
    component.destination.target = 'https://other.test/a';
    expect(component.suggestedDestinationName()).toBe('Webhook · other.test');
  });

  it('keeps the rule draft while creating a destination and selects the new destination', () => {
    const created = {...page.destinations[0], id: 5, name: 'Pager', kind: 'discord' as const};
    api.saveDestination.and.returnValue(of(created));
    component.newRule(); component.rule.threshold = 20; component.rule.destination_ids = [2];
    component.newDestinationFromRule();
    expect(component.ruleDialogOpen()).toBeFalse(); expect(component.destinationDialogOpen()).toBeTrue(); expect(component.resumesRule()).toBeTrue();
    component.ruleDialogVisibilityChanged(false);
    expect(component.rule.threshold).toBe(20);
    component.changeChannel('discord'); component.destination.target = 'https://discord.com/api/webhooks/1/token';
    component.saveDestination();
    expect(api.saveDestination).toHaveBeenCalledWith(null, jasmine.objectContaining({name: 'Discord channel', kind: 'discord', target: 'https://discord.com/api/webhooks/1/token'}));
    expect(component.destinationDialogOpen()).toBeFalse(); expect(component.ruleDialogOpen()).toBeTrue(); expect(component.resumesRule()).toBeFalse();
    expect(component.rule.threshold).toBe(20); expect(component.rule.destination_ids).toEqual([2, 5]);

    component.newDestinationFromRule(); component.cancelDestination();
    expect(component.ruleDialogOpen()).toBeTrue(); expect(component.rule.destination_ids).toEqual([2, 5]);
  });

  it('checks destination targets before saving', () => {
    component.newDestination();
    expect(component.targetError()).toBe('Required.'); expect(component.canSaveDestination()).toBeFalse();
    component.destination.target = 'ops@'; expect(component.targetError()).toContain('email address');
    component.destination.target = 'ops@example.com'; expect(component.targetError()).toBe('');
    expect(component.suggestedDestinationName()).toBe('ops@example.com');
    component.changeChannel('slack'); component.destination.target = 'https://example.com/services/x';
    expect(component.targetError()).toContain('hooks.slack.com'); component.saveDestination(); expect(api.saveDestination).not.toHaveBeenCalled();
    component.destination.target = 'https://hooks.slack.com/services/T/B/x'; expect(component.targetError()).toBe('');
    component.revealTarget = true; component.changeChannel('email');
    expect(component.destination.target).toBe(''); expect(component.revealTarget).toBeFalse();
    component.changeChannel('discord'); component.destination.target = 'https://discord.com/api/webhooks/1/x#frag';
    expect(component.targetError()).toContain('fragment');
    component.changeChannel('webhook'); component.destination.target = 'https://alerts.example.com/hook';
    expect(component.suggestedDestinationName()).toBe('Webhook · alerts.example.com');
    component.saveDestination();
    expect(api.saveDestination).toHaveBeenCalledWith(null, {name: 'Webhook · alerts.example.com', kind: 'webhook', enabled: true, target: 'https://alerts.example.com/hook'});
  });

  it('confirms deletion in a dialog and keeps it open with the error when deletion fails', () => {
    api.deleteDestination.and.returnValue(throwError(() => new HttpErrorResponse({status: 409, error: {error: 'Destination is busy.'}})));
    component.requestDelete('destination', 2, 'Ops');
    expect(component.ruleNamesUsingDestination(2)).toBe('Minimum routes');
    component.deleteConfirmed();
    expect(component.confirmDelete()).not.toBeNull(); expect(component.formError()).toBe('Destination is busy.'); expect(component.error()).toBe('');
    api.deleteDestination.and.returnValue(of(undefined)); component.deleteConfirmed();
    expect(component.confirmDelete()).toBeNull();
  });

  it('lists the attached destinations, including disabled and missing entries, on a click', async () => {
    canOperate.set(false); canAdminister.set(false);
    await show({rules: [{...rule, destination_ids: [2, 3, 99]}], destinations: [
      ...page.destinations,
      {...page.destinations[0], id: 3, name: 'Maintenance webhook', kind: 'webhook', enabled: false},
      {...page.destinations[0], id: 4, name: 'Unattached destination'},
    ]});
    const trigger = fixture.nativeElement.querySelector('.delivery-count--trigger') as HTMLButtonElement;
    expect(text('.delivery-count--trigger')).toBe('Ops+2');
    trigger.click(); await settle();
    const entries = Array.from(document.querySelectorAll('.destination-popover li')).map(entry => entry.textContent?.replace(/\s+/g, ' ').trim());
    expect(entries).toEqual(['OpsEmail', 'Maintenance webhookWebhookOff', 'Destination #99No longer configured']);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    trigger.click(); await settle();
  });

  it('omits blank destination secrets when editing', () => {
    component.editDestination(page.destinations[0]); component.destination.name = 'Changed'; component.saveDestination();
    expect(api.saveDestination).toHaveBeenCalledWith(2, {name: 'Changed', kind: 'email', enabled: true});
    expect(component.destination.target).toBe('');
  });

  it('clears a deleted editor and removes deleted destinations from the rule draft', () => {
    component.editRule(rule); component.editDestination(page.destinations[0]);
    component.confirmDelete.set({kind: 'destination', id: 2, name: 'Ops'});
    page = {...page, destinations: []}; component.deleteConfirmed();
    expect(component.editingDestinationId).toBeNull(); expect(component.rule.destination_ids).toEqual([]);
    component.confirmDelete.set({kind: 'rule', id: 1, name: rule.name}); page = {...page, rules: []}; component.deleteConfirmed();
    expect(component.editingRuleId).toBeNull(); expect(component.rule.name).toBe('');
  });

  it('loads and saves Discord role mentions without exposing the saved webhook', () => {
    component.editDestination({...page.destinations[0], kind: 'discord', mention_mode: 'role', mention_id: '165511591545143296'});
    expect(component.destination.target).toBe(''); expect(component.destination.mention_id).toBe('165511591545143296');
    component.saveDestination();
    expect(api.saveDestination).toHaveBeenCalledWith(2, {name: 'Ops', kind: 'discord', enabled: true, mention_mode: 'role', mention_id: '165511591545143296'});
  });

  it('clears custom IDs when mentions are turned off and resets mention settings when changing channels', () => {
    component.editDestination({...page.destinations[0], kind: 'discord', mention_mode: 'role', mention_id: '165511591545143296'});
    component.destination.mention_mode = 'none'; component.saveDestination();
    expect(api.saveDestination).toHaveBeenCalledWith(2, jasmine.objectContaining({mention_mode: 'none', mention_id: ''}));
    component.changeChannel('slack'); component.destination.mention_mode = 'user_group'; component.destination.mention_id = 'SAZ94GDB8';
    component.changeChannel('email'); expect(component.destination.mention_mode).toBe('none'); expect(component.destination.mention_id).toBe('');
  });

  it('rejects invalid or overflowing role IDs and supports Slack user groups', () => {
    component.editDestination({...page.destinations[0], kind: 'discord', mention_mode: 'role', mention_id: '165511591545143296'});
    component.destination.mention_id = '18446744073709551616'; expect(component.validMention()).toBeFalse(); component.saveDestination(); expect(api.saveDestination).not.toHaveBeenCalled();
    component.destination.mention_id = '123> @everyone'; expect(component.validMention()).toBeFalse();
    component.newDestination(); component.changeChannel('slack'); component.destination.mention_mode = 'user_group'; component.destination.mention_id = 'SAZ94GDB8'; expect(component.validMention()).toBeTrue();
    component.destination.mention_id = 'missing-prefix'; expect(component.validMention()).toBeFalse();
    expect(component.mentionOptions().map(option => option.value)).toContain('channel');
    expect(component.mentionOptions().map(option => option.value)).not.toContain('role');
  });

  it('rejects stale results after a workspace switch', () => {
    const old = new Subject<AlertsPage>(); api.load.and.returnValue(old); component.load();
    page = {...page, rules: [{...rule, name: 'Second workspace rule'}]}; api.load.and.callFake(() => of(page));
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges();
    old.next({...page, rules: [{...rule, name: 'Old workspace rule'}]}); old.complete(); fixture.detectChanges();
    expect(component.page().rules[0].name).toBe('Second workspace rule');
  });

  it('waits for alert data before claiming rules and history are available', () => {
    const request = new Subject<AlertsPage>();
    api.load.and.returnValue(request);
    api.rotators.and.returnValue(throwError(() => new HttpErrorResponse({status: 0})));
    current.set({...workspace, id: 8});
    fixture.detectChanges();

    expect(component.rotatorsError()).toBeTrue();
    expect(component.loading()).toBeTrue();
    expect(fixture.nativeElement.querySelector('.inline-notice--warning')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('can still be viewed');

    request.next(page);
    request.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.inline-notice--warning')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Minimum routes');
  });

  for (const status of [0, 503]) {
    it(`shows an alert load error and retries both requests after backend failure ${status}`, () => {
      const failure = new HttpErrorResponse({status, error: status === 503 ? {error: 'Service temporarily unavailable.'} : null});
      api.load.and.returnValue(throwError(() => failure));
      api.rotators.and.returnValue(throwError(() => new HttpErrorResponse({status})));
      current.set({...workspace, id: 8});
      fixture.detectChanges();

      expect(component.loaded()).toBeFalse();
      expect(component.loading()).toBeFalse();
      const error = fixture.nativeElement.querySelector('app-page-load-error');
      expect(error).not.toBeNull();
      expect(error?.textContent).toContain('Alert rules and incident history are unavailable');
      if (status === 503) expect(error?.textContent).toContain('Service temporarily unavailable.');
      expect(fixture.nativeElement.querySelector('.inline-notice--warning')).toBeNull();
      expect(fixture.nativeElement.querySelector('form')).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain('No alert rules yet');
      expect(fixture.nativeElement.textContent).not.toContain('can still be viewed');

      api.load.and.returnValue(of({...page, incidents: [incident(9)]}));
      api.rotators.and.returnValue(of([]));
      const pageLoads = api.load.calls.count();
      const metadataLoads = api.rotators.calls.count();
      error?.querySelector('button').click();
      fixture.detectChanges();

      expect(api.load.calls.count()).toBe(pageLoads + 1);
      expect(api.rotators.calls.count()).toBe(metadataLoads + 1);
      expect(component.loaded()).toBeTrue();
      expect(fixture.nativeElement.querySelector('app-page-load-error')).toBeNull();
      expect(fixture.nativeElement.querySelector('.inline-notice--warning')).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('Minimum routes');
      expect(fixture.nativeElement.querySelector('#alert-incident-9')).not.toBeNull();
    });
  }

  it('keeps previously loaded rules and history available when the backend goes offline', () => {
    page = {...page, incidents: [incident(9)]};
    component.load();
    api.load.and.returnValue(throwError(() => new HttpErrorResponse({status: 0})));
    api.rotators.and.returnValue(throwError(() => new HttpErrorResponse({status: 0})));
    component.refresh();
    fixture.detectChanges();

    expect(component.loaded()).toBeTrue();
    expect(component.loading()).toBeFalse();
    expect(fixture.nativeElement.querySelector('.inline-notice--error').textContent).toContain('Showing the last loaded alert rules and incident history');
    expect(fixture.nativeElement.querySelector('.inline-notice--warning')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Minimum routes');
    expect(fixture.nativeElement.querySelector('#alert-incident-9')).not.toBeNull();
  });

  it('shows rules and history while rotator metadata is slow or unavailable', () => {
    const metadata = new Subject<AlertRotator[]>(); api.rotators.and.returnValue(metadata);
    page = {...page, rules: [{...rule, rotator_id: 12}], incidents: [{id: 9, rule_id: 1, rule_revision: 1, rule_name: 'Open incident', scope_name: 'Production pool', metric: 'usable_routes', threshold: 50, opening_value: 0, closing_value: null, opened_at: '2026-10-09T00:00:00Z', closed_at: null, close_reason: ''}]};
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges();
    expect(component.loaded()).toBeTrue(); expect(component.loading()).toBeFalse(); expect(component.rotatorsLoading()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Minimum routes'); expect(fixture.nativeElement.textContent).toContain('Open incident');
    expect(component.scopeName(12)).toBe('Rotator #12');
    metadata.error({status: 500}); fixture.detectChanges();
    expect(component.error()).toBe(''); expect(component.loaded()).toBeTrue(); expect(component.scopeName(12)).toBe('Rotator #12');
    expect(fixture.nativeElement.textContent).toContain('Retry rotator details'); expect(fixture.nativeElement.textContent).toContain('Open incident');
  });

  it('reuses metadata on history pagination, timed refresh, and rule mutations', () => {
    expect(api.rotators).toHaveBeenCalledTimes(1);
    component.load(99); component.load(0, true); component.rule = {...rule}; component.saveRule();
    expect(api.rotators).toHaveBeenCalledTimes(1);
    component.refresh(); expect(api.rotators).toHaveBeenCalledTimes(2);
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges();
    expect(api.rotators).toHaveBeenCalledTimes(3);
  });

  it('retries metadata independently and keeps cached scope names on failure', () => {
    api.rotators.and.returnValue(of([{id: 12, name: 'Production pool', protocol: 'http'}])); component.loadRotators();
    api.rotators.and.returnValue(throwError(() => ({status: 500}))); component.refresh();
    expect(component.scopeName(12)).toBe('Production pool'); expect(component.rotatorsError()).toBeTrue();
    const pageLoads = api.load.calls.count();
    api.rotators.and.returnValue(of([{id: 12, name: 'Renamed pool', protocol: 'https'}])); component.loadRotators();
    expect(api.load.calls.count()).toBe(pageLoads); expect(component.scopeName(12)).toBe('Renamed pool'); expect(component.rotatorsError()).toBeFalse();
    expect(component.scopeName(13)).toBe('Deleted rotator #13');
  });

  it('discards stale metadata after a workspace switch', () => {
    const old = new Subject<AlertRotator[]>(); api.rotators.and.returnValue(old); component.loadRotators();
    api.rotators.and.returnValue(of([{id: 13, name: 'Second pool', protocol: 'https'}]));
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges();
    old.next([{id: 12, name: 'Old pool', protocol: 'http'}]); old.complete();
    expect(component.rotators()).toEqual([{id: 13, name: 'Second pool', protocol: 'https'}]); expect(component.rotatorsLoading()).toBeFalse();
  });

  it('preserves a rule scope in the form when metadata is unavailable', async () => {
    api.rotators.and.returnValue(throwError(() => ({status: 500}))); component.loadRotators();
    component.editRule({...rule, rotator_id: 12}); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    const scope = document.querySelector('app-select[name="scope"] [data-slot="select-trigger"]') as HTMLElement;
    expect(scope.textContent).toContain('Rotator #12'); expect(component.rule.rotator_id).toBe(12);
    component.saveRule(); expect(api.saveRule).toHaveBeenCalledWith(1, jasmine.objectContaining({rotator_id: 12}));
  });

  it('does not clear a new workspace draft when an old mutation finishes', () => {
    const save = new Subject<AlertRule>(); api.saveRule.and.returnValue(save);
    component.rule = {...rule}; component.saveRule();
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges(); component.rule.name = 'New draft';
    save.next(rule); save.complete(); expect(component.rule.name).toBe('New draft'); expect(component.busy()).toBeFalse();
  });

  it('opens the matching editor tab and keeps drafts when switching sections', () => {
    component.rule.name = 'Unsaved rule';
    component.selectSection('alerts-history'); fixture.detectChanges();
    expect(component.activeSection()).toBe('history');
    expect(fixture.nativeElement.querySelector('[hlmTabsContent="alerts-history"]').hidden).toBeFalse();
    expect(fixture.nativeElement.querySelector('[hlmTabsContent="alerts-rules"]').hidden).toBeTrue();
    component.editDestination(page.destinations[0]); fixture.detectChanges();
    expect(component.activeSection()).toBe('destinations');
    expect(component.rule.name).toBe('Unsaved rule');
    component.editRule(rule); fixture.detectChanges();
    expect(component.activeSection()).toBe('rules');
    current.set({id: 8, name: 'Second'} as Workspace); fixture.detectChanges();
    expect(component.activeSection()).toBe('rules'); expect(component.rule.name).toBe('');
  });

  it('derives the open incident count from rules when viewing older history', () => {
    component.page.set({...page, rules: [{...rule, active_incident_id: 9}, {...rule, id: 3, enabled: false, active_incident_id: null}], incidents: []});
    component.cursor = 99; fixture.detectChanges();
    expect(component.openIncidentCount()).toBe(1);
    expect(component.statusTone({...rule, status: 'healthy', active_incident_id: 9})).toBe('danger');
  });

  it('accepts submillisecond latency thresholds and rejects fractional route counts', () => {
    component.rule = {...rule, metric: 'latency_ms', threshold: 0.5}; expect(component.validThreshold()).toBeTrue();
    component.saveRule(); expect(api.saveRule).toHaveBeenCalledWith(null, jasmine.objectContaining({metric: 'latency_ms', threshold: 0.5}));
    component.rule = {...rule, threshold: 0.5}; expect(component.validThreshold()).toBeFalse();
  });

  it('offers retries only for the latest failure with a live destination and unchanged rule', () => {
    const incident = {id: 9, rule_id: 1, rule_revision: 1, rule_name: 'Rule', scope_name: 'Production', metric: 'usable_routes' as const, threshold: 50, opening_value: 0, closing_value: null, opened_at: '2026-10-09T00:00:00Z', closed_at: null, close_reason: ''};
    const opening = {id: 10, incident_id: 9, destination_id: 2, destination_name: 'Ops', kind: 'email' as const, event: 'opened' as const, status: 'failed', attempts: 4, last_error: 'SMTP delivery failed', sent_at: null};
    component.page.set({...page, incidents: [incident], deliveries: [opening]}); expect(component.canRetry(opening, incident)).toBeTrue();
    component.page.set({...page, incidents: [incident], deliveries: [opening, {...opening, id: 11, event: 'recovered', status: 'sent'}]}); expect(component.canRetry(opening, incident)).toBeFalse();
    component.page.set({...page, deliveries: [opening]}); expect(component.canRetry(opening, {...incident, close_reason: 'configuration_changed'})).toBeFalse();
    component.page.set({...page, destinations: [], deliveries: [opening]}); expect(component.canRetry(opening, incident)).toBeFalse();
    component.page.set({...page, rules: [{...rule, revision: 2}], deliveries: [opening]}); expect(component.canRetry(opening, incident)).toBeFalse();
    component.page.set({...page, rules: [], deliveries: [opening]}); expect(component.canRetry(opening, incident)).toBeFalse();
  });
});
