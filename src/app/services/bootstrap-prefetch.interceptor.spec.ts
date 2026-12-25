import {HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse} from '@angular/common/http';
import {firstValueFrom, of} from 'rxjs';
import {
  BootstrapPrefetchEntry,
  BootstrapPrefetchInterceptor,
  clearBootstrapPrefetch,
} from './bootstrap-prefetch.interceptor';

describe('BootstrapPrefetchInterceptor', () => {
  let interceptor: BootstrapPrefetchInterceptor;

  beforeEach(() => {
    interceptor = new BootstrapPrefetchInterceptor();
    window.__maglaneBootstrap = [];
  });

  afterEach(() => {
    delete window.__maglaneBootstrap;
  });

  function pushEntry(overrides: Partial<BootstrapPrefetchEntry> = {}): BootstrapPrefetchEntry {
    const entry: BootstrapPrefetchEntry = {
      method: 'GET',
      url: '/api/user/profile',
      body: null,
      token: 'tok-1',
      workspaceId: '7',
      createdAt: Date.now(),
      promise: Promise.resolve({
        status: 200,
        statusText: 'OK',
        body: {email: 'user@example.test', role: 'admin'},
        headers: {'content-type': 'application/json'},
      }),
      ...overrides,
    };
    window.__maglaneBootstrap!.push(entry);
    return entry;
  }

  function makeRequest(method: string, url: string, body: unknown = null, token = 'tok-1', workspaceId: string | null = '7') {
    let headers = new HttpHeaders();
    if (token) headers = headers.set('Authorization', `Bearer ${token}`);
    if (workspaceId !== null) headers = headers.set('X-Workspace-ID', workspaceId);
    return new HttpRequest(method, url, body, {headers});
  }

  it('consumes a matching prefetched response once and falls back to next on subsequent calls', async () => {
    pushEntry();
    const next = {handle: jasmine.createSpy('handle').and.returnValue(of(new HttpResponse({status: 200, body: {fresh: true}})))};

    const first = await firstValueFrom(interceptor.intercept(makeRequest('GET', '/api/user/profile'), next)) as HttpResponse<unknown>;
    expect(first.body).toEqual({email: 'user@example.test', role: 'admin'});
    expect(next.handle).not.toHaveBeenCalled();

    const second = await firstValueFrom(interceptor.intercept(makeRequest('GET', '/api/user/profile'), next)) as HttpResponse<unknown>;
    expect(second.body).toEqual({fresh: true});
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('emits synchronously when the prefetched response is already settled', () => {
    pushEntry({
      resolved: {
        status: 200,
        statusText: 'OK',
        body: {email: 'sync@example.test', role: 'user'},
        headers: {'content-type': 'application/json'},
      },
    });
    const next = {handle: jasmine.createSpy('handle')};

    let body: unknown;
    interceptor.intercept(makeRequest('GET', '/api/user/profile'), next).subscribe(event => {
      if (event instanceof HttpResponse) body = event.body;
    });
    expect(body).toEqual({email: 'sync@example.test', role: 'user'});
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('matches GraphQL queries regardless of formatting whitespace or comments', async () => {
    pushEntry({
      method: 'POST',
      url: '/api/graphql',
      body: JSON.stringify({query: 'query DashboardData { viewer { proxyCount } }'}),
      promise: Promise.resolve({status: 200, statusText: 'OK', body: {data: {viewer: {proxyCount: 5}}}, headers: {}}),
    });
    const next = {handle: jasmine.createSpy('handle')};

    const req = makeRequest('POST', '/api/graphql', {query: '#graphql\n  query DashboardData {\n    viewer {\n      proxyCount\n    }\n  }\n'});
    const response = await firstValueFrom(interceptor.intercept(req, next)) as HttpResponse<unknown>;
    expect(response.body).toEqual({data: {viewer: {proxyCount: 5}}});
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('does not reuse entries for a different token, workspace, or expired entry', async () => {
    pushEntry({token: 'tok-other'});
    pushEntry({workspaceId: '99'});
    pushEntry({createdAt: Date.now() - 20_000});
    const next = {handle: jasmine.createSpy('handle').and.returnValue(of(new HttpResponse({status: 200, body: {live: true}})))};

    const response = await firstValueFrom(interceptor.intercept(makeRequest('GET', '/api/user/profile'), next)) as HttpResponse<unknown>;
    expect(response.body).toEqual({live: true});
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('emits HttpErrorResponse for non-2xx prefetched responses', async () => {
    pushEntry({
      promise: Promise.resolve({status: 401, statusText: 'Unauthorized', body: {error: 'expired'}, headers: {}}),
    });
    const next = {handle: jasmine.createSpy('handle')};

    let caught: unknown;
    try {
      await firstValueFrom(interceptor.intercept(makeRequest('GET', '/api/user/profile'), next));
    } catch (error) {
      caught = error;
    }
    expect(caught instanceof HttpErrorResponse).toBeTrue();
    expect((caught as HttpErrorResponse).status).toBe(401);
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('falls back to next.handle when a speculative fetch rejects', async () => {
    const failed = Promise.reject(new TypeError('network down'));
    failed.catch(() => {});
    pushEntry({promise: failed});
    const next = {handle: jasmine.createSpy('handle').and.returnValue(of(new HttpResponse({status: 200, body: {recovered: true}})))};

    const response = await firstValueFrom(interceptor.intercept(makeRequest('GET', '/api/user/profile'), next)) as HttpResponse<unknown>;
    expect(response.body).toEqual({recovered: true});
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('clears pending prefetches on clearBootstrapPrefetch()', () => {
    pushEntry();
    expect(window.__maglaneBootstrap?.length).toBe(1);
    clearBootstrapPrefetch();
    expect(window.__maglaneBootstrap?.length).toBe(0);
  });
});
