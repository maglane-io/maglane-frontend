import { FormGroup } from '@angular/forms';
import { ParamMap } from '@angular/router';
import { ProxyFilterOptions } from '../models/ProxyFilterOptions';
import { ProxyListFilters } from '../models/ProxyListFilters';
import {normalizeNumber} from './number-utils';
import {ManagedProxyState} from '../models/Workspace';
import {ProxyTag} from '../models/ProxyTag';

export {normalizeNumber} from './number-utils';

export type ProxyFilterOption = {
  label: string;
  value: string;
};

export type ProxyListFilterFormValues = {
  states: ManagedProxyState[];
  proxyStatus: 'all' | 'alive' | 'dead';
  http: boolean;
  https: boolean;
  socks4: boolean;
  socks5: boolean;
  minHealthOverall: number;
  minHealthHttp: number;
  minHealthHttps: number;
  minHealthSocks4: number;
  minHealthSocks5: number;
  maxTimeout: number;
  maxRetries: number;
  countries: string[];
  types: string[];
  anonymityLevels: string[];
  reputationLabels: string[];
  tagIds: number[];
};

export type ProxyListAppliedFilters = {
  states: ManagedProxyState[];
  status: 'all' | 'alive' | 'dead';
  protocols: string[];
  minHealthOverall: number;
  minHealthHttp: number;
  minHealthHttps: number;
  minHealthSocks4: number;
  minHealthSocks5: number;
  maxTimeout: number;
  maxRetries: number;
  countries: string[];
  types: string[];
  anonymityLevels: string[];
  reputationLabels: string[];
  tagIds: number[];
};

export const PROXY_STATE_OPTIONS: ProxyFilterOption[] = [
  { label: 'Active', value: 'active' },
  { label: 'Paused', value: 'paused' },
  { label: 'Archived', value: 'archived' },
];

export function normalizeProxyStateFilter(value: unknown): ManagedProxyState[] {
  const values = Array.isArray(value) ? value : [value];
  return [...new Set(values.filter((state): state is ManagedProxyState =>
    state === 'active' || state === 'paused' || state === 'archived'))];
}

export const PROXY_STATUS_OPTIONS: ProxyFilterOption[] = [
  { label: 'All proxies', value: 'all' },
  { label: 'Only Alive Proxies', value: 'alive' },
  { label: 'Only Dead Proxies', value: 'dead' },
];

const PROXY_PROTOCOLS = ['http', 'https', 'socks4', 'socks5'];

export const PROXY_REPUTATION_OPTIONS: ProxyFilterOption[] = [
  { label: 'Good', value: 'good' },
  { label: 'Neutral', value: 'neutral' },
  { label: 'Poor', value: 'poor' },
  { label: 'Unknown', value: 'unknown' },
];

export function createDefaultProxyFilterValues(): ProxyListFilterFormValues {
  return {
    states: [],
    proxyStatus: 'all',
    http: false,
    https: false,
    socks4: false,
    socks5: false,
    minHealthOverall: 0,
    minHealthHttp: 0,
    minHealthHttps: 0,
    minHealthSocks4: 0,
    minHealthSocks5: 0,
    maxTimeout: 0,
    maxRetries: 0,
    countries: [],
    types: [],
    anonymityLevels: [],
    reputationLabels: [],
    tagIds: [],
  };
}

export function createDefaultProxyListAppliedFilters(): ProxyListAppliedFilters {
  return {
    states: [],
    status: 'all',
    protocols: [],
    minHealthOverall: 0,
    minHealthHttp: 0,
    minHealthHttps: 0,
    minHealthSocks4: 0,
    minHealthSocks5: 0,
    maxTimeout: 0,
    maxRetries: 0,
    countries: [],
    types: [],
    anonymityLevels: [],
    reputationLabels: [],
    tagIds: [],
  };
}

/** The filters a link such as /proxies?state=active&country=Germany asks for, or null when it names none. */
export function proxyFiltersFromQuery(query: ParamMap): ProxyListAppliedFilters | null {
  const status = query.get('status');
  const filters: ProxyListAppliedFilters = {
    ...createDefaultProxyListAppliedFilters(),
    states: normalizeProxyStateFilter(query.getAll('state')),
    status: status === 'alive' || status === 'dead' ? status : 'all',
    protocols: PROXY_PROTOCOLS.filter(protocol => query.getAll('protocol').includes(protocol)),
    countries: normalizeSelection(query.getAll('country')),
    reputationLabels: normalizeSelection(query.getAll('reputation'))
      .filter(label => PROXY_REPUTATION_OPTIONS.some(option => option.value === label)),
  };
  return activeProxyFilterCount(filters) > 0 ? filters : null;
}

