import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {environment} from '../../environments/environment';
import {DashboardQueryData, GraphqlService} from './graphql.service';

describe('GraphqlService', () => {
  const rejected = {errors: [{message: 'Cannot query field "aliveByCountry" on type "DashboardView". Did you mean "aliveByProtocol"?'}]};
  const data = {viewer: {}} as DashboardQueryData;
  let service: GraphqlService;
  let http: HttpTestingController;
  const request = () => http.expectOne(`${environment.apiUrl}/graphql`);

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    service = TestBed.inject(GraphqlService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('falls back to the active proxies per country on an older backend, and remembers it', () => {
    const received: unknown[] = [];
    service.fetchDashboardData().subscribe(value => received.push(value));
    const first = request();
    expect(first.request.body.query).toContain('aliveByCountry');
    expect(first.request.body.query).not.toContain('countryBreakdown');
    first.flush(rejected);
    const second = request();
    expect(second.request.body.query).not.toContain('aliveByCountry');
    expect(second.request.body.query).toMatch(/info \{\s+checksThisMonth countryBreakdown \{ country count \}/);
    // Everything else is still asked for, in a query with balanced braces.
    expect(second.request.body.query).toContain('aliveByProtocol');
    expect(second.request.body.query.split('{').length).toBe(second.request.body.query.split('}').length);
    second.flush({data});
    service.fetchDashboardData().subscribe(value => received.push(value));
    const third = request();
    expect(third.request.body.query).toBe(second.request.body.query);
    third.flush({data});
    expect(received).toEqual([data, data]);
  });

  it('does not retry other errors, or the older query', () => {
    const errors: string[] = [];
    service.fetchDashboardData().subscribe({error: (error: Error) => errors.push(error.message)});
    request().flush({errors: [{message: 'not allowed'}]});
    service.fetchDashboardData().subscribe({error: (error: Error) => errors.push(error.message)});
    request().flush(rejected);
    request().flush(rejected);
    expect(errors).toEqual(['not allowed', rejected.errors[0].message]);
  });
});
