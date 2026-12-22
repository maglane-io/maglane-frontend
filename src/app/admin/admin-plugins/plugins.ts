export type PluginId = 'geolite' | 'abuseipdb' | 'ipgeolocation' | 'searxng';

export interface PluginDefinition {
  id: PluginId;
  name: string;
  /** One short line: what it does for Maglane. */
  purpose: string;
  logo: string;
  route: string;
}

export const PLUGINS: readonly PluginDefinition[] = [
  {
    id: 'geolite',
    name: 'GeoLite',
    purpose: 'Looks up where proxies are, using a local MaxMind database.',
    logo: 'https://www.google.com/s2/favicons?domain=maxmind.com&sz=64',
    route: '/plugins/geolite',
  },
  {
    id: 'abuseipdb',
    name: 'AbuseIPDB',
    purpose: 'Adds abuse reports to the reputation of proxies.',
    logo: 'https://www.google.com/s2/favicons?domain=abuseipdb.com&sz=64',
    route: '/plugins/abuseipdb',
  },
  {
    id: 'ipgeolocation',
    name: 'IPGeolocation.io',
    purpose: 'Detects the network type and VPNs.',
    logo: 'https://www.google.com/s2/favicons?domain=ipgeolocation.io&sz=64',
    route: '/plugins/ipgeolocation',
  },
  {
    id: 'searxng',
    name: 'SearXNG',
    purpose: 'Finds new proxy sources with your own search instance.',
    logo: 'assets/brand-icons/searxng.svg',
    route: '/plugins/searxng',
  },
];
