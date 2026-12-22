import {Component, computed, forwardRef, input, signal} from '@angular/core';
import {ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR} from '@angular/forms';
import {HlmInput} from '@spartan-ng/helm/input';
import {SelectComponent} from '../ui/select.component';

/** How the API stores intervals. */
export interface Duration {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/** 30 days, 23 hours, 59 minutes and 59 seconds: the most the four stored parts can hold. */
export const MAX_DURATION_SECONDS = 31 * 86_400 - 1;

/** Largest first, so the first unit that divides an interval is the best one to show it in. */
const UNITS = [
  {name: 'day', seconds: 86_400},
  {name: 'hour', seconds: 3600},
  {name: 'minute', seconds: 60},
  {name: 'second', seconds: 1},
];

export function durationToSeconds(duration: Partial<Duration> | null | undefined): number {
  const part = (value: number | undefined) => Number(value) || 0;
  return part(duration?.days) * 86_400 + part(duration?.hours) * 3600
    + part(duration?.minutes) * 60 + part(duration?.seconds);
}

export function secondsToDuration(total: number): Duration {
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor(total / 3600) % 24,
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60,
  };
}

/** An interval as one number and one unit, such as "30 minutes". Reads and writes a Duration. */
@Component({
  selector: 'app-duration-input',
  imports: [FormsModule, HlmInput, SelectComponent],
  providers: [{provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DurationInputComponent), multi: true}],
  host: {class: 'duration-input', role: 'group', '[attr.aria-labelledby]': 'labelledBy()'},
  template: `
    <input
      hlmInput
      type="number"
      inputmode="numeric"
      step="1"
      [min]="minSeconds() > 0 ? 1 : 0"
      [max]="maxAmount()"
      [id]="inputId()"
      aria-label="Amount"
      [ngModel]="amount()"
      [disabled]="disabled()"
      (ngModelChange)="amount.set($event); emit()"
      (blur)="commit()"
    />
    <app-select
      class="duration-input__unit"
      [inputId]="inputId() + '-unit'"
      [options]="units()"
      optionLabel="label"
      optionValue="seconds"
      [ngModel]="unit()"
      [disabled]="disabled()"
      (ngModelChange)="changeUnit($event)"
    />
  `,
})
export class DurationInputComponent implements ControlValueAccessor {
  readonly inputId = input.required<string>();
  readonly labelledBy = input<string>();
  readonly minSeconds = input(0);

  protected readonly amount = signal<number | null>(0);
  protected readonly units = computed(() =>
    UNITS.map(({name, seconds}) => ({label: this.amount() === 1 ? name : name + 's', seconds})));
  protected readonly unit = signal(60);
  protected readonly disabled = signal(false);
  protected readonly maxAmount = computed(() => Math.floor(MAX_DURATION_SECONDS / this.unit()));

  /** The interval the form holds, so focusing and leaving the field does not mark the form dirty. */
  private stored = 0;
  private onChange: (value: Duration) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  writeValue(value: Duration | null): void {
    const total = durationToSeconds(value);
    // Zero divides by every unit and reads best in minutes.
    const unit = total ? UNITS.find(candidate => total % candidate.seconds === 0)!.seconds : 60;
    this.stored = total;
    this.unit.set(unit);
    this.amount.set(total / unit);
  }

  registerOnChange(onChange: (value: Duration) => void): void { this.onChange = onChange; }
  registerOnTouched(onTouched: () => void): void { this.onTouched = onTouched; }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); }

  /** Keeps the number, so "2 hours" becomes "2 days", as far as the limit allows. */
  protected changeUnit(unit: number): void {
    this.unit.set(unit);
    this.amount.update(amount => Math.min(Number(amount) || 0, this.maxAmount()));
    this.commit();
  }

  protected emit(): void {
    const total = this.seconds();
    if (total !== this.stored) {
      this.stored = total;
      this.onChange(secondsToDuration(total));
    }
  }

  /** Shows the value that is stored, for example after typing more than the limit. */
  protected commit(): void {
    // An untouched value stays as it is, even one outside the limits.
    if (Number(this.amount()) * this.unit() !== this.stored) {
      this.emit();
    }
    if (this.stored % this.unit() === 0) {
      this.amount.set(this.stored / this.unit());
    } else {
      this.writeValue(secondsToDuration(this.stored));
    }
    this.onTouched();
  }

  private seconds(): number {
    const amount = Math.min(this.maxAmount(), Math.max(0, Math.round(Number(this.amount()) || 0)));
    return Math.max(this.minSeconds(), amount * this.unit());
  }
}
