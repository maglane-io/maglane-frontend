import {Component, computed, DestroyRef, ElementRef, inject, input, output, signal, viewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {HlmButton} from '@spartan-ng/helm/button';

import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatingProxy} from '../models/RotatingProxy';
import {HttpService} from '../services/http.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {getHttpErrorMessage} from '../shared/http-error';
import {DialogComponent} from '../shared/ui/dialog.component';
import {focusFirstInvalid} from './rotator-form';
import {describeLimits, editFilters, FilterForm, readFilters} from './rotator-filters';
import {RotatorFiltersComponent} from './rotator-filters.component';

interface Draft {
  form: FilterForm;
  rotator: RotatingProxy;
}

/** Changes the filters of an existing rotating proxy. The API cannot change anything else about it. */
@Component({
  selector: 'app-rotator-filters-sheet',
  imports: [HlmButton, DialogComponent, RotatorFiltersComponent],
  templateUrl: './rotator-filters-sheet.component.html',
  styleUrl: './rotator-filters-sheet.component.scss',
})
export class RotatorFiltersSheetComponent {
  readonly filterOptions = input<ProxyFilterOptions>();
  readonly saved = output<void>();
  /** Fires once the sheet has closed, so that the create sheet can take over the focus. */
  readonly duplicate = output<RotatingProxy>();

  readonly visible = signal(false);
  readonly rendered = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly resumed = signal(false);
  readonly draft = signal<Draft | null>(null);
  readonly fixedLimits = computed(() => {
    const rotator = this.draft()?.rotator;
    return rotator ? describeLimits({...rotator, filters: undefined}).join(' · ') : '';
  });

  private readonly formElement = viewChild<ElementRef<HTMLFormElement>>('formElement');
  private readonly http = inject(HttpService);
  private readonly notification = inject(NotificationService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly destroyRef = inject(DestroyRef);
  private duplicateRequested = false;

  /** Edits that were not saved come back when the same rotating proxy is opened again. */
  open(rotator: RotatingProxy): void {
    const kept = this.draft();
    const resumed = kept?.rotator.id === rotator.id && kept.form.dirty;
    if (!resumed) this.reset(rotator);
    this.resumed.set(resumed);
    this.error.set('');
    this.visible.set(true);
    this.rendered.set(true);
  }

  reset(rotator: RotatingProxy): void {
    this.draft.set({form: editFilters(rotator.filters), rotator});
    this.resumed.set(false);
  }

  clear(): void {
    const form = this.draft()!.form;
    form.controls.areas.clear();
    form.reset();
    form.markAsDirty();
  }

  hasFilters(): boolean {
    const form = this.draft()?.form;
    return !!form && Object.keys(readFilters(form)).length > 0;
  }

  save(): void {
    const draft = this.draft();
    if (!draft || this.saving() || !this.workspaces.canOperate()) return;
    if (draft.form.invalid) {
      draft.form.markAllAsTouched();
      focusFirstInvalid(this.formElement()?.nativeElement);
      return;
    }
    if (!draft.form.dirty) {
      this.visible.set(false);
      return;
    }

    this.saving.set(true);
    this.error.set('');
    this.http.replaceRotatorFilters(draft.rotator.id, readFilters(draft.form)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        draft.form.markAsPristine();
        this.visible.set(false);
        this.saved.emit();
        this.notification.showSuccess('Filters saved.');
      },
      error: err => {
        this.saving.set(false);
        this.error.set('Could not save filters: ' + getHttpErrorMessage(err));
      },
    });
  }

  openDuplicate(): void {
    this.duplicateRequested = true;
    this.visible.set(false);
  }

  hidden(): void {
    this.rendered.set(false);
    const rotator = this.draft()?.rotator;
    if (this.duplicateRequested && rotator) this.duplicate.emit(rotator);
    this.duplicateRequested = false;
  }
}
