import {DecimalPipe} from '@angular/common';
import {Component, computed, input} from '@angular/core';

/** "412 of 1.000" above a bar of the same share. */
@Component({
  selector: 'app-plugin-usage',
  imports: [DecimalPipe],
  template: `
    <span><strong>{{ value() | number }}</strong> of {{ limit() | number }}</span>
    <div
      class="usage__meter"
      role="meter"
      [attr.aria-label]="label()"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="percent()"
    ><span [style.width.%]="percent()"></span></div>
  `,
  styleUrl: './plugin-usage.component.scss',
})
export class PluginUsageComponent {
  readonly value = input.required<number>();
  readonly limit = input.required<number>();
  readonly label = input.required<string>();
  protected readonly percent = computed(() =>
    Math.max(0, Math.min(100, Math.round(this.value() / this.limit() * 100))));
}
