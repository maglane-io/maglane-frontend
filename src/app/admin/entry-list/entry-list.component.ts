import {afterNextRender, Component, computed, ElementRef, inject, Injector, input, viewChild} from '@angular/core';
import {FormArray, FormControl, ReactiveFormsModule} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {VisibleRowsDirective} from '../../shared/visible-rows.directive';
import {countProblems, EntryProblems} from './entry-problems';

/** An editable list of URLs or hostnames: one field per entry, and one below to add another. */
@Component({
  selector: 'app-entry-list',
  imports: [HlmButton, HlmInput, ReactiveFormsModule, VisibleRowsDirective],
  templateUrl: './entry-list.component.html',
  styleUrl: './entry-list.component.scss',
  host: {
    '(document:pointerdown)': 'pressed = $event.target',
    '(document:pointerup)': 'released()',
    '(document:pointercancel)': 'pressed = null',
  },
})
export class EntryListComponent {
  readonly entries = input.required<FormArray<FormControl<string>>>();
  readonly problems = input.required<EntryProblems>();
  readonly idPrefix = input.required<string>();
  /** What one entry is, such as "source". */
  readonly noun = input.required<string>();
  readonly placeholder = input('');
  readonly emptyText = input('');
  readonly type = input<'url' | 'text'>('url');

  protected readonly problemCount = computed(() => countProblems(this.problems()));
  protected readonly draft = new FormControl('', {nonNullable: true});

  /** What the pointer is held down on. */
  protected pressed: EventTarget | null = null;

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** All entries, with the text that is not added yet. */
  contents(): string[] {
    return [...this.entries().value, this.draft.value].map(entry => entry.trim()).filter(Boolean);
  }

  hasDraft(): boolean {
    return !!this.draft.value.trim();
  }

  clearDraft(): void {
    this.draft.reset();
  }

  protected add(): void {
    const value = this.draft.value.trim();
    if (!value) {
      return;
    }
    this.entries().push(new FormControl(value, {nonNullable: true}));
    this.entries().markAsDirty();
    this.clearDraft();
    // The longer list pushes the field down, where the save bar would cover it.
    const field = this.field().nativeElement;
    if (document.activeElement === field) {
      afterNextRender(() => field.scrollIntoView({block: 'nearest'}), {injector: this.injector});
    }
  }

  /** What is typed counts as a change right away, so it can be saved and is not lost without asking. */
  protected typed(): void {
    if (this.draft.value.trim()) {
      this.entries().markAsDirty();
    }
  }

  /**
   * Leaving the field adds what was typed. A press elsewhere adds it on release: the longer list moves
   * the page, and the press would miss its button.
   */
  protected left(): void {
    const windowSwitched = document.activeElement === this.field().nativeElement;
    if (!this.pressed && !windowSwitched) {
      this.add();
    }
  }

  protected released(): void {
    const elsewhere = this.pressed !== this.field().nativeElement;
    this.pressed = null;
    if (elsewhere) {
      this.add();
    }
  }

  protected remove(index: number): void {
    this.entries().removeAt(index);
    this.entries().markAsDirty();
    // The pressed button is gone, so focus moves to the next one or to the field for a new entry.
    afterNextRender(() => {
      const buttons = this.host.querySelectorAll<HTMLElement>('.remove-entry');
      const target = buttons[Math.min(index, buttons.length - 1)] ?? this.host.querySelector('.add-entry input');
      target?.focus();
    }, {injector: this.injector});
  }
}
