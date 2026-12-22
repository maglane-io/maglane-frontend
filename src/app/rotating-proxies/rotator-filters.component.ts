import {afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, untracked} from '@angular/core';
import {ReactiveFormsModule} from '@angular/forms';
import {HlmInput} from '@spartan-ng/helm/input';
import {SelectComponent} from '../shared/ui/select.component';
import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatorFilters} from '../models/RotatingProxy';
import {FilterForm, locationRow, matchSpelling, QualityForm, reputationChoices, withSavedValues} from './rotator-filters';

/** Every rule that decides which proxies a rotating proxy uses. An empty field allows any value. */
@Component({
  selector: 'app-rotator-filters',
  imports: [ReactiveFormsModule, HlmInput, SelectComponent],
  templateUrl: './rotator-filters.component.html',
  styleUrl: './rotator-filters.component.scss',
})
export class RotatorFiltersComponent {
  readonly form = input.required<FilterForm>();
  /** Uptime and reputation. Left out when editing, because the API cannot change them later. */
  readonly quality = input<QualityForm>();
  readonly options = input<ProxyFilterOptions>();
  /** The filters the form started with. */
  readonly saved = input<RotatorFilters | null>();
  readonly idPrefix = input('create-');

  readonly choices = computed(() => withSavedValues(this.options(), this.saved()));
  readonly reputations = reputationChoices;
  readonly comparisons = [
    {label: 'At least', value: 'min'},
    {label: 'At most', value: 'max'},
  ];
  readonly loginChoices = [
    {label: 'Any', value: 'any'},
    {label: 'With login', value: 'required'},
    {label: 'Without login', value: 'none'},
  ];

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  constructor() {
    // The options can arrive after the form was opened.
    effect(() => {
      const form = this.form(), choices = this.choices();
      untracked(() => matchSpelling(form, choices));
    });
  }

  addArea(): void {
    this.form().controls.areas.push(locationRow());
    this.form().markAsDirty();
    this.focusAfterRender('.area:last-of-type input');
  }

  removeArea(index: number): void {
    this.form().controls.areas.removeAt(index);
    this.form().markAsDirty();
    this.focusAfterRender('.area-add');
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(selector)?.focus(), {injector: this.injector});
  }

  toggleReputation(control: QualityForm['controls']['reputationLabels'], value: string): void {
    control.setValue(control.value.includes(value) ? control.value.filter(item => item !== value) : [...control.value, value]);
    control.markAsDirty();
  }
}
