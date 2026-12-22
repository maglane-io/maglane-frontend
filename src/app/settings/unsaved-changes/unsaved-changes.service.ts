import {inject, Injectable, Injector, Signal, signal} from '@angular/core';
import {toObservable} from '@angular/core/rxjs-interop';
import {firstValueFrom} from 'rxjs';
import {filter} from 'rxjs/operators';
import {UserService} from '../../services/authorization/user.service';

/** Implemented by pages whose edits are lost when the user leaves without saving. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
  /** Leaving waits for a running save, which decides whether anything is left to discard. */
  readonly saving?: Signal<boolean>;
}

export function hasUnsavedChanges(page: unknown): boolean {
  return (page as Partial<HasUnsavedChanges> | null | undefined)?.hasUnsavedChanges?.() ?? false;
}

/** Asks before edits on a settings page are thrown away. */
@Injectable({providedIn: 'root'})
export class UnsavedChangesService {
  /** True while the "Discard changes?" dialog is open. */
  readonly asking = signal(false);
  private readonly injector = inject(Injector);
  private activePage: () => unknown = () => null;
  private leaving = false;
  private answer?: (discard: boolean) => void;

  /** Called by the settings layout, which also renders the dialog. */
  watch(activePage: () => unknown): () => void {
    this.activePage = activePage;
    this.leaving = false;
    return () => {
      this.activePage = () => null;
      this.resolve(false);
    };
  }

  /** Whether a reload or tab close would lose edits the user has not agreed to discard. */
  pending(): boolean {
    return !this.leaving && hasUnsavedChanges(this.activePage());
  }

  /** Resolves to true when the page may be left. `reloads` also covers the page reload that follows. */
  async confirmLeave({page = this.activePage(), reloads = false} = {}): Promise<boolean> {
    const saving = (page as Partial<HasUnsavedChanges> | null)?.saving;
    if (saving?.() && UserService.isLoggedIn()) {
      await firstValueFrom(toObservable(saving, {injector: this.injector}).pipe(filter(running => !running)));
    }
    // After sign-out the layout with the dialog is gone, so there is nobody left to ask.
    if (!hasUnsavedChanges(page) || !UserService.isLoggedIn()) {
      return true;
    }
    // Leaving again while the question is open, for example with the Back button, answers it with "keep editing".
    if (this.answer) {
      this.resolve(false);
      return false;
    }
    this.asking.set(true);
    const discard = await new Promise<boolean>(resolve => this.answer = resolve);
    this.leaving = discard && reloads;
    return discard;
  }

  /** The page stays open after all, for example because switching the workspace failed. */
  stay(): void {
    this.leaving = false;
  }

  resolve(discard: boolean): void {
    this.asking.set(false);
    this.answer?.(discard);
    this.answer = undefined;
  }
}
