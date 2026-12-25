import {inject, Injectable, signal} from '@angular/core';
import {NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router} from '@angular/router';
import {preloadChunkGraph, ROUTE_LOADERS} from '../app.routes';

export type InteractivePanelKey =
  | 'exportProxies'
  | 'deleteProxies'
  | 'columnPicker'
  | 'proxyFilter'
  | 'scrapeSourceFilter'
  | 'tagManager'
  | 'dialog';

const INTERACTIVE_PANEL_LOADERS: Record<InteractivePanelKey, () => Promise<unknown>> = {
  exportProxies: () => import('../proxies/proxy-list/export-proxies/export-proxies.component'),
  deleteProxies: () => import('../proxies/proxy-list/delete-proxies/delete-proxies.component'),
  columnPicker: () => import('../shared/column-picker-panel/column-picker-panel.component'),
  proxyFilter: () => import('../shared/proxy-filter-panel/proxy-filter-panel.component'),
  scrapeSourceFilter: () => import('../scraper/scrape-source-list/scrape-source-filter-panel/scrape-source-filter-panel.component'),
  tagManager: () => import('../shared/proxy-tag-manager/proxy-tag-manager.component'),
  dialog: () => import('../shared/ui/dialog.component'),
};

declare global {
  interface Window {
    __maglaneRouteChunks?: Record<string, string[]>;
  }
}

interface PrefetchJob {
  key: string;
  loader: () => Promise<unknown>;
  idlePauseMs?: number;
}

/**
 * Coordinates post-load background chunk warming and hover/focus intent prefetching using
 * a strictly serialized, navigation- and interaction-aware queue with parallel transitive
 * modulepreload hints. This keeps cold initial loads untouched while ensuring subsequent
 * navigations and interactive panels (Export, Columns, Filters, Scrape sources) open in 1 RTT
 * or directly from the module cache.
 */
@Injectable({providedIn: 'root'})
export class RoutePrefetchService {
  /** True once the initial landing page has finished rendering and settling. */
  readonly initialPageSettled = signal(false);

