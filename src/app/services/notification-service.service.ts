import {Injectable, signal} from '@angular/core';

type ToastKind = 'error' | 'success' | 'info' | 'warning';

export interface ToastDispatcher {
  error(message: string, options?: {duration?: number}): unknown;
  success(message: string, options?: {duration?: number}): unknown;
  info(message: string, options?: {duration?: number}): unknown;
  warning(message: string, options?: {duration?: number}): unknown;
}

@Injectable({providedIn: 'root'})
export class NotificationService {
  /** Signals AppComponent to mount the deferred toaster on the first notification. */
  readonly toasterNeeded = signal(false);
  private dispatcher: ToastDispatcher | null = null;
  private pending: Array<{kind: ToastKind; message: string; duration: number}> = [];

  attachToaster(dispatcher: ToastDispatcher): () => void {
    this.dispatcher = dispatcher;
    return () => {
      if (this.dispatcher === dispatcher) {
        this.dispatcher = null;
      }
    };
  }

  flushPending(): void {
    if (!this.dispatcher || this.pending.length === 0) {
      return;
    }
    const queued = this.pending;
    this.pending = [];
    for (const item of queued) {
      this.dispatcher[item.kind](item.message, {duration: item.duration});
    }
  }

  showError(message: string): void { this.show('error', message, 6000); }
  showSuccess(message: string): void { this.show('success', message, 4000); }
  showInfo(message: string): void { this.show('info', message, 4000); }
  showWarn(message: string): void { this.show('warning', message, 5000); }

  private show(kind: ToastKind, message: string, duration: number): void {
    this.toasterNeeded.set(true);
    if (this.dispatcher) {
      this.dispatcher[kind](message, {duration});
      return;
    }
    this.pending.push({kind, message, duration});
  }
}
