import {TestBed} from '@angular/core/testing';
import {ROUTE_LOADERS} from '../app.routes';
import {RoutePrefetchService} from './route-prefetch.service';

describe('RoutePrefetchService', () => {
  let service: RoutePrefetchService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(RoutePrefetchService);
  });

  it('keeps initialPageSettled false during initial load and warms routes serially after settle', async () => {
    jasmine.clock().install();
    try {
      let resolveProxies!: (value: unknown) => void;
      const proxiesSpy = spyOn(ROUTE_LOADERS, 'proxies').and.returnValue(
        new Promise(resolve => { resolveProxies = resolve; }) as never,
      );
      const scraperSpy = spyOn(ROUTE_LOADERS, 'scraper').and.resolveTo(class {});

      service.notifyPageLoaded('dashboard');
      expect(service.initialPageSettled()).toBeFalse();
      expect(proxiesSpy).not.toHaveBeenCalled();

      // After settle delay, only the highest-priority job starts first (no parallel flood).
      jasmine.clock().tick(190);
      expect(service.initialPageSettled()).toBeTrue();
      expect(proxiesSpy).toHaveBeenCalledTimes(1);
      expect(scraperSpy).not.toHaveBeenCalled();

      expect(service.isWarmed('proxies')).toBeFalse();

      resolveProxies(class {});
      await Promise.resolve();
      await Promise.resolve();
      expect(service.isWarmed('proxies')).toBeTrue();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('prefetches a route once on hover/focus intent', () => {
    const scraperSpy = spyOn(ROUTE_LOADERS, 'scraper').and.resolveTo(class {});
    service.prefetchPath('/scraper');
    service.prefetchPath('/scraper/');
    expect(scraperSpy).toHaveBeenCalledTimes(1);
  });
});
