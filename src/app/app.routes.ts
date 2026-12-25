import {Type} from '@angular/core';
import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {AuthGuardService} from './services/authorization/auth-guard.service';
import {AuthLoginGuardService} from './services/authorization/auth-login-guard.service';

type ComponentLoader = () => Promise<Type<unknown>>;

const preloadedRouteChunks = new Set<string>();

/** Injects modulepreload hints for all transitive chunks of a route key so multi-chunk loads take 1 RTT. */
export function preloadChunkGraph(key: string): void {
  if (typeof document === 'undefined' || !document.head) {
    return;
  }
  const files = (window as Window & {__maglaneRouteChunks?: Record<string, string[]>}).__maglaneRouteChunks?.[key];
  if (!files?.length) {
    return;
  }
  for (const href of files) {
    if (preloadedRouteChunks.has(href)) continue;
    preloadedRouteChunks.add(href);
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    document.head.appendChild(link);
  }
}

export const ROUTE_LOADERS = {
  auth: () => { preloadChunkGraph('login'); return import('./auth/auth.bundle'); },
  settings: () => { preloadChunkGraph('settings'); return import('./settings/settings.routes').then(m => m.SETTINGS_ROUTES); },
  alerts: () => { preloadChunkGraph('alerts'); return import('./alerts/alerts.component').then(m => m.AlertsComponent); },
  rotating: () => { preloadChunkGraph('rotating'); return import('./rotating-proxies/rotating-proxies.component').then(m => m.RotatingProxiesComponent); },
  proxies: () => { preloadChunkGraph('proxies'); return import('./proxies/proxies.component').then(m => m.ProxiesComponent); },
  proxyDetail: () => import('./proxies/proxy-detail/proxy-detail.component').then(m => m.ProxyDetailComponent),
  scrapeSourceDetail: () => import('./scraper/scrape-source-detail/scrape-source-detail.component').then(m => m.ScrapeSourceDetailComponent),
  scraper: () => { preloadChunkGraph('scraper'); return import('./scraper/scraper.component').then(m => m.ScraperComponent); },
  notifications: () => { preloadChunkGraph('notifications'); return import('./notifications/notifications.component').then(m => m.NotificationsComponent); },
  dashboard: () => { preloadChunkGraph('dashboard'); return import('./dashboard/dashboard.component').then(m => m.DashboardComponent); },
};

const loadAuthBundle = ROUTE_LOADERS.auth;
const loadSettingsRoutes = ROUTE_LOADERS.settings;
const loadAlerts: ComponentLoader = ROUTE_LOADERS.alerts;
const loadRotatingProxies: ComponentLoader = ROUTE_LOADERS.rotating;
const loadProxies: ComponentLoader = ROUTE_LOADERS.proxies;
const loadProxyDetail: ComponentLoader = ROUTE_LOADERS.proxyDetail;
const loadScrapeSourceDetail: ComponentLoader = ROUTE_LOADERS.scrapeSourceDetail;
const loadScraper: ComponentLoader = ROUTE_LOADERS.scraper;
const loadNotifications: ComponentLoader = ROUTE_LOADERS.notifications;
const loadDashboard: ComponentLoader = ROUTE_LOADERS.dashboard;

const authGuard = [AuthGuardService];
const loginGuard = [AuthLoginGuardService];

/** One route for the workspace pages, so moving between them keeps the loaded workspace. */
export function workspaceSection(segments: UrlSegment[]): UrlMatchResult | null {
  const [root, section] = segments;
  if (root?.path !== 'workspace' || segments.length > 2) {
    return null;
  }
  if (!section) {
    return {consumed: segments};
  }
  return ['members', 'settings'].includes(section.path)
    ? {consumed: segments, posParams: {section}}
    : null;
}

const SETTINGS_PATHS = new Set([
  '/settings',
  '/checker',
  '/checker/settings',
  '/checker/judges',
  '/workspace',
  '/workspace/members',
  '/workspace/settings',
  '/account',
  '/invitations',
  '/global/checker',
  '/global/scraper',
  '/global/blacklist',
  '/global/plugins',
  '/global/other',
  '/plugins',
  '/plugins/geolite',
  '/plugins/abuseipdb',
  '/plugins/ipgeolocation',
  '/plugins/searxng',
]);

