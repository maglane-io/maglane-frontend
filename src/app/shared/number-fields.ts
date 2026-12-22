import {FormGroup, ValidatorFn} from '@angular/forms';

/** More checks or requests at the same time than this are lowered by the backend without a word. */
export const MAX_THREADS = 2000;

/** The backend rejects a save with a fraction in it, and its answer does not say where. The error is the text to show. */
export function wholeNumber(min: number, max = Infinity): ValidatorFn {
  const message = Number.isFinite(max) ? `Enter a whole number from ${min} to ${max}.` : `Enter a whole number, ${min} or more.`;
  return ({value}) => Number.isInteger(value) && value >= min && value <= max ? null : {wholeNumber: message};
}

/** To compare a form with what it was filled with. An edit that was undone by hand is no change. */
export function formValue(form: FormGroup): string {
  return JSON.stringify(form.getRawValue());
}

/**
 * The values of a form whose hidden fields are disabled. A hidden field can hold a number that was
 * never finished. It is left out, so the stored one is kept.
 */
export function valuesToSave(form: FormGroup): Record<string, unknown> {
  return Object.fromEntries(Object.entries(form.getRawValue()).filter(([name]) => {
    const control = form.get(name)!;
    return control.enabled || !control.validator?.(control);
  }));
}
