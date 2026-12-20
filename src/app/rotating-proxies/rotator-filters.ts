import {AbstractControl, FormArray, FormControl, FormGroup, Validators} from '@angular/forms';
import {RotatorFilters, RotatorLocation} from '../models/RotatingProxy';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';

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

export function filterSummary(f: RotatorFilters = {}, options?: ProxyFilterOptions) {
  const rows: {label: string; value: string}[] = [];
  const display = (name: string, values?: string[]) =>
    values?.find(item => item.toLowerCase() === name.toLowerCase()) ?? name;
  if (f.locations?.length) rows.push({label: 'Locations', value: f.locations.map(location =>
    [location.city, location.region, display(location.country, options?.countries)].filter(Boolean).join(', ')).join(' or ')});
  if (f.isps?.length) rows.push({label: 'ISP contains', value: f.isps.join(' or ')});
  if (f.tag_ids?.length) rows.push({label: 'Required tags', value: f.tag_ids.map(id =>
    options?.tags?.find(tag => tag.id === id)?.name ?? 'Tag #' + id).join(' + ')});
  if (f.types?.length) rows.push({label: 'Proxy type', value: f.types.map(type => display(type, options?.types)).join(', ')});
  if (f.anonymity_levels?.length) rows.push({label: 'Anonymity', value: f.anonymity_levels.join(', ')});
  if (f.ports?.length) rows.push({label: 'Upstream ports', value: f.ports.join(', ')});
  if (f.has_auth != null) rows.push({label: 'Upstream credentials', value: f.has_auth ? 'Required' : 'None'});
  if (f.max_response_time_ms != null) rows.push({label: 'Response time', value: '≤ ' + f.max_response_time_ms + ' ms'});
  if (f.max_check_age_minutes != null) rows.push({label: 'Check age', value: '≤ ' + f.max_check_age_minutes + ' min'});
  if (f.min_reputation_score != null) rows.push({label: 'Reputation score', value: '≥ ' + f.min_reputation_score});
  return rows;
}

// Keep saved options selectable even if the matching inventory is now empty.
export function editFilters(f: RotatorFilters = {}, options?: ProxyFilterOptions) {
  const form = createFilterForm();
  const countries: string[] = [];
  for (const location of f.locations ?? []) {
    if (location.city || location.region) {
      const row = locationRow();
      row.patchValue(location);
      form.controls.areas.push(row);
    } else {
      countries.push(location.country);
    }
  }
  const match = (values: string[], choices: string[] = []) => values.map(value =>
    choices.find(choice => choice.toLowerCase() === value.toLowerCase()) ?? value);
  const types = match(f.types ?? [], options?.types);
  const whole = match(countries, options?.countries);
  const tags = [...(options?.tags ?? [])];
  for (const id of f.tag_ids ?? []) {
    if (!tags.some(tag => tag.id === id)) tags.push({id, name: 'Tag #' + id, color: '#64748B'});
  }
  form.patchValue({
    countries: whole, types, tagIDs: f.tag_ids ?? [], ports: f.ports?.join(', ') ?? '',
    isps: f.isps?.map(isp => isp.replace(/[\\,]/g, '\\$&')).join(', ') ?? '',
    anonymity: match(f.anonymity_levels ?? [], anonymityChoices),
    auth: f.has_auth == null ? 'any' : f.has_auth ? 'required' : 'none',
    maxResponse: f.max_response_time_ms ?? null, maxAge: f.max_check_age_minutes ?? null,
    minScore: f.min_reputation_score ?? null,
  });
  return {form, options: {
    tags, countries: [...new Set([...(options?.countries ?? []), ...whole])],
    types: [...new Set([...(options?.types ?? []), ...types])],
    anonymityLevels: [...new Set([...anonymityChoices, ...form.controls.anonymity.value])],
  }};
}

export const anonymityChoices = ['Elite', 'Anonymous', 'Transparent'];
