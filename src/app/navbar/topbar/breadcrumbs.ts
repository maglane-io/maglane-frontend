export interface TopbarBreadcrumb {
  label: string;
  routerLink?: string;
}

const SETTINGS: TopbarBreadcrumb = {label: 'Settings', routerLink: '/settings'};
const PLUGINS: TopbarBreadcrumb = {label: 'Plugins', routerLink: '/plugins'};

/** Breadcrumbs use the same names as the sidebar and the settings navigation. */
const PAGE_BREADCRUMBS: Readonly<Record<string, readonly TopbarBreadcrumb[]>> = {
  '': [{label: 'Dashboard'}],
  'dashboard': [{label: 'Dashboard'}],
  'proxies': [{label: 'Proxies'}],
  'scraper': [{label: 'Scrape sources'}],
  'rotating': [{label: 'Rotating proxies'}],
  'alerts': [{label: 'Alerts'}],
  'checker/settings': [SETTINGS, {label: 'Checker'}],
  'checker/judges': [SETTINGS, {label: 'Judges'}],
  'global/checker': [SETTINGS, {label: 'Global checker'}],
  'global/scraper': [SETTINGS, {label: 'Global scraper'}],
  'global/blacklist': [SETTINGS, {label: 'Global blacklist'}],
  'plugins': [SETTINGS, {label: 'Plugins'}],
  'plugins/geolite': [SETTINGS, PLUGINS, {label: 'GeoLite'}],
  'plugins/abuseipdb': [SETTINGS, PLUGINS, {label: 'AbuseIPDB'}],
  'plugins/ipgeolocation': [SETTINGS, PLUGINS, {label: 'IPGeolocation.io'}],
  'plugins/searxng': [SETTINGS, PLUGINS, {label: 'SearXNG'}],
  'workspace': [SETTINGS, {label: 'Usage'}],
  'workspace/members': [SETTINGS, {label: 'Members'}],
  'workspace/settings': [SETTINGS, {label: 'General'}],
  'invitations': [SETTINGS, {label: 'Invitations'}],
  'account': [SETTINGS, {label: 'Account'}],
  'notifications': [{label: 'Releases'}],
};

const DETAIL_BREADCRUMBS: Readonly<Record<string, {parent: TopbarBreadcrumb; fallback: string}>> = {
  proxies: {parent: {label: 'Proxies', routerLink: '/proxies'}, fallback: 'Proxy details'},
  scraper: {parent: {label: 'Scrape sources', routerLink: '/scraper'}, fallback: 'Source details'},
};

/**
 * Builds breadcrumbs for a router URL. Detail pages show `detailLabel`, such as
 * the proxy address, once the page has loaded it.
 */
export function buildTopbarBreadcrumbs(url: string, detailLabel?: string | null): TopbarBreadcrumb[] {
  const path = url.split(/[?#]/, 1)[0];
  const segments = path.split('/').filter(Boolean).map(segment => decodeURIComponent(segment.split(';', 1)[0]));
  const known = PAGE_BREADCRUMBS[segments.join('/')];
  if (known) {
    return known.map(crumb => ({...crumb}));
  }

  const detail = segments.length === 2 ? DETAIL_BREADCRUMBS[segments[0]] : undefined;
  if (detail) {
    return [{...detail.parent}, {label: detailLabel?.trim() || detail.fallback}];
  }

  return segments.map(segment => ({label: formatRouteLabel(segment)}));
}

/** The document title for a URL, such as "Proxies · Maglane". */
export function buildDocumentTitle(breadcrumbs: readonly TopbarBreadcrumb[]): string {
  const page = breadcrumbs.at(-1)?.label;
  return page ? `${page} · Maglane` : 'Maglane';
}

function formatRouteLabel(segment: string): string {
  return segment
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/-/g, ' ')
    .replace(/^\w/, character => character.toUpperCase());
}