/**
 * Starts loading the lazy chunk(s) for the current URL before route guards resolve,
 * overlapping chunk download with bootstrap and auth checks instead of serializing them.
 */
export function prefetchInitialRoute(pathname: string, hasAuthToken: boolean): void {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const ignore = () => undefined;

  if (!hasAuthToken || normalized === '/forgot-password' || normalized === '/reset-password') {
    void loadAuthBundle().catch(ignore);
    return;
  }

  // Prefetch the deferred authenticated shell in parallel with auth and the active route chunk.
  void import('./navbar/navbar.component').catch(ignore);
  void import('./navbar/topbar/topbar.component').catch(ignore);

  if (normalized === '/' || normalized === '/dashboard' || normalized === '/login' || normalized === '/register') {
    void loadDashboard().catch(ignore);
    return;
  }
  if (normalized === '/proxies' || normalized === '/addProxies') { void loadProxies().catch(ignore); return; }
  if (normalized.startsWith('/proxies/')) { void loadProxyDetail().catch(ignore); return; }
  if (normalized === '/scraper') { void loadScraper().catch(ignore); return; }
  if (normalized.startsWith('/scraper/')) { void loadScrapeSourceDetail().catch(ignore); return; }
  if (normalized === '/rotating') { void loadRotatingProxies().catch(ignore); return; }
  if (normalized === '/alerts') { void loadAlerts().catch(ignore); return; }
  if (normalized === '/notifications') { void loadNotifications().catch(ignore); return; }

  if (SETTINGS_PATHS.has(normalized)) {
    void loadSettingsRoutes().catch(ignore);
    return;
  }

  void loadDashboard().catch(ignore);
}

export const routes: Routes = [
  {path: 'register', loadComponent: () => loadAuthBundle().then(m => m.RegisterComponent), canActivate: loginGuard, title: 'Create account · Maglane'},
  {path: 'login', loadComponent: () => loadAuthBundle().then(m => m.LoginComponent), canActivate: loginGuard, title: 'Sign in · Maglane'},
  {path: 'forgot-password', loadComponent: () => loadAuthBundle().then(m => m.ForgotPasswordComponent), title: 'Forgot password · Maglane'},
  {path: 'reset-password', loadComponent: () => loadAuthBundle().then(m => m.ResetPasswordComponent), title: 'Reset password · Maglane'},

  {path: 'alerts', loadComponent: loadAlerts, canActivate: authGuard, data: {title: 'Alerts'}},
  // Proxies are added from the dialog on the proxy list; keep old links working.
  {path: 'addProxies', redirectTo: 'proxies', pathMatch: 'full'},
  {path: 'rotating', loadComponent: loadRotatingProxies, canActivate: authGuard},
  {path: 'proxies', loadComponent: loadProxies, canActivate: authGuard},
  {path: 'proxies/:id', loadComponent: loadProxyDetail, canActivate: authGuard},
  {path: 'scraper/:id', loadComponent: loadScrapeSourceDetail, canActivate: authGuard},
  {path: 'scraper', loadComponent: loadScraper, canActivate: authGuard},
  {path: 'notifications', loadComponent: loadNotifications, canActivate: authGuard},
  {path: 'dashboard', loadComponent: loadDashboard, canActivate: authGuard},
  {path: '', loadComponent: loadDashboard, canActivate: authGuard, pathMatch: 'full'},

  // The layout has no path of its own, so it must stay below the dashboard route for ''.
  {path: 'settings', redirectTo: 'checker/settings', pathMatch: 'full'},
  {path: 'checker', redirectTo: 'checker/settings', pathMatch: 'full'},
  {path: 'global/plugins', redirectTo: 'plugins', pathMatch: 'full'},
  {path: 'global/other', redirectTo: 'plugins', pathMatch: 'full'},
  {
    path: '',
    loadChildren: loadSettingsRoutes,
  },
  {path: '**', redirectTo: ''},
];
