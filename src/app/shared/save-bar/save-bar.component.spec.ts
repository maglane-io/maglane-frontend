import {Component, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {SaveBarComponent} from './save-bar.component';

@Component({
  imports: [SaveBarComponent, ReactiveFormsModule],
  template: `
    <main id="main-content" tabindex="-1">
      <form [formGroup]="form" (ngSubmit)="submits.set(submits() + 1)">
        <input id="first" formControlName="first" />
        <details><summary>More</summary><input id="second" formControlName="second" /></details>
        <app-save-bar [dirty]="dirty()" [invalid]="invalid()" [saving]="saving()" (discard)="discards.set(discards() + 1)" />
      </form>
    </main>
  `,
})
class HostComponent {
  readonly form = new FormGroup({
    first: new FormControl('ok'),
    second: new FormControl('', Validators.required),
  });
  readonly dirty = signal(false);
  readonly invalid = signal(false);
  readonly saving = signal(false);
  readonly submits = signal(0);
  readonly discards = signal(0);
}

describe('SaveBarComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('app-save-bar button')) as HTMLButtonElement[];

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('only shows while there are changes, and saves or discards them', async () => {
    expect(buttons()).toEqual([]);

    host.dirty.set(true);
    await fixture.whenStable();
    const [discard, save] = buttons();
    save.click();
    expect(host.submits()).toBe(1);
    discard.click();
    expect(host.discards()).toBe(1);
  });

  it('takes the user to the first invalid field instead of submitting, even in a closed section', async () => {
    host.dirty.set(true);
    host.invalid.set(true);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Fix the marked fields to save.');
    buttons()[1].click();
    expect(host.submits()).toBe(0);
    expect(fixture.nativeElement.querySelector('details').open).toBeTrue();
    expect(document.activeElement?.id).toBe('second');
  });

  it('cannot be used twice while saving', async () => {
    host.dirty.set(true);
    host.saving.set(true);
    await fixture.whenStable();
    expect(buttons().every(button => button.disabled)).toBeTrue();
    expect(buttons()[1].textContent).toContain('Saving…');
  });

  it('moves focus to the page when the bar goes away under the user', async () => {
    host.dirty.set(true);
    await fixture.whenStable();
    buttons()[0].focus();
    host.dirty.set(false);
    await fixture.whenStable();
    expect(document.activeElement?.id).toBe('main-content');
  });

  it('leaves focus alone when the user is somewhere else', async () => {
    host.dirty.set(true);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('#first').focus();
    host.dirty.set(false);
    await fixture.whenStable();
    expect(document.activeElement?.id).toBe('first');
  });
});
