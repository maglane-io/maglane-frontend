import {inject} from '@angular/core';
import {CanDeactivateFn} from '@angular/router';
import {UnsavedChangesService} from './unsaved-changes.service';

export const unsavedChangesGuard: CanDeactivateFn<unknown> = page =>
  inject(UnsavedChangesService).confirmLeave({page});
