import {ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal} from '@angular/core';
import {ClipboardService} from '../../services/clipboard.service';
import {NotificationService} from '../../services/notification-service.service';

/** An icon button that copies a value and shows a check mark once it is on the clipboard. */
@Component({
  selector: 'app-copy-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" [attr.aria-label]="'Copy ' + label()" [title]="copied() ? 'Copied' : 'Copy ' + label()" (click)="copy()">
      <i class="icon" [class.icon-copy]="!copied()" [class.icon-check]="copied()" aria-hidden="true"></i>
    </button>
    <span class="sr-only" role="status">{{ copied() ? 'Copied' : '' }}</span>
  `,
  styles: [`
    :host { display: inline-flex; flex: none; position: relative; }
    button {
      display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center;
      border: 0; border-radius: 4px; background: transparent; color: var(--ui-text-3); font-size: 12px; cursor: pointer;
    }
    button:hover { background: var(--ui-hover); color: var(--ui-text); }
    button:focus-visible { outline: 2px solid var(--theme-primary-300); outline-offset: 1px; }
  `],
})
export class CopyButtonComponent {
  readonly value = input.required<string>();
  /** What is copied, for the button's name: "Copy <label>". */
  readonly label = input.required<string>();
  readonly copied = signal(false);
  private readonly clipboard = inject(ClipboardService);
  private readonly notification = inject(NotificationService);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  async copy(): Promise<void> {
    if (!await this.clipboard.copyText(this.value())) {
      this.notification.showWarn('Could not copy to clipboard.');
      return;
    }
    this.copied.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.copied.set(false), 1400);
  }
}
