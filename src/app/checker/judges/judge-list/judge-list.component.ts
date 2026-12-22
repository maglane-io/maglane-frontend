import {DecimalPipe} from '@angular/common';
import {Component, ElementRef, inject, input} from '@angular/core';
import {FormArray, FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmTooltip} from '@spartan-ng/helm/tooltip';
import {SelectComponent} from '../../../shared/ui/select.component';
import {createJudgeGroup, judgeFieldError, judgeUrl, usesRegex} from '../judge-form';
import {JudgeCheckMode} from '../judge-validation';

export interface JudgeResult {
  /** Proxies that work through this judge, or null when there is no count to show. */
  alive: number | null;
  /** How anonymous this judge finds those proxies. */
  split?: {elite: number; anonymous: number; transparent: number};
  /** No working proxies while another judge for the same scheme finds some. */
  suspect: boolean;
}

/** Editable rows for a list of judges, used for one workspace and for the global defaults. */
@Component({
  selector: 'app-judge-list',
  imports: [DecimalPipe, HlmButton, HlmInput, HlmTooltip, ReactiveFormsModule, SelectComponent],
  templateUrl: './judge-list.component.html',
  styleUrl: './judge-list.component.scss',
  host: {'[class.is-read-only]': 'readOnly()'},
})
export class JudgeListComponent {
  readonly judges = input.required<FormArray<FormGroup>>();
  readonly emptyText = input.required<string>();
  readonly readOnly = input(false);
  readonly keepLast = input(false);
  /** Without it the "Alive proxies" column is left out. */
  readonly resultFor = input<(judge: FormGroup) => JudgeResult>();

  readonly checkModes: {label: string; value: JudgeCheckMode}[] = [
    {label: 'Header check', value: 'default'},
    {label: 'Regex', value: 'regex'},
  ];
  readonly fieldError = judgeFieldError;
  readonly url = judgeUrl;
  readonly usesRegex = usesRegex;

  private readonly fb = inject(FormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  add(): void {
    this.judges().push(createJudgeGroup(this.fb));
    this.judges().markAsDirty();
    this.focusAfterRender(`#judge-url-${this.judges().length - 1}`);
  }

  remove(index: number): void {
    this.judges().removeAt(index);
    this.judges().markAsDirty();
    this.focusAfterRender('.judge-add');
  }

  /** For a save that was refused: marks the unfinished fields too, and goes to the first one. */
  showErrors(): void {
    this.judges().markAllAsTouched();
    this.focusAfterRender('input:is(.ng-invalid, [aria-invalid="true"])');
  }

  private focusAfterRender(selector: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }
}
