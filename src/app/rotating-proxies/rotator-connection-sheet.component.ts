import {afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, input, model, output, signal, viewChild} from '@angular/core';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';

import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatingProxy} from '../models/RotatingProxy';
import {ClipboardService} from '../services/clipboard.service';
import {NotificationService} from '../services/notification-service.service';
import {WorkspaceService} from '../services/workspace.service';
import {DialogComponent} from '../shared/ui/dialog.component';
import {connectionUrl, curlCommand, describeProtocol, hasConnectionUrl, listenHost, maskedPassword, maskPassword, parseHost, protocolLabel, transportLabel, usesUserId} from './rotator-connection';
import {describeLimits} from './rotator-filters';
import {instanceLabel} from './rotator-form';

type CopyField = 'url' | 'curl' | 'host' | 'port' | 'username' | 'password';

/** Everything a client needs to use one rotating proxy. */
@Component({
  selector: 'app-rotator-connection-sheet',
  imports: [HlmButton, HlmInput, DialogComponent],
  templateUrl: './rotator-connection-sheet.component.html',
  styleUrl: './rotator-connection-sheet.component.scss',
})
export class RotatorConnectionSheetComponent {
  readonly rotators = input<RotatingProxy[]>([]);
  readonly filterOptions = input<ProxyFilterOptions>();
  /** False while the alive counts are not known to be right, which hides the warning about an empty one. */
  readonly healthCurrent = input(true);
  /** With a single instance there is nothing to tell apart, so its name stays out of the way. */
  readonly showInstance = input(false);
  /** Lives in the page, so the list and the next rotating proxy use it too. */
  readonly host = model(listenHost);
  /** Fires once the sheet has closed, so that the filter sheet can take over the focus. */
  readonly editFilters = output<RotatingProxy>();
  readonly closed = output<void>();

  readonly visible = signal(false);
  readonly rendered = signal(false);
  readonly justCreated = signal(false);
  readonly passwordShown = signal(false);
  readonly copied = signal<CopyField | null>(null);
  /** The text in the host field. Null while the field is closed. */
  readonly hostText = signal<string | null>(null);
  private readonly typedHost = computed(() => parseHost(this.hostText() ?? this.host()));
  readonly hostInvalid = computed(() => this.typedHost() === null);
  readonly defaultHost = listenHost;
  private readonly opened = signal<RotatingProxy | null>(null);

  /** Follows the list, so a reload updates the open sheet. */
  readonly rotator = computed(() => {
    const opened = this.opened();
    return this.rotators().find(rotator => rotator.id === opened?.id) ?? opened;
  });

  readonly details = computed(() => {
    const rotator = this.rotator();
    if (!rotator) return null;
    // URL and command already follow the typing. The host is kept once the field is left.
    const host = this.typedHost() ?? this.host();
    const url = connectionUrl(rotator, host), curl = curlCommand(rotator, host);
    const onScreen = (text: string) => this.passwordShown() ? text : maskPassword(text, rotator);
    const userId = usesUserId(rotator);
    const password = (secret: string) => userId ? `${rotator.auth_username}:${secret}` : secret;
    return {
      url, curl,
      shownUrl: url && onScreen(url),
      shownCurl: curl && onScreen(curl),
      userId,
      password: rotator.auth_password && password(rotator.auth_password),
      shownPassword: password(this.passwordShown() ? rotator.auth_password ?? '' : maskedPassword),
      clients: describeProtocol(rotator.listen_protocol, rotator.listen_transport_protocol),
      transport: hasConnectionUrl(rotator) ? null : transportLabel(rotator.listen_transport_protocol),
      proxies: protocolLabel(rotator.protocol),
      limits: describeLimits(rotator, this.filterOptions()).join(' · '),
      instance: this.showInstance() && rotator.instance_name
        ? instanceLabel({name: rotator.instance_name, region: rotator.instance_region ?? ''})
        : null,
      canEditFilters: this.workspaces.canOperate() && !!Object.keys(rotator.filters ?? {}).length,
    };
  });

  private readonly clipboard = inject(ClipboardService);
  private readonly notification = inject(NotificationService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly injector = inject(Injector);
  private readonly hostInput = viewChild<ElementRef<HTMLInputElement>>('hostInput');
  private readonly hostButton = viewChild<ElementRef<HTMLButtonElement>>('hostButton');
  private copiedTimer?: ReturnType<typeof setTimeout>;
  private filtersRequested = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.copiedTimer));
  }

  open(rotator: RotatingProxy, justCreated = false): void {
    this.opened.set(rotator);
    this.justCreated.set(justCreated);
    this.passwordShown.set(false);
    this.copied.set(null);
    this.hostText.set(null);
    this.visible.set(true);
    this.rendered.set(true);
  }

  openHost(): void {
    this.hostText.set(this.host());
    afterNextRender(() => {
      const input = this.hostInput()?.nativeElement;
      input?.focus();
      input?.select();
    }, {injector: this.injector});
  }

  keepHost(): void {
    this.host.update(host => this.typedHost() ?? host);
  }

  submitHost(): void {
    if (this.hostInvalid()) return;
    this.keepHost();
    this.closeHost();
  }

  closeHost(): void {
    this.hostText.set(null);
    afterNextRender(() => this.hostButton()?.nativeElement.focus(), {injector: this.injector});
  }

  openFilters(): void {
    this.filtersRequested = true;
    this.visible.set(false);
  }

  hidden(): void {
    this.rendered.set(false);
    const rotator = this.rotator();
    if (this.filtersRequested && rotator) this.editFilters.emit(rotator);
    else this.closed.emit();
    this.filtersRequested = false;
  }

  async copy(field: CopyField, value: string | number | null | undefined): Promise<void> {
    if (!await this.clipboard.copyText(`${value ?? ''}`)) {
      this.notification.showWarn('Could not copy to clipboard.');
      return;
    }
    this.copied.set(field);
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => this.copied.set(null), 1400);
  }
}
