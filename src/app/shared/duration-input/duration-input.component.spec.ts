import {Component} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {By} from '@angular/platform-browser';
import {SelectComponent} from '../ui/select.component';
import {Duration, DurationInputComponent, durationToSeconds, MAX_DURATION_SECONDS, secondsToDuration} from './duration-input.component';

@Component({
  imports: [DurationInputComponent, ReactiveFormsModule],
  template: `<app-duration-input inputId="interval" [minSeconds]="60" [formControl]="control" />`,
})
class HostComponent {
  readonly control = new FormControl<Duration>({days: 0, hours: 1, minutes: 30, seconds: 0}, {nonNullable: true});
}

describe('DurationInputComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let input: HTMLInputElement;

  const unit = () => fixture.debugElement.query(By.directive(SelectComponent));

  async function type(value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
    input = fixture.nativeElement.querySelector('input');
  });

  it('converts between seconds and the stored parts', () => {
    for (const seconds of [0, 59, 5400, 93_784, MAX_DURATION_SECONDS]) {
      expect(durationToSeconds(secondsToDuration(seconds))).toBe(seconds);
    }
    expect(secondsToDuration(MAX_DURATION_SECONDS)).toEqual({days: 30, hours: 23, minutes: 59, seconds: 59});
    expect(durationToSeconds(null)).toBe(0);
  });

  it('shows the interval in the largest unit that keeps it a whole number', async () => {
    expect(input.value).toBe('90');
    expect(unit().nativeElement.textContent).toContain('minutes');

    host.control.setValue({days: 2, hours: 0, minutes: 0, seconds: 0});
    await fixture.whenStable();
    expect(input.value).toBe('2');
    expect(unit().nativeElement.textContent).toContain('days');

    host.control.setValue({days: 1, hours: 0, minutes: 0, seconds: 0});
    await fixture.whenStable();
    expect(unit().nativeElement.textContent.trim()).toBe('day');
  });

  it('stores the typed number in the chosen unit', async () => {
    await type('45');
    expect(host.control.value).toEqual({days: 0, hours: 0, minutes: 45, seconds: 0});

    unit().triggerEventHandler('ngModelChange', 3600);
    await fixture.whenStable();
    expect(host.control.value).toEqual({days: 1, hours: 21, minutes: 0, seconds: 0});
    expect(input.value).toBe('45');

    // 45 days is more than the field can store.
    unit().triggerEventHandler('ngModelChange', 86_400);
    await fixture.whenStable();
    expect(host.control.value).toEqual({days: 30, hours: 0, minutes: 0, seconds: 0});
    expect(input.value).toBe('30');
  });

  it('stores whole units when more is typed than fits', async () => {
    host.control.setValue({days: 2, hours: 0, minutes: 0, seconds: 0});
    await fixture.whenStable();
    await type('45');
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(host.control.value).toEqual({days: 30, hours: 0, minutes: 0, seconds: 0});
    expect(input.value).toBe('30');
    expect(unit().nativeElement.textContent).toContain('days');
  });

  it('keeps the interval inside its limits and shows what it stored', async () => {
    await type('0');
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(host.control.value).toEqual({days: 0, hours: 0, minutes: 1, seconds: 0});
    expect(input.value).toBe('1');
  });

  it('does not mark the form dirty when the field is only visited', async () => {
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(host.control.touched).toBeTrue();
    expect(host.control.dirty).toBeFalse();

    host.control.setValue({days: 0, hours: 0, minutes: 0, seconds: 30});
    await fixture.whenStable();
    input.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(host.control.dirty).toBeFalse();
    expect(host.control.value.seconds).toBe(30);
  });
});
