import {
  afterNextRender,
  Component,
  ContentChild,
  DestroyRef,
  EventEmitter,
  inject,
  Injectable,
  Injector,
  Input,
  Output,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';
import { NgStyle, NgTemplateOutlet } from '@angular/common';
import { NavigationStart, Router } from '@angular/router';
import { AutoFocusTarget } from '@angular/cdk/dialog';
import { HlmButton } from '@spartan-ng/helm/button';
import { HlmDialog, HlmDialogImports } from '@spartan-ng/helm/dialog';

/** The dialogs on screen. The browser's Back button closes the top one, like Escape does, and the page stays. */
@Injectable({ providedIn: 'root' })
class OpenDialogs {
  readonly stack = new Set<DialogComponent>();

  constructor() {
    const router = inject(Router);
    router.events.subscribe(event => {
      const top = [...this.stack].at(-1);
      if (top && event instanceof NavigationStart && event.navigationTrigger === 'popstate') {
        router.currentNavigation()?.abort();
        top.close();
      }
    });
  }
}

@Component({
  selector: 'app-dialog',
  imports: [HlmButton, HlmDialogImports, NgTemplateOutlet, NgStyle],
  template: `
    <hlm-dialog
      [state]="visible ? 'open' : 'closed'"
      [closeOnOutsidePointerEvents]="false"
      [disableClose]="!closable"
      [autoFocus]="autoFocus"
      (stateChanged)="stateChanged($event)"
      (closed)="hidden()"
    >
      <hlm-dialog-content
        *hlmDialogPortal
        [showCloseButton]="closable"
        [class]="'app-dialog-panel ' + styleClass"
        [ngStyle]="panelStyle"
      >
        <header hlmDialogHeader class="app-dialog-header">
          <h2 hlmDialogTitle>
            @if (dialogHeader) {
              <ng-container [ngTemplateOutlet]="dialogHeader" />
            } @else {
              {{ header }}
            }
          </h2>
        </header>
        <div class="app-dialog-body"><ng-content /></div>
        @if (error) {
          <p class="app-dialog-error" role="alert">{{ error }}</p>
        }
        @if (dialogFooter) {
          <footer hlmDialogFooter class="app-dialog-footer">
            <ng-container [ngTemplateOutlet]="dialogFooter" />
          </footer>
        }
      </hlm-dialog-content>
    </hlm-dialog>

    @if (asking()) {
      <app-dialog
        header="Discard your changes?"
        [visible]="true"
        (visibleChange)="asking.set(false)"
        [panelStyle]="{ width: '26rem' }"
      >
        <p>What you entered has not been saved.</p>
        <ng-template #dialogFooter>
          <button hlmBtn type="button" variant="outline" (click)="asking.set(false)">Keep editing</button>
          <button hlmBtn type="button" variant="destructive" (click)="discard()">Discard</button>
        </ng-template>
      </app-dialog>
    }
  `,
})
export class DialogComponent {
  @Input() visible = false;
  @Input() header = '';
  @Input() autoFocus: AutoFocusTarget | string | boolean = 'first-tabbable';
  @Input() closable = true;
  /** Whether closing would lose input. The user is asked first, unless the owner itself hides the dialog. */
  @Input() unsaved = false;
  /** Why the last attempt to save failed. It stays in view above the buttons. */
  @Input() error = '';
  @Input() styleClass = '';
  @Input() panelStyle: Record<string, any> = {};
  @ContentChild('dialogHeader') dialogHeader?: TemplateRef<unknown>;
  @ContentChild('dialogFooter') dialogFooter?: TemplateRef<unknown>;
  @Output() visibleChange = new EventEmitter<boolean>();
  @Output() onShow = new EventEmitter<void>();
  @Output() onHide = new EventEmitter<void>();
  /** Whether the user is asked about unsaved input. */
  protected readonly asking = signal(false);
  private readonly dialog = viewChild.required(HlmDialog);
  private readonly openDialogs = inject(OpenDialogs);
  private readonly injector = inject(Injector);
  private opened = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.openDialogs.stack.delete(this));
  }

  /** The same as the close button. */
  close(): void {
    if (this.closable) this.dialog().close();
  }

  protected stateChanged(state: 'open' | 'closed'): void {
    if (state === 'open') {
      // It is also reported when the dialog comes back to ask about unsaved input.
      if (this.opened) return;
      this.opened = true;
      this.openDialogs.stack.add(this);
      this.onShow.emit();
    } else if (this.opened) {
      if (this.visible && this.unsaved) {
        this.dialog().open();
        this.asking.set(true);
        return;
      }
      this.opened = false;
      this.openDialogs.stack.delete(this);
      this.visibleChange.emit(false);
    }
  }

  protected discard(): void {
    this.asking.set(false);
    this.visibleChange.emit(false);
  }

  protected hidden(): void {
    this.onHide.emit();
    // What opened the dialog can be gone by now. Focus then moves to the page instead of getting lost.
    afterNextRender(() => {
      if (document.activeElement === document.body && !this.openDialogs.stack.size) {
        document.getElementById('main-content')?.focus({ preventScroll: true });
      }
    }, { injector: this.injector });
  }
}
