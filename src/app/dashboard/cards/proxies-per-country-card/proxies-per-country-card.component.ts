import {DialogComponent} from '../../../shared/ui/dialog.component';
import {CountryMapCanvasComponent} from './country-map-canvas.component';
import {ChangeDetectionStrategy, Component, computed, input, signal} from '@angular/core';
import {DecimalPipe, NgTemplateOutlet} from '@angular/common';
import {Params, RouterLink} from '@angular/router';

import {COUNTRY_ALIASES} from '../../../shared/country-aliases';
import {CountryShare} from '../../dashboard-data';

const REGION_CODES = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS',
  'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN',
  'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE',
  'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM',
  'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM',
  'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC',
  'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK',
  'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG',
  'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS',
  'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO',
  'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'XK', 'YE', 'YT', 'ZA', 'ZM', 'ZW'
];

const COUNTRY_CODE_OVERRIDES: Record<string, string> = {
  usa: 'US',
  'united states': 'US',
  'united states of america': 'US',
  uk: 'GB',
  'united kingdom': 'GB',
  germany: 'DE',
  france: 'FR',
  netherlands: 'NL',
  'the netherlands': 'NL',
  singapore: 'SG',
  japan: 'JP',
  canada: 'CA',
  brazil: 'BR',
  india: 'IN',
  australia: 'AU',
  poland: 'PL',
  spain: 'ES',
  italy: 'IT',
  sweden: 'SE',
  switzerland: 'CH',
  finland: 'FI',
  ireland: 'IE',
  belgium: 'BE',
  austria: 'AT',
  norway: 'NO',
  denmark: 'DK',
  portugal: 'PT',
  romania: 'RO',
  ukraine: 'UA',
  turkey: 'TR',
  indonesia: 'ID',
  thailand: 'TH',
  mexico: 'MX',
  argentina: 'AR',
  chile: 'CL',
  colombia: 'CO',
  china: 'CN',
  'hong kong': 'HK',
  taiwan: 'TW',
  israel: 'IL',
  'south africa': 'ZA',
  'united arab emirates': 'AE',
  czechia: 'CZ',
  'czech republic': 'CZ',
  hungary: 'HU',
  greece: 'GR',
  bulgaria: 'BG',
  slovakia: 'SK',
  croatia: 'HR',
  lithuania: 'LT',
  latvia: 'LV',
  estonia: 'EE',
  luxembourg: 'LU',
  'new zealand': 'NZ',
  philippines: 'PH',
  malaysia: 'MY',
  pakistan: 'PK',
  bangladesh: 'BD',
  egypt: 'EG',
  nigeria: 'NG',
  kenya: 'KE',
  'south korea': 'KR',
  'north korea': 'KP',
  russia: 'RU',
  laos: 'LA',
  vietnam: 'VN',
  venezuela: 'VE',
  bolivia: 'BO',
  tanzania: 'TZ',
  syria: 'SY',
  iran: 'IR',
  moldova: 'MD',
  palestine: 'PS',
  'palestinian territories': 'PS',
  macedonia: 'MK',
  'north macedonia': 'MK',
  'bosnia and herzegovina': 'BA',
  'saint lucia': 'LC',
  'st lucia': 'LC',
  'st. lucia': 'LC',
  'democratic republic of the congo': 'CD',
  'congo (drc)': 'CD',
  'congo drc': 'CD',
  drc: 'CD',
  'republic of the congo': 'CG',
  'congo republic': 'CG',
  congo: 'CG',
  'dr congo': 'CD',
  ivorycoast: 'CI',
  "cote d'ivoire": 'CI',
  'ivory coast': 'CI',
  swaziland: 'SZ',
  eswatini: 'SZ',
  'trinidad and tobago': 'TT'
};

let cachedRegionLookup: Map<string, string> | null = null;

function normalizeCountryNameKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z]/g, '');
}