  private readonly router = inject(Router, {optional: true});
  private readonly warmed = new Set<string>();
  private readonly warmedVersion = signal(0);
  private readonly inflight = new Map<string, Promise<unknown>>();
  private queue: PrefetchJob[] = [];
  private queueRunning = false;
  private navigating = false;
  private lastUserInteractionAt = 0;
  private resumeTimer?: ReturnType<typeof setTimeout>;
  private warmupSeeded = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const markBusy = () => {
        this.lastUserInteractionAt = Date.now();
      };
      window.addEventListener('pointerdown', markBusy, {passive: true, capture: true});
      window.addEventListener('keydown', markBusy, {passive: true, capture: true});
    }

    this.router?.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.navigating = true;
        this.lastUserInteractionAt = Date.now();
        if (this.resumeTimer) {
          clearTimeout(this.resumeTimer);
          this.resumeTimer = undefined;
        }
      } else if (
        event instanceof NavigationEnd ||
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        this.navigating = false;
        // Wait for the destination view's notifyPageLoaded() to resume draining after its
        // primary API data renders; keep a generous fallback for routes that do not call it.
        if (this.initialPageSettled() && this.queue.length > 0 && !this.queueRunning) {
          this.scheduleDrain(900);
        }
      }
    });
  }

  /**
   * Called after an authenticated page finishes rendering its primary data.
   * On the initial cold load, waits briefly past paint before starting serialized warmup
   * so cold-load metrics and bandwidth are completely unaffected.
   */
  notifyPageLoaded(currentRoute: 'dashboard' | 'proxies' | 'scraper' | 'other'): void {
    if (this.initialPageSettled()) {
      this.navigating = false;
      this.enqueueForRoute(currentRoute);
      this.scheduleDrain(40);
      return;
    }

    if (typeof window === 'undefined') {
      return;
    }

    setTimeout(() => {
      this.initialPageSettled.set(true);
      this.enqueueForRoute(currentRoute);
      this.scheduleDrain(0);
    }, 180);
  }

  /** Prefetches a route and its entire transitive chunk closure in one RTT on hover/focus. */
  prefetchPath(path: string): void {
    const normalized = path.replace(/\/+$/, '') || '/';
    if (normalized === '/' || normalized === '/dashboard') {
      void this.warm('dashboard', ROUTE_LOADERS.dashboard);
    } else if (normalized === '/proxies') {
      void this.warm('proxies', ROUTE_LOADERS.proxies);
    } else if (normalized === '/scraper') {
      void this.warm('scraper', ROUTE_LOADERS.scraper);
    } else if (normalized === '/rotating') {
      void this.warm('rotating', ROUTE_LOADERS.rotating);
    } else if (normalized === '/alerts') {
      void this.warm('alerts', ROUTE_LOADERS.alerts);
    } else if (normalized === '/notifications') {
      void this.warm('notifications', ROUTE_LOADERS.notifications);
    } else if (
      normalized === '/settings' ||
      normalized === '/account' ||
      normalized === '/workspace' ||
      normalized.startsWith('/checker') ||
      normalized.startsWith('/plugins') ||
      normalized.startsWith('/global')
    ) {
      void this.warm('settings', ROUTE_LOADERS.settings);
    }
  }

  /** Reactive check for whether a route/panel chunk has finished warming in the background. */
  isWarmed(key: string): boolean {
    this.warmedVersion();
    return this.warmed.has(key);
  }

  /** Prefetches a deferred interactive panel and its transitive chunks in one RTT on hover/focus/click. */
  prefetchPanel(panel: InteractivePanelKey): void {
    void this.warm(panel, INTERACTIVE_PANEL_LOADERS[panel]);
  }

  private enqueueForRoute(currentRoute: 'dashboard' | 'proxies' | 'scraper' | 'other'): void {
    // Prioritize the current page's interactive panels and top sidebar neighbors first;
    // keep secondary routes spaced behind a quiet-interaction window so active clicks never contend.
    const highPriority: PrefetchJob[] =
      currentRoute === 'proxies'
        ? [
            {key: 'exportProxies', loader: INTERACTIVE_PANEL_LOADERS.exportProxies},
            {key: 'columnPicker', loader: INTERACTIVE_PANEL_LOADERS.columnPicker},
            {key: 'scraper', loader: ROUTE_LOADERS.scraper},
          ]
        : currentRoute === 'scraper'
          ? [
              {key: 'columnPicker', loader: INTERACTIVE_PANEL_LOADERS.columnPicker},
              {key: 'scrapeSourceFilter', loader: INTERACTIVE_PANEL_LOADERS.scrapeSourceFilter},
              {key: 'proxies', loader: ROUTE_LOADERS.proxies},
            ]
          : [
              {key: 'proxies', loader: ROUTE_LOADERS.proxies},
              {key: 'exportProxies', loader: INTERACTIVE_PANEL_LOADERS.exportProxies},
              {key: 'columnPicker', loader: INTERACTIVE_PANEL_LOADERS.columnPicker},
              {key: 'scraper', loader: ROUTE_LOADERS.scraper},
            ];

    const priorityKeys = new Set(highPriority.map(j => j.key));
    this.queue = [
      ...highPriority.filter(j => !this.warmed.has(j.key)),
      ...this.queue.filter(j => !priorityKeys.has(j.key) && !this.warmed.has(j.key)),
    ];

    if (!this.warmupSeeded) {
      this.warmupSeeded = true;
      const lowPriority: PrefetchJob[] = [
        {key: 'proxyFilter', loader: INTERACTIVE_PANEL_LOADERS.proxyFilter, idlePauseMs: 1200},
        {key: 'deleteProxies', loader: INTERACTIVE_PANEL_LOADERS.deleteProxies, idlePauseMs: 1200},
        {key: 'tagManager', loader: INTERACTIVE_PANEL_LOADERS.tagManager, idlePauseMs: 1200},
        {key: 'scrapeSourceFilter', loader: INTERACTIVE_PANEL_LOADERS.scrapeSourceFilter, idlePauseMs: 1200},
        {key: 'rotating', loader: ROUTE_LOADERS.rotating, idlePauseMs: 1500},
        {key: 'alerts', loader: ROUTE_LOADERS.alerts, idlePauseMs: 1500},
        {key: 'notifications', loader: ROUTE_LOADERS.notifications, idlePauseMs: 1500},
        {key: 'settings', loader: ROUTE_LOADERS.settings, idlePauseMs: 1500},
      ];
      for (const job of lowPriority) {
        if (!this.warmed.has(job.key) && !this.queue.some(q => q.key === job.key)) {
          this.queue.push(job);
        }
      }
    }
  }

  private scheduleDrain(delayMs: number): void {
    if (this.queueRunning || this.navigating || this.queue.length === 0) {
      return;
    }
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
    }
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = undefined;
      void this.drainQueue();
    }, delayMs);
  }

  private async drainQueue(): Promise<void> {
    if (this.queueRunning) {
      return;
    }
    this.queueRunning = true;
    try {
      while (this.queue.length > 0 && !this.navigating) {
        const job = this.queue.shift()!;
        if (this.warmed.has(job.key)) {
          continue;
        }
        if (job.idlePauseMs && job.idlePauseMs > 0) {
          await new Promise<void>(resolve => setTimeout(resolve, job.idlePauseMs));
          if (this.navigating || Date.now() - this.lastUserInteractionAt < job.idlePauseMs) {
            this.queue.unshift(job);
            this.scheduleDrain(job.idlePauseMs);
            break;
          }
        }
        await this.warm(job.key, job.loader);
      }
    } finally {
      this.queueRunning = false;
    }
  }

  private warm(key: string, loader: () => Promise<unknown>): Promise<unknown> {
    if (this.warmed.has(key)) {
      return Promise.resolve();
    }
    const existing = this.inflight.get(key);
    if (existing) {
      return existing;
    }
    preloadChunkGraph(key);
    const promise = loader()
      .then(result => {
        this.warmed.add(key);
        this.warmedVersion.update(v => v + 1);
        this.inflight.delete(key);
        return result;
      })
      .catch(() => {
        this.inflight.delete(key);
        return undefined;
      });
    this.inflight.set(key, promise);
    return promise;
  }
}
