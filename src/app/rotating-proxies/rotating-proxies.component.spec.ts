import {ComponentFixture, TestBed} from '@angular/core/testing';
import {of, Subject, throwError} from 'rxjs';

import {RotatingProxiesComponent} from './rotating-proxies.component';
import {ClipboardService} from '../services/clipboard.service';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatingProxy} from '../models/RotatingProxy';
import {UserSettings} from '../models/UserSettings';

const defaultSettings: UserSettings = {
  http_protocol: true,
  https_protocol: true,
  socks4_protocol: false,
  socks5_protocol: false,
  timeout: 5000,
  retries: 2,
  UseHttpsForSocks: true,
  transport_protocol: 'tcp',
  auto_remove_failing_proxies: false,
  auto_remove_failure_threshold: 3,
  failure_action: 'pause',
  judges: [],
  scraping_sources: [],
};

const availableInstance = {
  id: 'instance-1', name: 'Test instance', region: 'Test',
  port_start: 19000, port_end: 19010, used_ports: 0, free_ports: 11, total_ports: 11,
};

describe('RotatingProxiesComponent', () => {
  let fixture: ComponentFixture<RotatingProxiesComponent> | undefined;
  let component: RotatingProxiesComponent;
  let canOperate: boolean;
  let http: jasmine.SpyObj<HttpService>;
  let clipboard: jasmine.SpyObj<ClipboardService>;

  const page = () => fixture!.nativeElement as HTMLElement;
  const sheet = () => document.querySelector<HTMLElement>('.cdk-overlay-container .app-dialog-panel')!;
  const rows = () => [...page().querySelectorAll<HTMLElement>('tbody tr')];
  const button = (root: HTMLElement, name: string) => [...root.querySelectorAll('button')]
    .find(item => item.getAttribute('aria-label') === name || item.textContent?.trim() === name)!;

  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
  }

  async function click(root: HTMLElement, name: string): Promise<void> {
    const target = button(root, name);
    expect(target).withContext(name).toBeTruthy();
    target.click();
    await settle();
  }

  async function type(id: string, value: string): Promise<void> {
    const input = sheet().querySelector<HTMLInputElement>('#' + id)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  async function menu(rotator: string, item: string): Promise<void> {
    await click(page(), 'More actions for ' + rotator);
    await click(document.querySelector<HTMLElement>('hlm-dropdown-menu')!, item);
  }

  const radios = (name: string) => [...sheet().querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`)];

  /** Sheets follow each other only after the closing animation. */
  async function until(condition: () => unknown): Promise<void> {
    for (let attempt = 0; attempt < 100 && !condition(); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
      await settle();
    }
    expect(condition()).toBeTruthy();
  }

  async function show(rotators: RotatingProxy[] = []): Promise<void> {
    http.getRotatingProxies.and.returnValue(of(rotators));
    fixture?.destroy();
    fixture = TestBed.createComponent(RotatingProxiesComponent);
    component = fixture.componentInstance;
    await settle();
  }

  beforeEach(() => {
    canOperate = true;
    fixture = undefined;
    http = jasmine.createSpyObj<HttpService>('HttpService', [
      'getProxyFilterOptions', 'getRotatingProxies', 'getRotatingProxyInstances', 'getUserSettings',
      'createRotatingProxy', 'replaceRotatorFilters', 'deleteRotatingProxy', 'getNextRotatingProxy',
    ]);
    http.getProxyFilterOptions.and.returnValue(of({
      countries: ['Austria', 'Germany'], types: ['ISP'], anonymityLevels: ['elite'],
      tags: [{id: 42, name: 'Paid', color: '#333333'}],
    }));
    http.getRotatingProxyInstances.and.returnValue(of([availableInstance]));
    http.getUserSettings.and.returnValue(of(defaultSettings));
    http.createRotatingProxy.and.callFake(payload => of({
      ...rotatorFixture(), ...payload, id: 99, alive_proxy_count: 5, listen_port: 19005,
    }));
    http.replaceRotatorFilters.and.returnValue(of(undefined));
    http.deleteRotatingProxy.and.returnValue(of(undefined));
    http.getNextRotatingProxy.and.returnValue(of({proxy_id: 1, ip: '192.0.2.4', port: 8000, has_auth: false, protocol: 'http'}));
    clipboard = jasmine.createSpyObj<ClipboardService>('ClipboardService', ['copyText']);
    clipboard.copyText.and.resolveTo(true);

    TestBed.configureTestingModule({
      imports: [RotatingProxiesComponent],
      providers: [
        {provide: HttpService, useValue: http},
        {provide: ClipboardService, useValue: clipboard},
        {provide: WorkspaceService, useValue: {canOperate: () => canOperate}},
      ],
    });
    const notification = TestBed.inject(NotificationService);
    spyOn(notification, 'showSuccess');
    spyOn(notification, 'showError');
  });

  describe('list', () => {
    it('shows address, alive proxies, filters and last use of every rotating proxy', async () => {
      await show([
        rotatorFixture({
          name: 'Production pool', protocol: 'socks5', alive_proxy_count: 1180, auth_required: true,
          filters: {locations: [{country: 'germany'}]}, uptime_filter_type: 'min', uptime_percentage: 90, reputation_labels: ['good'],
          last_rotation_at: new Date(Date.now() - 5 * 60_000).toISOString(),
        }),
        rotatorFixture({id: 2, name: 'Open pool'}),
      ]);

      const [first, second] = rows();
      for (const text of ['Production pool', 'SOCKS5', '127.0.0.1:19000', 'Germany', 'Uptime ≥ 90%', '+1', '5 min ago']) {
        expect(first.textContent).toContain(text);
      }
      expect(first.querySelector('.limits-cell span')!.getAttribute('title')).toBe('Germany · Uptime ≥ 90% · Good reputation');
      expect(first.querySelector('[aria-label="Login required"]')).not.toBeNull();
      expect(second.querySelector('[aria-label="Login required"]')).toBeNull();
      expect(second.textContent).toContain('All proxies');
      expect(second.textContent).toContain('Never');
    });

    it('names the client side and the proxy side only when they differ, and a client transport that is not TCP', async () => {
      await show([
        rotatorFixture({protocol: 'socks5', listen_protocol: 'socks5'}),
        rotatorFixture({id: 2, protocol: 'socks5', listen_protocol: 'http'}),
        rotatorFixture({id: 3, protocol: 'http', listen_transport_protocol: 'http3'}),
      ]);
      expect(rows().map(row => row.querySelector('.name-cell small')!.textContent))
        .toEqual(['SOCKS5', 'HTTP → SOCKS5', 'HTTP over HTTP/3 → HTTP']);
    });

    it('ignores an older list that arrives after a deletion', async () => {
      const slow = new Subject<RotatingProxy[]>();
      await show([rotatorFixture({name: 'Pool'})]);
      http.getRotatingProxies.and.returnValue(slow);
      component.load();
      http.getRotatingProxies.and.returnValue(of([]));
      await menu('Pool', 'Delete');
      await click(sheet(), 'Delete rotating proxy');
      slow.next([rotatorFixture({name: 'Pool'})]);
      slow.complete();
      await settle();
      expect(page().textContent).toContain('No rotating proxies yet.');
    });

    it('warns in words when no alive proxy can serve one', async () => {
      await show([rotatorFixture({name: 'Empty', alive_proxy_count: 0, filters: {ports: [9]}}), rotatorFixture({id: 2, name: 'Fine'})]);
      expect(rows()[0].querySelector('.no-proxies')!.textContent).toContain('requests fail');
      expect(rows()[1].querySelector('.no-proxies')).toBeNull();

      await click(page(), 'Connect to Empty');
      const warning = sheet().querySelector('.form-alert[role="status"]')!;
      expect(warning.textContent).toContain('No alive proxy matches');
      expect(warning.querySelector('button')!.textContent).toContain('Edit filters');
    });

    it('copies the connection URL with the login and says so', async () => {
      await show([rotatorFixture({name: 'Locked', auth_required: true, auth_username: 'demo', auth_password: 'p@ss'})]);
      await click(page(), 'Copy URL with login of Locked');
      expect(clipboard.copyText).toHaveBeenCalledOnceWith('http://demo:p%40ss@127.0.0.1:19000');
      expect(TestBed.inject(NotificationService).showSuccess)
        .toHaveBeenCalledOnceWith(jasmine.stringContaining('including username and password'));
    });

    it('offers a search only for more than 10 rotating proxies', async () => {
      const pools = Array.from({length: 11}, (_, i) => rotatorFixture({id: i + 1, name: `Pool ${i + 1}`, listen_port: 19000 + i}));
      await show(pools.slice(0, 10));
      expect(page().querySelector('input[type="search"]')).toBeNull();

      http.getRotatingProxies.and.returnValue(of(pools));
      await click(page(), 'Refresh');
      const search = page().querySelector<HTMLInputElement>('input[type="search"]')!;
      search.value = '19010';
      search.dispatchEvent(new Event('input'));
      await settle();
      expect(rows().map(row => row.querySelector('strong')!.textContent)).toEqual(['Pool 11']);

      // A leftover search term must not hide rows once the field is gone.
      http.getRotatingProxies.and.returnValue(of(pools.slice(0, 10)));
      await click(page(), 'Refresh');
      expect(rows().length).toBe(10);
    });

    it('shows one action when empty, and none to viewers', async () => {
      await show();
      expect(page().textContent).toContain('No rotating proxies yet.');
      expect([...page().querySelectorAll('button')].filter(item => item.textContent?.includes('New rotating proxy')).length).toBe(1);

      canOperate = false;
      await show();
      expect(page().textContent).toContain('No rotating proxies yet.');
      expect(button(page(), 'New rotating proxy')).toBeUndefined();
    });

    it('lets viewers connect but not change anything', async () => {
      canOperate = false;
      await show([rotatorFixture({name: 'Pool'})]);
      expect(button(page(), 'New rotating proxy')).toBeUndefined();
      expect(button(page(), 'Connect to Pool')).toBeTruthy();
      await click(page(), 'More actions for Pool');
      expect([...document.querySelectorAll('[role="menuitem"]')].map(item => item.textContent?.trim())).toEqual(['Get next proxy']);
    });

    it('offers a retry when loading fails instead of claiming there are none', async () => {
      http.getUserSettings.and.returnValue(throwError(() => ({status: 503, error: {error: 'starting'}})));
      await show([rotatorFixture({name: 'Pool'})]);
      expect(page().querySelector('app-page-load-error')!.textContent).toContain('starting');
      expect(page().textContent).not.toContain('No rotating proxies yet');

      http.getUserSettings.and.returnValue(of(defaultSettings));
      await click(page(), 'Try again');
      expect(rows().length).toBe(1);
    });

    it('gets the next proxy and names it', async () => {
      await show([rotatorFixture({name: 'Pool'})]);
      await menu('Pool', 'Get next proxy');
      expect(http.getNextRotatingProxy).toHaveBeenCalledOnceWith(1);
      expect(TestBed.inject(NotificationService).showSuccess).toHaveBeenCalledOnceWith('Next proxy of Pool: 192.0.2.4:8000 (HTTP)');
      expect(rows()[0].textContent).toContain('just now');
      await click(page(), 'Connect to Pool');
      expect(sheet().textContent).toContain('192.0.2.4:8000');
    });

    it('deletes only after a confirmation that names the rotating proxy and the consequence', async () => {
      await show([rotatorFixture({name: 'Pool'})]);
      await menu('Pool', 'Delete');
      expect(sheet().textContent).toContain('Delete "Pool"?');
      expect(sheet().textContent).toContain('127.0.0.1:19000');
      expect(sheet().textContent).toContain('stop working immediately');
      expect(http.deleteRotatingProxy).not.toHaveBeenCalled();
      await click(sheet(), 'Cancel');
      expect(http.deleteRotatingProxy).not.toHaveBeenCalled();
      expect(rows().length).toBe(1);
      await until(() => !sheet());

      http.getRotatingProxies.and.returnValue(of([]));
      await menu('Pool', 'Delete');
      await click(sheet(), 'Delete rotating proxy');
      expect(http.deleteRotatingProxy).toHaveBeenCalledOnceWith(1);
      expect(page().textContent).toContain('No rotating proxies yet.');
    });
  });

  describe('create', () => {
    it('needs only a name, then shows how to connect', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', ' Pool ');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith({
        name: 'Pool', instance_id: 'instance-1', protocol: 'http', listen_protocol: 'http',
        listen_transport_protocol: 'tcp', auth_required: false,
        reputation_labels: ['good', 'neutral', 'poor'],
      });
      await until(() => sheet()?.textContent?.includes('Rotating proxy ready'));
      expect(sheet().textContent).toContain('http://127.0.0.1:19005');
      expect(sheet().textContent).toContain('curl --max-time 30 --proxy http://127.0.0.1:19005 https://example.com/');
    });

    it('warns without blocking creation when all Default checker protocols are disabled', async () => {
      http.getUserSettings.and.returnValue(of({...defaultSettings, http_protocol: false, https_protocol: false}));
      await show();
      await click(page(), 'New rotating proxy');
      const warning = sheet().querySelector('.form-alert[role="status"]')!;
      expect(warning.textContent).toContain('You can still create this');
      expect(warning.textContent).toContain('alive proxies exist for its protocol');
      expect([...sheet().querySelectorAll<HTMLInputElement>('input[type="radio"]')].map(radio => radio.disabled)).toEqual(Array(8).fill(false));

      radios('protocol')[3].click();
      await type('rotatorName', 'Ready for later');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        name: 'Ready for later', instance_id: 'instance-1', protocol: 'socks5',
      }));
    });

    it('starts with the first enabled protocol and offers the others too', async () => {
      http.getUserSettings.and.returnValue(of({...defaultSettings, http_protocol: false}));
      await show();
      await click(page(), 'New rotating proxy');
      expect(sheet().querySelector('.form-alert')).toBeNull();
      for (const name of ['protocol', 'listenProtocol']) {
        expect(radios(name).map(radio => radio.closest('label')!.textContent!.trim())).toEqual(['HTTP', 'HTTPS', 'SOCKS4', 'SOCKS5']);
      }
      expect(component.createSheet().draft().form.controls.protocol.value).toBe('https');
    });

    it('asks for the protocol of the clients apart from the one of the proxies', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Pool');
      radios('protocol')[3].click();
      // Nearly every tool speaks HTTP, whatever the proxies speak.
      expect(radios('listenProtocol')[0].checked).toBeTrue();
      radios('listenProtocol')[2].click();
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        protocol: 'socks5', listen_protocol: 'socks4', listen_transport_protocol: 'tcp',
      }));
    });

    it('points out a missing or taken name instead of disabling the button', async () => {
      await show([rotatorFixture({name: 'Pool'})]);
      await click(page(), 'New rotating proxy');
      expect(sheet().querySelector('.field-error')).toBeNull();
      await click(sheet(), 'Create');
      expect(sheet().querySelector('.field-error')!.textContent).toContain('Enter a name');
      expect(document.activeElement?.id).toBe('rotatorName');

      await type('rotatorName', 'Pool');
      expect(sheet().querySelector('.field-error')!.textContent).toContain('already in use');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).not.toHaveBeenCalled();
    });

    it('shows a name conflict from the server at the name field', async () => {
      http.createRotatingProxy.and.returnValue(throwError(() => ({status: 409, error: {error: 'rotating proxy name already exists'}})));
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Pool');
      await click(sheet(), 'Create');
      expect(sheet().querySelector('.field-error')!.textContent).toContain('already in use');
      expect(TestBed.inject(NotificationService).showError).not.toHaveBeenCalled();
    });

    it('says when no instance has a free port, and creates once there is one', async () => {
      // The API leaves out instances without a free port.
      http.getRotatingProxyInstances.and.returnValue(of([]));
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Waiting for a port');
      expect(sheet().querySelector('.form-alert[role="alert"]')!.textContent).toContain('No port is free');
      expect(button(sheet(), 'Create')).toBeUndefined();
      component.createSheet().submit();
      expect(http.createRotatingProxy).not.toHaveBeenCalled();

      http.getRotatingProxyInstances.and.returnValue(of([availableInstance]));
      await click(sheet(), 'Check again');
      expect(sheet().querySelector('.form-alert')).toBeNull();
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith(jasmine.objectContaining({name: 'Waiting for a port', instance_id: 'instance-1'}));
    });

    it('asks for the instance only when there is a choice', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      expect(sheet().querySelector('#rotatorInstance')).toBeNull();

      http.getRotatingProxyInstances.and.returnValue(of([availableInstance, {...availableInstance, id: 'instance-2', name: '2f6bb7e4-4364-5b91-b2e2-de84e78f144b', region: 'Unknown', free_ports: 1}]));
      component.load();
      await settle();
      expect(sheet().querySelector('#rotatorInstance')!.textContent).toContain('Test instance · Test · 11 free ports');
      expect(component.createSheet().instanceChoices()[1].label).toBe('2f6bb7e4 · 1 free port');
    });

    it('names the instance of a duplicate when the one of the original is full', async () => {
      http.getRotatingProxyInstances.and.returnValue(of([{...availableInstance, id: 'instance-2', name: 'Second', region: 'Unknown'}]));
      await show([rotatorFixture({name: 'Pool'})]);
      await menu('Pool', 'Duplicate');
      expect([...sheet().querySelectorAll('.line__value')].at(-1)!.textContent).toBe('TCP · Second');
      component.createSheet().draft().form.patchValue({listenTransportProtocol: 'quic'});
      expect(component.createSheet().connectionSummary()).toBe('QUIC · Second');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith(jasmine.objectContaining({instance_id: 'instance-2'}));
    });

    it('combines country, city, provider, tag, upstream, health, uptime and reputation constraints', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Vienna and Germany');
      const summary = () => sheet().querySelector('.line__value')!.textContent;
      expect(summary()).toBe('All proxies');
      await click(sheet(), 'Add a city or region');
      const {filters, quality} = component.createSheet().draft().form.controls;
      filters.patchValue({
        countries: ['Germany'], areas: [{country: 'Austria', city: 'Vienna'}],
        tagIDs: [42], isps: ' Fiber, Telecom ', types: ['ISP'], auth: 'none',
        anonymity: ['Elite'], ports: '80, 8080', maxResponse: 120, maxAge: 15, minScore: 0,
      });
      quality.patchValue({uptimePercentage: 90});
      sheet().querySelectorAll<HTMLInputElement>('.checks input')[2].click();
      await settle();
      expect(summary()).toContain('Tagged Paid');
      expect(summary()).toContain('Good or Neutral reputation');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
        uptime_filter_type: 'min', uptime_percentage: 90, reputation_labels: ['good', 'neutral'],
        filters: {
          locations: [{country: 'Germany'}, {country: 'Austria', city: 'Vienna'}],
          tag_ids: [42], isps: ['Fiber', 'Telecom'], types: ['ISP'], has_auth: false,
          anonymity_levels: ['Elite'], ports: [80, 8080], max_response_time_ms: 120,
          max_check_age_minutes: 15, min_reputation_score: 0,
        },
      }));
    });

    it('returns to all proxies in one step', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      const {filters, quality} = component.createSheet().draft().form.controls;
      await click(sheet(), 'Add a city or region');
      filters.patchValue({areas: [{country: 'Austria', city: 'Vienna'}], ports: '80'});
      quality.patchValue({uptimePercentage: 90, reputationLabels: ['good']});
      await click(sheet(), 'Clear filters');
      expect(sheet().querySelector('.line__value')!.textContent).toBe('All proxies');
      expect(filters.valid).toBeTrue();
      expect(quality.controls.reputationLabels.value).toEqual(['good', 'neutral', 'poor']);
    });

    it('returns to all proxies from the limits of a duplicate', async () => {
      await show([rotatorFixture({name: 'Pool', uptime_filter_type: 'max', uptime_percentage: 50, reputation_labels: ['poor'], filters: {ports: [80]}})]);
      await menu('Pool', 'Duplicate');
      await click(sheet(), 'Clear filters');
      await click(sheet(), 'Create');
      const payload = http.createRotatingProxy.calls.mostRecent().args[0];
      expect(Object.keys(payload)).not.toContain('filters');
      expect(Object.keys(payload)).not.toContain('uptime_percentage');
      expect(payload.reputation_labels).toEqual(['good', 'neutral', 'poor']);
    });

    it('opens the filter group when a mistake in it blocks creating', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Pool');
      await type('create-ports', '0');
      expect(component.createSheet().limitsOpen()).toBeFalse();
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).not.toHaveBeenCalled();
      expect(sheet().querySelector('details')!.open).toBeTrue();
      expect(document.activeElement?.id).toBe('create-ports');
    });

    it('sends a login only when it is required and can generate the password', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Pool');
      sheet().querySelector<HTMLElement>('[role="switch"]')!.click();
      await settle();
      await type('rotatorUsername', '  ');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).not.toHaveBeenCalled();
      const username = sheet().querySelector('#rotatorUsername')!;
      expect(username.getAttribute('aria-invalid')).toBe('true');
      expect(sheet().querySelector('#' + username.getAttribute('aria-describedby'))!.textContent).toContain('Enter a username');
      await type('rotatorUsername', 'demo');
      expect(username.hasAttribute('aria-invalid')).toBeFalse();
      expect(username.hasAttribute('aria-describedby')).toBeFalse();
      await click(sheet(), 'Generate');
      const password = sheet().querySelector<HTMLInputElement>('#rotatorPassword')!;
      expect(password.type).toBe('text');
      expect(password.value).toMatch(/^[A-Za-z0-9]{24}$/);
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        auth_required: true, auth_username: 'demo', auth_password: password.value,
      }));
    });

    it('keeps typed input when the sheet is closed, until it is started over', async () => {
      await show();
      await click(page(), 'New rotating proxy');
      await type('rotatorName', 'Half done');
      await click(sheet(), 'Cancel');
      await until(() => !sheet());
      await click(page(), 'New rotating proxy');
      expect(sheet().querySelector<HTMLInputElement>('#rotatorName')!.value).toBe('Half done');
      await click(sheet(), 'Start over');
      expect(sheet().querySelector<HTMLInputElement>('#rotatorName')!.value).toBe('');
    });

    it('duplicates a rotating proxy with its login, filters, uptime and reputation', async () => {
      await show([rotatorFixture({
        name: 'Pool', protocol: 'socks5', auth_required: true, auth_username: 'demo', auth_password: 'p@ss',
        filters: {locations: [{country: 'germany'}], tag_ids: [55]}, uptime_filter_type: 'min', uptime_percentage: 90, reputation_labels: ['good'],
      })]);
      await menu('Pool', 'Duplicate');
      expect(sheet().querySelector<HTMLInputElement>('#rotatorName')!.value).toBe('Pool copy');
      expect(sheet().querySelector<HTMLInputElement>('#rotatorPassword')!.value).toBe('p@ss');
      await click(sheet(), 'Create');
      expect(http.createRotatingProxy).toHaveBeenCalledOnceWith({
        name: 'Pool copy', instance_id: 'instance-1', protocol: 'socks5', listen_protocol: 'http',
        listen_transport_protocol: 'tcp', auth_required: true, auth_username: 'demo', auth_password: 'p@ss',
        filters: {locations: [{country: 'Germany'}], tag_ids: [55]}, uptime_filter_type: 'min', uptime_percentage: 90, reputation_labels: ['good'],
      });
    });
  });

  describe('connect', () => {
    const row = (label: string) => [...sheet().querySelectorAll('dl > div')].find(item => item.querySelector('dt')!.textContent === label)?.textContent;

    it('hides the password until asked, and copies the real one', async () => {
      await show([rotatorFixture({name: 'Pool', auth_required: true, auth_username: 'demo', auth_password: 'p@ss'})]);
      await click(page(), 'Connect to Pool');
      expect(sheet().textContent).not.toContain('p%40ss');
      expect(sheet().textContent).not.toContain('p@ss');
      await click(sheet(), 'Copy command');
      expect(clipboard.copyText).toHaveBeenCalledOnceWith('curl --max-time 30 --proxy http://demo:p%40ss@127.0.0.1:19000 https://example.com/');
      await click(sheet(), 'Show password');
      expect(sheet().textContent).toContain('p%40ss');
      expect(sheet().textContent).toContain('p@ss');
    });

    it('says what the proxies behind it are, and which instance runs it when another one is full', async () => {
      http.getRotatingProxyInstances.and.returnValue(of([{...availableInstance, id: 'instance-2'}]));
      await show([rotatorFixture({name: 'Pool', protocol: 'socks5'})]);
      await click(page(), 'Connect to Pool');
      expect(row('Proxies')).toContain('SOCKS5');
      expect(row('Instance')).toContain('Primary · eu-central');
      expect(sheet().textContent).toContain('http://127.0.0.1:19000');
    });

    it('gives SOCKS4 clients the user ID the server expects', async () => {
      await show([rotatorFixture({name: 'Pool', listen_protocol: 'socks4', auth_required: true, auth_username: 'demo', auth_password: 'p@ss'})]);
      await click(page(), 'Connect to Pool');
      expect(sheet().textContent).toContain('socks4://demo%3A••••••••@127.0.0.1:19000');
      expect(row('User ID')).toContain('demo:••••••••');
      expect(row('Password')).toBeUndefined();
      await click(sheet(), 'Copy user ID');
      expect(clipboard.copyText.calls.mostRecent().args[0]).toBe('demo:p@ss');
      await click(sheet(), 'Copy URL');
      expect(clipboard.copyText.calls.mostRecent().args[0]).toBe('socks4://demo%3Ap%40ss@127.0.0.1:19000');
    });

    it('uses a changed host for URL, command, list and the next rotating proxy', async () => {
      await show([rotatorFixture({name: 'Pool'}), rotatorFixture({id: 2, name: 'Other', listen_port: 19001})]);
      await click(page(), 'Connect to Pool');
      await click(sheet(), 'Change host');
      const field = () => sheet().querySelector<HTMLInputElement>('input[aria-label="Host"]')!;
      expect(document.activeElement).toBe(field());
      const enter = async (text: string) => {
        field().value = text;
        field().dispatchEvent(new Event('input'));
        await settle();
      };
      await enter('http://proxy.lan');
      expect(field().getAttribute('aria-invalid')).toBe('true');
      await click(sheet(), 'Done');
      expect(field()).not.toBeNull();
      expect(sheet().textContent).toContain('--proxy http://127.0.0.1:19000 ');
      await enter('proxy');
      field().dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
      await settle();
      expect(field()).toBeNull();
      expect(sheet().textContent).toContain('--proxy http://127.0.0.1:19000 ');

      await click(sheet(), 'Change host');
      await enter('proxy.lan');
      expect(sheet().textContent).toContain('--proxy http://proxy.lan:19000 ');
      await click(sheet(), 'Done');
      expect(field()).toBeNull();
      expect(document.activeElement).toBe(button(sheet(), 'Change host'));
      await click(sheet(), 'Copy host');
      expect(clipboard.copyText).toHaveBeenCalledOnceWith('proxy.lan');

      component.connectionSheet().visible.set(false);
      await until(() => !sheet());
      expect(rows()[1].textContent).toContain('proxy.lan:19001');
      await click(page(), 'Connect to Other');
      expect(sheet().textContent).toContain('http://proxy.lan:19001');
    });

    it('shows no curl command for a listener that curl cannot use', async () => {
      await show([rotatorFixture({name: 'Pool', listen_transport_protocol: 'http3'})]);
      await click(page(), 'Connect to Pool');
      expect(sheet().textContent).not.toContain('curl --');
      expect(sheet().textContent).toContain('Clients must speak HTTP/3');
      expect(sheet().textContent).toContain('19000');
    });
  });

  describe('edit filters', () => {
    const saved = {
      locations: [{country: 'germany'}, {country: 'austria', city: 'vienna'}],
      tag_ids: [42, 55], isps: ['company, inc.'], types: ['isp'], anonymity_levels: ['elite'], has_auth: false,
    };

    it('edits saved filters independently of a new rotating proxy and preserves unavailable values', async () => {
      await show([rotatorFixture({name: 'Pool', filters: saved})]);
      await click(page(), 'New rotating proxy');
      await type('create-ports', '3128');
      await click(sheet(), 'Cancel');
      await until(() => !sheet());

      await menu('Pool', 'Edit filters');
      const draft = component.filtersSheet().draft()!;
      expect(draft.form.controls.countries.value).toEqual(['Germany']);
      await type('edit-response', '120');
      draft.form.patchValue({tagIDs: [42]});
      await click(sheet(), 'Save filters');
      expect(http.replaceRotatorFilters).toHaveBeenCalledOnceWith(1, {
        locations: [{country: 'Germany'}, {country: 'austria', city: 'vienna'}],
        tag_ids: [42], isps: ['company, inc.'], types: ['ISP'], anonymity_levels: ['Elite'], has_auth: false, max_response_time_ms: 120,
      });
      expect(component.createSheet().draft().form.controls.filters.controls.ports.value).toBe('3128');
      await until(() => !sheet());
    });

    it('shows uptime and reputation as fixed and offers a duplicate instead', async () => {
      await show([rotatorFixture({name: 'Pool', uptime_filter_type: 'min', uptime_percentage: 90, reputation_labels: ['good']})]);
      await menu('Pool', 'Edit filters');
      expect(sheet().textContent).toContain('Uptime ≥ 90% · Good reputation');
      expect(sheet().querySelector('#edit-uptime')).toBeNull();
      await click(sheet(), 'duplicate it');
      await until(() => sheet()?.textContent?.includes('Duplicate rotating proxy'));
      expect(sheet().querySelector<HTMLInputElement>('#rotatorName')!.value).toBe('Pool copy');
    });

    it('offers the options that arrive after the sheet has opened', async () => {
      const slow = new Subject<ProxyFilterOptions>();
      http.getProxyFilterOptions.and.returnValue(slow);
      await show([rotatorFixture({name: 'Pool', filters: saved})]);
      await menu('Pool', 'Edit filters');
      const label = (id: string) => sheet().querySelector('#' + id)!.textContent;
      expect(label('edit-tags')).toContain('Tag #42, Tag #55');
      slow.next({countries: ['Austria', 'Germany'], types: ['ISP'], anonymityLevels: [], tags: [{id: 42, name: 'Paid', color: '#333333'}]});
      await settle();
      expect(label('edit-tags')).toContain('Paid, Tag #55');
      expect(label('edit-countries')).toContain('Germany');
      await click(sheet().querySelector<HTMLElement>('app-rotator-filters')!, label('edit-countries')!.trim());
      expect([...document.querySelectorAll('hlm-select-item')].map(item => item.textContent!.trim())).toEqual(['Austria', 'Germany']);
    });

    it('sends nothing when nothing changed', async () => {
      await show([rotatorFixture({name: 'Pool', filters: saved})]);
      await menu('Pool', 'Edit filters');
      await click(sheet(), 'Save filters');
      expect(http.replaceRotatorFilters).not.toHaveBeenCalled();
    });

    it('shows why saving failed in the sheet', async () => {
      http.replaceRotatorFilters.and.returnValue(throwError(() => ({status: 500, error: {error: 'database is busy'}})));
      await show([rotatorFixture({name: 'Pool', filters: saved})]);
      await menu('Pool', 'Edit filters');
      await type('edit-ports', '8080');
      await click(sheet(), 'Save filters');
      expect(sheet().querySelector('.app-dialog-error')!.textContent).toBe('Could not save filters: database is busy');
    });

    it('keeps the keyboard in place while cities are added and removed', async () => {
      await show([rotatorFixture({name: 'Pool'})]);
      await menu('Pool', 'Edit filters');
      await click(sheet(), 'Add a city or region');
      expect(document.activeElement).toBe(sheet().querySelector('.area input'));
      await click(sheet(), 'Remove city or region 1');
      expect(document.activeElement).toBe(button(sheet(), 'Add a city or region'));
    });

    it('brings unsaved changes back until they are discarded', async () => {
      await show([rotatorFixture({name: 'Pool', filters: saved})]);
      await menu('Pool', 'Edit filters');
      await type('edit-ports', '8080');
      await click(sheet(), 'Cancel');
      await until(() => !sheet());
      await menu('Pool', 'Edit filters');
      expect(sheet().querySelector<HTMLInputElement>('#edit-ports')!.value).toBe('8080');
      await click(sheet(), 'Discard them');
      expect(sheet().querySelector<HTMLInputElement>('#edit-ports')!.value).toBe('');
    });
  });

  it('keeps closed select labels readable beside their dropdown trigger', async () => {
    await show();
    await click(page(), 'New rotating proxy');
    sheet().querySelectorAll('details').forEach(group => group.open = true);
    await settle();
    for (const id of ['listenTransportProtocol', 'create-countries']) {
      const select = sheet().querySelector<HTMLElement>('#' + id)!;
      const label = select.querySelector('span')!, trigger = select.querySelector('ng-icon')!;
      expect(getComputedStyle(select).display).toBe('flex');
      expect(getComputedStyle(select).flexWrap).toBe('nowrap');
      expect(getComputedStyle(label).flexGrow).toBe('1');
      expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
      expect(getComputedStyle(trigger).flexShrink).toBe('0');
      const labelRect = label.getBoundingClientRect(), triggerRect = trigger.getBoundingClientRect();
      expect(labelRect.width).toBeGreaterThan(triggerRect.width * 2);
      expect(triggerRect.left).toBeGreaterThan(labelRect.left);
    }
  });
});

function rotatorFixture(overrides: Partial<RotatingProxy> = {}): RotatingProxy {
  return {
    id: 1,
    name: 'Rotator',
    instance_id: 'instance-1',
    instance_name: 'Primary',
    instance_region: 'eu-central',
    protocol: 'http',
    listen_protocol: 'http',
    transport_protocol: 'tcp',
    listen_transport_protocol: 'tcp',
    alive_proxy_count: 3,
    listen_port: 19000,
    listen_host: '127.0.0.1',
    auth_required: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}