function getRegionLookup(): Map<string, string> {
  if (cachedRegionLookup) {
    return cachedRegionLookup;
  }

  const lookup = new Map<string, string>();
  if (typeof Intl.DisplayNames === 'undefined') {
    cachedRegionLookup = lookup;
    return lookup;
  }

  const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
  for (const code of REGION_CODES) {
    let name: string | undefined;
    try {
      name = regionNames.of(code);
    } catch {
      continue;
    }

    if (!name) {
      continue;
    }

    const lower = name.toLowerCase();
    lookup.set(lower, code);

    const normalized = normalizeCountryNameKey(name);
    if (normalized && normalized !== lower) {
      lookup.set(normalized, code);
    }
  }

  cachedRegionLookup = lookup;
  return lookup;
}

@Component({
  selector: 'app-proxies-per-country-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogComponent, CountryMapCanvasComponent, DecimalPipe, NgTemplateOutlet, RouterLink],
  templateUrl: './proxies-per-country-card.component.html',
  styleUrl: './proxies-per-country-card.component.scss'
})
export class ProxiesPerCountryCardComponent {
  /** Proxies per country, the most first. Null while the counts are not available. */
  readonly countries = input<CountryShare[] | null>(null);
  /** The counts are alive proxies, not all active ones. */
  readonly alive = input(true);
  /** The proxy list can show the alive proxies; it hides them until check results are current. */
  readonly healthCurrent = input(true);
  /** The alive counts are results from earlier checker settings. */
  readonly healthOutdated = input(false);

  readonly listLimit = 8;
  readonly showAllCountries = signal(false);
  readonly searchTerm = signal('');

  readonly visibleCountries = computed(() => (this.countries() ?? []).slice(0, this.listLimit));
  readonly hasMoreCountries = computed(() => (this.countries()?.length ?? 0) > this.listLimit);
  readonly filteredCountries = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    return (this.countries() ?? []).filter(entry => entry.name.toLowerCase().includes(term));
  });

  readonly linked = computed(() => !this.alive() || this.healthCurrent());

  countryFlag(name: string): string {
    const code = this.resolveCountryCode(name);
    const emoji = code ? this.toFlagEmoji(code) : undefined;
    return emoji ?? '🌐';
  }

  /** Opens the proxy list with the proxies this row counts. A missing country is stored in one of three spellings. */
  countryFilter(country: CountryShare): Params {
    return {state: 'active', ...(this.alive() ? {status: 'alive'} : {}), country: country.name === 'Unknown' ? ['N/A', 'Unknown', 'UNK'] : country.name};
  }

  private resolveCountryCode(name: string | undefined | null): string | undefined {
    const normalized = (name ?? '').trim();
    if (!normalized) {
      return undefined;
    }

    const lower = normalized.toLowerCase();
    if (lower === 'unknown' || lower === 'others' || lower === 'n/a') {
      return undefined;
    }

    if (/^[a-z]{2}$/i.test(normalized)) {
      return normalized.toUpperCase();
    }

    const override = COUNTRY_CODE_OVERRIDES[lower];
    if (override) {
      return override;
    }

    const regionLookup = getRegionLookup();
    const lookup = regionLookup.get(lower);
    if (lookup) {
      return lookup;
    }

    const compact = normalizeCountryNameKey(normalized);
    if (compact) {
      const compactMatch = regionLookup.get(compact);
      if (compactMatch) {
        return compactMatch;
      }
    }

    const alias = COUNTRY_ALIASES[lower];
    if (alias) {
      const aliasKey = alias.toLowerCase();
      const aliasMatch = regionLookup.get(aliasKey)
        ?? regionLookup.get(normalizeCountryNameKey(aliasKey));
      if (aliasMatch) {
        return aliasMatch;
      }
    }

    for (const [key, code] of regionLookup.entries()) {
      if (key.startsWith(lower) || lower.startsWith(key)) {
        return code;
      }
      if (compact && (key.startsWith(compact) || compact.startsWith(key))) {
        return code;
      }
    }

    return undefined;
  }

  private toFlagEmoji(code: string): string | undefined {
    if (!code || code.length !== 2 || !/^[A-Z]{2}$/i.test(code)) {
      return undefined;
    }

    const upper = code.toUpperCase();
    const base = 0x1f1e6;
    const offset = (char: string) => base + (char.charCodeAt(0) - 65);
    return String.fromCodePoint(offset(upper[0]), offset(upper[1]));
  }
}