export function activeProxyFilterCount(filters: ProxyListAppliedFilters): number {
  let count = 0;
  if (normalizeProxyStateFilter(filters.states).length > 0) {
    count += 1;
  }
  if (filters.status !== 'all') {
    count += 1;
  }
  if (filters.protocols.length > 0) {
    count += 1;
  }
  if (filters.minHealthOverall > 0) {
    count += 1;
  }
  if (filters.minHealthHttp > 0) {
    count += 1;
  }
  if (filters.minHealthHttps > 0) {
    count += 1;
  }
  if (filters.minHealthSocks4 > 0) {
    count += 1;
  }
  if (filters.minHealthSocks5 > 0) {
    count += 1;
  }
  if (filters.countries.length > 0) {
    count += 1;
  }
  if (filters.types.length > 0) {
    count += 1;
  }
  if (filters.anonymityLevels.length > 0) {
    count += 1;
  }
  if (filters.maxTimeout > 0) {
    count += 1;
  }
  if (filters.maxRetries > 0) {
    count += 1;
  }
  if (filters.reputationLabels.length > 0) {
    count += 1;
  }
  if (filters.tagIds.length > 0) {
    count += 1;
  }
  return count;
}

export function normalizeFilterOptions(options: ProxyFilterOptions): ProxyFilterOptions {
  return {
    countries: sortFilterOptions(options.countries),
    types: sortFilterOptions(options.types),
    anonymityLevels: sortFilterOptions(options.anonymityLevels),
    tags: sortProxyTags(options.tags),
  };
}

