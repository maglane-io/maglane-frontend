import {Component, effect, ElementRef, inject, input, output} from '@angular/core';
import {HlmButton} from '@spartan-ng/helm/button';

/**
 * Save and discard for one settings form. It only shows while there is something to save.
 * Place it last inside the page's <form (ngSubmit)>: Save submits that form.
 */
@Component({
  selector: 'app-save-bar',
  imports: [HlmButton],
  template: `
    <div class="save-bar-region" aria-live="polite">
      @if (dirty()) {
        <div class="save-bar">
          <p class="save-bar__message" [class.is-invalid]="invalid()">
            {{ invalid() ? invalidMessage() : message() }}
          </p>
          <div class="save-bar__actions">
            <button type="button" hlmBtn variant="ghost" [disabled]="saving()" (click)="discard.emit()">Discard</button>
            <button type="submit" hlmBtn class="save-button" [disabled]="saving()" (click)="onSave($event)">
              {{ saving() ? 'Saving…' : 'Save changes' }}
            </button>
          </div>
        </div>
      }
    </div>
  `,
})
export class SaveBarComponent {
  readonly dirty = input.required<boolean>();
  readonly invalid = input(false);
  readonly saving = input(false);
  readonly message = input('You have unsaved changes.');
  readonly invalidMessage = input('Fix the marked fields to save.');
  readonly discard = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // The bar removes itself after Save and Discard. Move focus to the page instead of losing it.
    let hadFocus = false;
    effect(onCleanup => {
      if (!this.dirty()) {
        if (hadFocus) {
          document.getElementById('main-content')?.focus({preventScroll: true});
        }
        hadFocus = false;
        return;
      }
      const track = (event: FocusEvent) => {
        hadFocus = this.host.nativeElement.contains(event.target as Node);
      };
      document.addEventListener('focusin', track);
      onCleanup(() => document.removeEventListener('focusin', track));
    });
  }

  /** An invalid form is not submitted. Save shows the first field to fix, also inside a closed <details>. */
  protected onSave(event: Event): void {
    if (!this.invalid()) {
      return;
    }
    event.preventDefault();
    const field = this.host.nativeElement.closest('form')?.querySelector<HTMLElement>(
      ':is(input, textarea, select).ng-invalid, [formControlName].ng-invalid, [aria-invalid="true"], [data-invalid]',
    );
    const target = field?.matches('input, textarea, select')
      ? field
      : field?.querySelector<HTMLElement>('input, button, textarea, select') ?? field;
    for (let section = target?.closest('details'); section; section = section.parentElement?.closest('details')) {
      section.open = true;
    }
    target?.scrollIntoView({block: 'center'});
    target?.focus({preventScroll: true});
  }
}
