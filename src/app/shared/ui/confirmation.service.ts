import { Injectable, signal } from '@angular/core';
export interface ConfirmationRequest {
  header: string;
  message: string;
  acceptLabel?: string;
  /** False for actions that lose nothing, so their button is not red. */
  destructive?: boolean;
  accept: () => void;
}
@Injectable()
export class ConfirmationService {
  readonly request = signal<ConfirmationRequest | null>(null);
  confirm(request: ConfirmationRequest): void {
    this.request.set(request);
  }
  cancel(): void {
    this.request.set(null);
  }
  accept(): void {
    const request = this.request();
    this.request.set(null);
    request?.accept();
  }
}
