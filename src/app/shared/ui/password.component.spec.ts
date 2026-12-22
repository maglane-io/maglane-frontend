import {Component, signal} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {PasswordComponent} from './password.component';

@Component({
  imports: [PasswordComponent],
  template: `<app-password inputId="secret" [invalid]="invalid()" [describedBy]="invalid() ? 'secretError' : null" />`,
})
class HostComponent {
  readonly invalid = signal(false);
}

describe('PasswordComponent', () => {
  it('connects its input to the error message', async () => {
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();

    fixture.componentInstance.invalid.set(true);
    await fixture.whenStable();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('secretError');
  });
});
