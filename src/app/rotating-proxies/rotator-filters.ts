import {AbstractControl, FormArray, FormControl, FormGroup, Validators} from '@angular/forms';
import {CreateRotatingProxy, RotatingProxy, RotatorFilters, RotatorLocation} from '../models/RotatingProxy';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';

export const anonymityChoices = ['Elite', 'Anonymous', 'Transparent'];

export const reputationChoices = [
  {label: 'Good', value: 'good'},
  {label: 'Neutral', value: 'neutral'},
  {label: 'Poor', value: 'poor'},
];

function list(text: string): string[] {
  return text.trim() ? text.split(',').map(value => value.trim()) : [];
}

// Network organization names can contain commas. Keep a literal comma
// escaped when loading and saving filters created through the API.
function ispList(text: string): string[] {
  if (!text.trim()) return [];
  const names = [''];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ',') {
      names.push('');
    } else {
      if (text[i] === '\\' && [',', '\\'].includes(text[i + 1])) i++;
      names[names.length - 1] += text[i];
    }
  }
  return names.map(name => name.trim());
}

function limit(min: number, max: number) {
  return new FormControl<number | null>(null, [
    Validators.min(min), Validators.max(max), Validators.pattern(/^\d+$/),
  ]);
}

export function locationRow() {
  return new FormGroup({
    country: new FormControl('', {nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(128)]}),
    region: new FormControl('', {nonNullable: true, validators: Validators.maxLength(128)}),
    city: new FormControl('', {nonNullable: true, validators: Validators.maxLength(128)}),
  }, {validators: group => group.value.city.trim() || group.value.region.trim() ? null : {missingArea: true}});
}

function validPorts(control: AbstractControl) {
  const values = list(control.value);
  return values.length <= 128 && values.every(value => /^\d+$/.test(value) && +value >= 1 && +value <= 65535)
    ? null : {ports: true};
}

function validISPs(control: AbstractControl) {
  const values = ispList(control.value);
  return values.length <= 32 && values.every(value => value.length > 0 && value.length <= 128)
    ? null : {isps: true};
}

export function createFilterForm() {
  return new FormGroup({
    countries: new FormControl<string[]>([], {nonNullable: true}),
    areas: new FormArray<ReturnType<typeof locationRow>>([]),
    isps: new FormControl('', {nonNullable: true, validators: validISPs}),
    tagIDs: new FormControl<number[]>([], {nonNullable: true, validators: Validators.maxLength(64)}),
    types: new FormControl<string[]>([], {nonNullable: true}),
    anonymity: new FormControl<string[]>([], {nonNullable: true}),
    ports: new FormControl('', {nonNullable: true, validators: validPorts}),
    auth: new FormControl<'any' | 'required' | 'none'>('any', {nonNullable: true}),
    maxResponse: limit(1, 65535),
    maxAge: limit(1, 525600),
    minScore: limit(0, 100),
  }, {validators: group => group.value.countries.length + group.value.areas.length > 256 ? {tooManyLocations: true} : null});
}

export type FilterForm = ReturnType<typeof createFilterForm>;

export function readFilters(form: FilterForm): RotatorFilters {
  const v = form.getRawValue();
  const filters: RotatorFilters = {};
  const locations: RotatorLocation[] = v.countries.map(country => ({country}));
  for (const area of v.areas) {
    const location: RotatorLocation = {country: area.country.trim()};
    if (area.region.trim()) location.region = area.region.trim();
    if (area.city.trim()) location.city = area.city.trim();
    locations.push(location);
  }
  if (locations.length) filters.locations = locations;
  if (v.isps.trim()) filters.isps = ispList(v.isps);
  if (v.tagIDs.length) filters.tag_ids = v.tagIDs;
  if (v.types.length) filters.types = v.types;
  if (v.anonymity.length) filters.anonymity_levels = v.anonymity;
  if (v.ports.trim()) filters.ports = list(v.ports).map(Number);
  if (v.auth !== 'any') filters.has_auth = v.auth === 'required';
  if (v.maxResponse !== null) filters.max_response_time_ms = v.maxResponse;
  if (v.maxAge !== null) filters.max_check_age_minutes = v.maxAge;
  if (v.minScore !== null) filters.min_reputation_score = v.minScore;
  return filters;
}

/** What narrows the proxies of a rotating proxy: the filter object plus the two limits stored beside it. */
export type ProxyLimits = Pick<RotatingProxy, 'filters' | 'uptime_filter_type' | 'uptime_percentage' | 'reputation_labels'>;