export function sortProxyTags(tags: readonly ProxyTag[] | null | undefined): ProxyTag[] {
  return [...(tags ?? [])].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

export function sortFilterOptions(values: string[]): string[] {
  const cleaned = (values ?? []).filter(value => value && value.trim().length > 0);
  cleaned.sort((a, b) => {
    if (a === 'N/A') {
      return 1;
    }
    if (b === 'N/A') {
      return -1;
    }
    return a.localeCompare(b);
  });
  return cleaned;
}

export function buildFilterOptionList(values: string[]): ProxyFilterOption[] {
  return (values ?? []).map(value => ({ label: value, value }));
}

export function syncFilterFormWithApplied(form: FormGroup, filters: ProxyListAppliedFilters): void {
  form.patchValue({
    states: normalizeProxyStateFilter(filters.states),
    proxyStatus: filters.status,
    http: filters.protocols.includes('http'),
    https: filters.protocols.includes('https'),
    socks4: filters.protocols.includes('socks4'),
    socks5: filters.protocols.includes('socks5'),
    minHealthOverall: filters.minHealthOverall ?? 0,
    minHealthHttp: filters.minHealthHttp ?? 0,
    minHealthHttps: filters.minHealthHttps ?? 0,
    minHealthSocks4: filters.minHealthSocks4 ?? 0,
    minHealthSocks5: filters.minHealthSocks5 ?? 0,
    maxTimeout: filters.maxTimeout ?? 0,
    maxRetries: filters.maxRetries ?? 0,
    countries: [...filters.countries],
    types: [...filters.types],
    anonymityLevels: [...filters.anonymityLevels],
    reputationLabels: [...filters.reputationLabels],
    tagIds: [...filters.tagIds],
  }, { emitEvent: false });
}

export function buildFiltersFromFormValue(formValue: ProxyListFilterFormValues): ProxyListAppliedFilters {
  const protocols: string[] = [];
  if (formValue.http) {
    protocols.push('http');
  }
  if (formValue.https) {
    protocols.push('https');
  }
  if (formValue.socks4) {
    protocols.push('socks4');
  }
  if (formValue.socks5) {
    protocols.push('socks5');
  }

  return {
    states: normalizeProxyStateFilter(formValue.states),
    status: formValue.proxyStatus ?? 'all',
    protocols,
    minHealthOverall: normalizePercentage(formValue.minHealthOverall),
    minHealthHttp: normalizePercentage(formValue.minHealthHttp),
    minHealthHttps: normalizePercentage(formValue.minHealthHttps),
    minHealthSocks4: normalizePercentage(formValue.minHealthSocks4),
    minHealthSocks5: normalizePercentage(formValue.minHealthSocks5),
    maxTimeout: normalizeNumber(formValue.maxTimeout),
    maxRetries: normalizeNumber(formValue.maxRetries),
    countries: normalizeSelection(formValue.countries),
    types: normalizeSelection(formValue.types),
    anonymityLevels: normalizeSelection(formValue.anonymityLevels),
    reputationLabels: normalizeSelection(formValue.reputationLabels),
    tagIds: normalizeIdSelection(formValue.tagIds),
  };
}

export function buildProxyListFilterPayload(filters: ProxyListAppliedFilters): ProxyListFilters | undefined {
  const payload: ProxyListFilters = {};
  const states = normalizeProxyStateFilter(filters.states);
  if (states.length > 0) {
    payload.states = states;
  }

  if (filters.status !== 'all') {
    payload.status = filters.status;
  }
  if (filters.protocols.length > 0) {
    payload.protocols = filters.protocols;
  }
  if (filters.minHealthOverall > 0) {
    payload.minHealthOverall = filters.minHealthOverall;
  }
  if (filters.minHealthHttp > 0) {
    payload.minHealthHttp = filters.minHealthHttp;
  }
  if (filters.minHealthHttps > 0) {
    payload.minHealthHttps = filters.minHealthHttps;
  }
  if (filters.minHealthSocks4 > 0) {
    payload.minHealthSocks4 = filters.minHealthSocks4;
  }
  if (filters.minHealthSocks5 > 0) {
    payload.minHealthSocks5 = filters.minHealthSocks5;
  }
  if (filters.countries.length > 0) {
    payload.countries = filters.countries;
  }
  if (filters.types.length > 0) {
    payload.types = filters.types;
  }
  if (filters.anonymityLevels.length > 0) {
    payload.anonymityLevels = filters.anonymityLevels;
  }
  if (filters.maxTimeout > 0) {
    payload.maxTimeout = filters.maxTimeout;
  }
  if (filters.maxRetries > 0) {
    payload.maxRetries = filters.maxRetries;
  }
  if (filters.reputationLabels.length > 0) {
    payload.reputationLabels = filters.reputationLabels;
  }
  if (filters.tagIds.length > 0) {
    payload.tagIds = filters.tagIds;
  }

  return Object.keys(payload).length > 0 ? payload : undefined;
}

export function normalizeSelection(values: string[] | null | undefined): string[] {
  if (!values || values.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const value of values) {
    const trimmed = `${value}`.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function normalizeIdSelection(values: number[] | null | undefined): number[] {
  if (!values || values.length === 0) {
    return [];
  }
  const seen = new Set<number>();
  const normalized: number[] = [];
  for (const value of values) {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
      continue;
    }
    seen.add(id);
    normalized.push(id);
  }
  return normalized;
}

export function normalizePercentage(value: number | string | null | undefined): number {
  return Math.min(100, normalizeNumber(value));
}

export function buildBulkProxyFilters(formValue: ProxyListFilterFormValues, filtersEnabled: boolean): ProxyListFilterFormValues & {filter: boolean} {
  const reputationSelection = filtersEnabled ? normalizeSelection(formValue.reputationLabels) : [];
  return {
    filter: filtersEnabled,
    states: filtersEnabled ? normalizeProxyStateFilter(formValue.states) : [],
    http: filtersEnabled ? Boolean(formValue.http) : false,
    https: filtersEnabled ? Boolean(formValue.https) : false,
    socks4: filtersEnabled ? Boolean(formValue.socks4) : false,
    socks5: filtersEnabled ? Boolean(formValue.socks5) : false,
    minHealthOverall: filtersEnabled ? normalizePercentage(formValue.minHealthOverall) : 0,
    minHealthHttp: filtersEnabled ? normalizePercentage(formValue.minHealthHttp) : 0,
    minHealthHttps: filtersEnabled ? normalizePercentage(formValue.minHealthHttps) : 0,
    minHealthSocks4: filtersEnabled ? normalizePercentage(formValue.minHealthSocks4) : 0,
    minHealthSocks5: filtersEnabled ? normalizePercentage(formValue.minHealthSocks5) : 0,
    maxRetries: filtersEnabled ? normalizeNumber(formValue.maxRetries) : 0,
    maxTimeout: filtersEnabled ? normalizeNumber(formValue.maxTimeout) : 0,
    countries: filtersEnabled ? normalizeSelection(formValue.countries) : [],
    types: filtersEnabled ? normalizeSelection(formValue.types) : [],
    anonymityLevels: filtersEnabled ? normalizeSelection(formValue.anonymityLevels) : [],
    proxyStatus: filtersEnabled ? (formValue.proxyStatus ?? 'all') : 'all',
    reputationLabels: reputationSelection,
    tagIds: filtersEnabled ? normalizeIdSelection(formValue.tagIds) : [],
  };
}

type ProxyFilterControls = {
  [Key in keyof ProxyListFilterFormValues]: [ProxyListFilterFormValues[Key]];
};

export function createProxyFilterControls(values: ProxyListFilterFormValues): ProxyFilterControls {
  const keys = Object.keys(createDefaultProxyFilterValues()) as Array<keyof ProxyListFilterFormValues>;
  const entries = keys.map(key => {
    const value = values[key];
    return [key, [Array.isArray(value) ? [...value] : value]];
  });
  return Object.fromEntries(entries) as ProxyFilterControls;
}
