import {AbstractControl, FormArray, FormBuilder, FormGroup, ValidatorFn} from '@angular/forms';
import {JudgeCheckMode, judgeRegexValidator, judgeUrlValidator} from './judge-validation';

/** A judge as the API stores it. The regex "default" stands for the header check. */
export interface Judge {
  url: string;
  regex: string;
}

export function createJudgeGroup(fb: FormBuilder, {url, regex}: Partial<Judge> = {}): FormGroup {
  const usesHeaders = !regex || regex.trim().toLowerCase() === 'default';
  const mode: JudgeCheckMode = usesHeaders ? 'default' : 'regex';
  const group = fb.group({
    url: [url ?? '', judgeUrlValidator],
    mode: [mode],
    regex: [usesHeaders ? '' : regex, judgeRegexValidator],
  });
  // The pattern only counts in regex mode, so it is checked again whenever the mode changes.
  group.controls.regex.updateValueAndValidity();
  group.controls.mode.valueChanges.subscribe(() => group.controls.regex.updateValueAndValidity());
  return group;
}

export function judgeUrl(judge: FormGroup): string {
  return String(judge.get('url')?.value ?? '').trim();
}

export function usesRegex(judge: FormGroup): boolean {
  return judge.get('mode')?.value === 'regex';
}

export function serializeJudges(judges: FormArray<FormGroup>): Judge[] {
  return judges.controls.map(judge => ({
    url: judgeUrl(judge),
    regex: usesRegex(judge) ? String(judge.get('regex')?.value ?? '').trim() : 'default',
  }));
}

/** Whether an earlier judge has the same URL. The backend would drop this one without a word. */
function isRepeated(judge: AbstractControl): boolean {
  const judges = (judge.parent as FormArray<FormGroup> | null)?.controls ?? [];
  const url = judgeUrl(judge as FormGroup);
  return !!url && judges.findIndex(other => judgeUrl(other) === url) < judges.indexOf(judge as FormGroup);
}

export const uniqueJudges: ValidatorFn = judges =>
  (judges as FormArray<FormGroup>).controls.some(isRepeated) ? {repeatedJudge: true} : null;

/** The error to show at a field. An empty field the user has not been in yet is not called wrong. */
export function judgeFieldError(judge: FormGroup, field: 'url' | 'regex'): string | null {
  const control = judge.get(field);
  if (!control?.value && !control?.dirty && !control?.touched) {
    return null;
  }
  return control.errors?.[field === 'url' ? 'judgeUrl' : 'judgeRegex']
    ?? (field === 'url' && isRepeated(judge) ? 'Listed twice.' : null);
}

/** Whether the list shows an error. A judge that was just added is unfinished, which is not an error yet. */
export function hasMarkedJudges(judges: FormArray<FormGroup>): boolean {
  return judges.controls.some(judge => judgeFieldError(judge, 'url') || judgeFieldError(judge, 'regex'));
}
