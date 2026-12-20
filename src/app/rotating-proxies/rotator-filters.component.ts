import {Component, input} from '@angular/core';
import {ReactiveFormsModule} from '@angular/forms';
import {HlmInput} from '@spartan-ng/helm/input';
import {SelectComponent} from '../shared/ui/select.component';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {anonymityChoices, FilterForm, filterSummary, locationRow, readFilters} from './rotator-filters';

@Component({
  selector: 'app-rotator-filters',
  imports: [ReactiveFormsModule, HlmInput, SelectComponent],
  templateUrl: './rotator-filters.component.html',
  styleUrl: './rotator-filters.component.scss',
})
export class RotatorFiltersComponent {
  readonly form = input.required<FilterForm>();
  readonly options = input<ProxyFilterOptions>();
  readonly authOptions = [
    {label: 'Any', value: 'any'},
    {label: 'With credentials', value: 'required'},
    {label: 'Without credentials', value: 'none'},
  ];
  readonly anonymity = anonymityChoices;
  readonly editing = input(false);
  readonly limits = [
    {key: 'maxResponse', label: 'Max response time (ms)', min: 1, max: 65535},
    {key: 'maxAge', label: 'Max check age (minutes)', min: 1, max: 525600},
    {key: 'minScore', label: 'Min reputation score', min: 0, max: 100},
  ] as const;

  summary() {
    return filterSummary(readFilters(this.form()), this.options());
  }

  addArea() {
    this.form().controls.areas.push(locationRow());
  }

  clear() {
    this.form().controls.areas.clear();
    this.form().reset();
  }
}