/** Short, self-explanatory phrases such as "Germany" or "Uptime ≥ 90%". Lists stop after `limit` values. */
export function describeLimits(limits: ProxyLimits, options?: ProxyFilterOptions, limit = Infinity): string[] {
  const f = limits.filters ?? {};
  const parts: string[] = [];
  const display = (name: string, values?: string[]) =>
    values?.find(item => item.toLowerCase() === name.toLowerCase()) ?? name;
  const some = (values: (string | number)[], separator = ', ') =>
    values.slice(0, limit).join(separator) + (values.length > limit ? ` +${values.length - limit}` : '');
  // The API stores place names in lower case.
  const place = (name?: string) => name?.replace(/(^|[\s-])\p{L}/gu, start => start.toUpperCase());
  const number = (value: number) => value.toLocaleString('de-DE');
  if (f.locations?.length) parts.push(some(f.locations.map(location =>
    [place(location.city), place(location.region), display(location.country, options?.countries)].filter(Boolean).join(', ')), ' or '));
  if (f.types?.length) parts.push(some(f.types.map(type => display(type, options?.types)), ' or '));
  if (f.isps?.length) parts.push('ISP ' + some(f.isps, ' or '));
  if (f.tag_ids?.length) parts.push('Tagged ' + some(f.tag_ids.map(id =>
    options?.tags?.find(tag => tag.id === id)?.name ?? 'Tag #' + id), ' + '));
  if (f.anonymity_levels?.length) parts.push(some(f.anonymity_levels.map(level => display(level, anonymityChoices)), ' or '));
  if (f.ports?.length) parts.push((f.ports.length === 1 ? 'Port ' : 'Ports ') + some(f.ports));
  if (f.has_auth != null) parts.push(f.has_auth ? 'With login' : 'Without login');
  if (limits.uptime_percentage != null) {
    parts.push(`Uptime ${limits.uptime_filter_type === 'max' ? '≤' : '≥'} ${number(limits.uptime_percentage)}%`);
  }
  const reputations = reputationChoices.filter(choice => limits.reputation_labels?.includes(choice.value));
  if (reputations.length && reputations.length < reputationChoices.length) {
    parts.push(reputations.map(choice => choice.label).join(' or ') + ' reputation');
  }
  if (f.min_reputation_score != null) parts.push('Score ≥ ' + f.min_reputation_score);
  if (f.max_response_time_ms != null) parts.push(`≤ ${number(f.max_response_time_ms)} ms`);
  if (f.max_check_age_minutes != null) parts.push(`Checked ≤ ${number(f.max_check_age_minutes)} min ago`);
  return parts;
}

/** Uptime and reputation: part of the same choice for users, separate fields for the API. */
export function createQualityForm(limits: ProxyLimits = {reputation_labels: reputationChoices.map(choice => choice.value)}) {
  return new FormGroup({
    uptimeFilterType: new FormControl<'min' | 'max'>(limits.uptime_filter_type === 'max' ? 'max' : 'min', {nonNullable: true}),
    uptimePercentage: new FormControl<number | null>(limits.uptime_percentage ?? null, [Validators.min(0), Validators.max(100)]),
    reputationLabels: new FormControl<string[]>(limits.reputation_labels ?? [], {nonNullable: true}),
  });
}

export type QualityForm = ReturnType<typeof createQualityForm>;

export function readQuality(form: QualityForm): Pick<CreateRotatingProxy, 'uptime_filter_type' | 'uptime_percentage' | 'reputation_labels'> {
  const {uptimeFilterType, uptimePercentage, reputationLabels} = form.getRawValue();
  return {
    ...(uptimePercentage !== null && {
      uptime_filter_type: uptimeFilterType,
      uptime_percentage: Math.round(uptimePercentage * 10) / 10,
    }),
    ...(reputationLabels.length && {
      reputation_labels: reputationChoices.map(choice => choice.value).filter(value => reputationLabels.includes(value)),
    }),
  };
}

/** Adds the saved values that the inventory no longer offers, so that they stay selectable. */
export function withSavedValues(options?: ProxyFilterOptions, saved?: RotatorFilters | null) {
  const add = (choices: string[] = [], values: string[] = []) =>
    [...choices, ...values.filter(value => !choices.some(choice => sameName(choice, value)))];
  const tags = options?.tags ?? [];
  return {
    countries: add(options?.countries, saved?.locations?.filter(isCountry).map(location => location.country)),
    types: add(options?.types, saved?.types),
    anonymityLevels: add(anonymityChoices, saved?.anonymity_levels),
    tags: [
      ...tags,
      ...(saved?.tag_ids ?? []).filter(id => !tags.some(tag => tag.id === id)).map(id => ({id, name: 'Tag #' + id, color: '#64748B'})),
    ],
  };
}

/** The API stores names in lower case, but a select only recognises them spelled like its options. */
export function matchSpelling(form: FilterForm, options: ReturnType<typeof withSavedValues>): void {
  const match = (control: FormControl<string[]>, choices: string[]) =>
    control.setValue(control.value.map(value => choices.find(choice => sameName(choice, value)) ?? value));
  match(form.controls.countries, options.countries);
  match(form.controls.types, options.types);
  match(form.controls.anonymity, options.anonymityLevels);
}

export function editFilters(f: RotatorFilters = {}): FilterForm {
  const form = createFilterForm();
  const locations = f.locations ?? [];
  for (const location of locations.filter(location => !isCountry(location))) {
    const row = locationRow();
    row.patchValue(location);
    form.controls.areas.push(row);
  }
  form.patchValue({
    countries: locations.filter(isCountry).map(location => location.country),
    types: f.types ?? [], tagIDs: f.tag_ids ?? [], ports: f.ports?.join(', ') ?? '',
    isps: f.isps?.map(isp => isp.replace(/[\\,]/g, '\\$&')).join(', ') ?? '',
    anonymity: f.anonymity_levels ?? [],
    auth: f.has_auth == null ? 'any' : f.has_auth ? 'required' : 'none',
    maxResponse: f.max_response_time_ms ?? null, maxAge: f.max_check_age_minutes ?? null,
    minScore: f.min_reputation_score ?? null,
  });
  return form;
}

function isCountry(location: RotatorLocation): boolean {
  return !location.city && !location.region;
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
