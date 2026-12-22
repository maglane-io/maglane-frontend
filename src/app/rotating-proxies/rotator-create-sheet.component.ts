import {afterNextRender, Component, computed, DestroyRef, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ReactiveFormsModule} from '@angular/forms';
import {HlmButton} from '@spartan-ng/helm/button';
import {HlmInput} from '@spartan-ng/helm/input';
import {HlmSwitch} from '@spartan-ng/helm/switch';

import {ProxyFilterOptions} from '../models/ProxyFilterOptions';
import {RotatingProxy, RotatingProxyInstance} from '../models/RotatingProxy';
import {HttpService} from '../services/http.service';
import {WorkspaceService} from '../services/workspace.service';
import {getHttpErrorMessage} from '../shared/http-error';
import {DialogComponent} from '../shared/ui/dialog.component';
import {PasswordComponent} from '../shared/ui/password.component';
import {SelectComponent} from '../shared/ui/select.component';
import {TooltipComponent} from '../tooltip/tooltip.component';
import {transportLabel} from './rotator-connection';
import {createRotatorForm, focusFirstInvalid, generatePassword, instanceLabel, maxNameLength, protocolChoices, readRotatorForm, RotatorForm, transportChoices} from './rotator-form';
import {createQualityForm, describeLimits, editFilters, readFilters, readQuality} from './rotator-filters';
import {RotatorFiltersComponent} from './rotator-filters.component';

interface Draft {
  form: RotatorForm;
  /** The rotating proxy being copied, if any. */
  source?: RotatingProxy;
}

@Component({
  selector: 'app-rotator-create-sheet',
  imports: [ReactiveFormsModule, HlmButton, HlmInput, HlmSwitch, DialogComponent, PasswordComponent, SelectComponent, TooltipComponent, RotatorFiltersComponent],
  templateUrl: './rotator-create-sheet.component.html',
  styleUrl: './rotator-create-sheet.component.scss',
})
export class RotatorCreateSheetComponent {
  readonly rotators = input<RotatingProxy[]>([]);
  /** Only those with a free port. The API leaves out the others. */
  readonly instances = input<RotatingProxyInstance[]>([]);
  /** With a single instance there is nothing to choose, so it stays out of the way. */
  readonly showInstance = input(false);
  readonly filterOptions = input<ProxyFilterOptions>();
  /** The first protocol the workspace checks by default. */
  readonly defaultProtocol = input('http');
  readonly noDefaultProtocols = input(false);
  /** Fires once the sheet has closed, so that another sheet can take over the focus. */
  readonly created = output<RotatingProxy>();
  readonly recheckInstances = output<void>();

  readonly visible = signal(false);
  /** Stays true during the closing animation, so the sheet does not empty itself first. */
  readonly rendered = signal(false);
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly resumed = signal(false);
  /** Empty fields only count as mistakes after the first attempt to create. */
  readonly attempted = signal(false);
  readonly limitsOpen = signal(false);
  readonly connectionOpen = signal(false);
  readonly draft = signal<Draft>({form: createRotatorForm()});

  readonly instanceChoices = computed(() => this.instances().map(instance => ({
    value: instance.id,
    name: instance.name,
    label: `${instanceLabel(instance)} · ${instance.free_ports} free ${instance.free_ports === 1 ? 'port' : 'ports'}`,
  })));

  readonly maxNameLength = maxNameLength;
  readonly protocols = protocolChoices;
  readonly transports = transportChoices;
  readonly transportHelp =
    'TCP is the usual choice. QUIC and HTTP/3 both use HTTP/3 over QUIC. QUIC adds datagrams (unreliable messages), HTTP/3 uses streams only.';

  private readonly formElement = viewChild<ElementRef<HTMLFormElement>>('formElement');
  private readonly password = viewChild(PasswordComponent);
  private readonly http = inject(HttpService);
  private readonly workspaces = inject(WorkspaceService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private newDraft?: Draft;
  private copyDraft?: Draft;
  private createdRotator?: RotatingProxy;

  constructor() {
    // Instances can change while the sheet is open, for example after "Check again".
    effect(() => {
      const ids = this.instances().map(instance => instance.id);
      const {instanceId} = this.draft().form.controls;
      untracked(() => {
        if (!ids.includes(instanceId.value)) instanceId.setValue(ids[0] ?? '');
      });
    });
  }

  /** Opens an empty form, or a copy of `source`. Input from an earlier visit that was not created comes back. */
  open(source?: RotatingProxy): void {
    const kept = source ? (this.copyDraft?.source?.id === source.id ? this.copyDraft : undefined) : this.newDraft;
    const resumed = !!kept?.form.dirty;
    this.show(resumed ? kept! : this.startDraft(source));
    this.resumed.set(resumed);
    this.visible.set(true);
    this.rendered.set(true);
  }

  startOver(): void {
    this.show(this.startDraft(this.draft().source));
    this.resumed.set(false);
    this.formElement()?.nativeElement.querySelector<HTMLElement>('#rotatorName')?.focus();
  }

  hidden(): void {
    this.rendered.set(false);
    const rotator = this.createdRotator;
    this.createdRotator = undefined;
    if (rotator) this.created.emit(rotator);
  }

  limitsSummary(): string {
    const {filters, quality} = this.draft().form.controls;
    if (filters.invalid || quality.invalid) return 'Check the marked fields';
    return describeLimits({filters: readFilters(filters), ...readQuality(quality)}, this.filterOptions(), 2).join(' · ') || 'All proxies';
  }

  connectionSummary(): string {
    const {listenTransportProtocol, instanceId} = this.draft().form.getRawValue();
    const instance = this.showInstance() && this.instances().find(({id}) => id === instanceId);
    return transportLabel(listenTransportProtocol) + (instance ? ` · ${instanceLabel(instance)}` : '');
  }

  clearLimits(): void {
    const {filters, quality} = this.draft().form.controls;
    filters.controls.areas.clear();
    filters.reset();
    // A copied form would otherwise reset to the limits of its source.
    quality.reset(createQualityForm().getRawValue());
    this.draft().form.markAsDirty();
  }

  generate(): void {
    const {authPassword} = this.draft().form.controls;
    authPassword.setValue(generatePassword());
    authPassword.markAsDirty();
    this.password()?.revealed.set(true);
  }

  submit(): void {
    const {form, source} = this.draft();
    if (this.submitting() || !this.workspaces.canOperate() || !this.instances().length) return;
    // The list may have changed since the name was typed.
    form.controls.name.updateValueAndValidity();
    this.attempted.set(true);
    if (form.invalid) {
      form.markAllAsTouched();
      if (form.controls.filters.invalid || form.controls.quality.invalid) this.limitsOpen.set(true);
      this.focusInvalid();
      return;
    }

    this.submitting.set(true);
    this.error.set('');
    this.http.createRotatingProxy(readRotatorForm(form)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rotator => {
        this.submitting.set(false);
        if (source) this.copyDraft = undefined;
        else this.newDraft = undefined;
        this.createdRotator = rotator;
        this.visible.set(false);
      },
      error: err => {
        this.submitting.set(false);
        const message = getHttpErrorMessage(err);
        if (/name already exists/i.test(message)) {
          form.controls.name.setErrors({taken: true});
          this.focusInvalid();
        } else {
          this.error.set('Could not create the rotating proxy: ' + message);
        }
      },
    });
  }

  private startDraft(source?: RotatingProxy): Draft {
    const takenNames = () => this.rotators().map(rotator => rotator.name);
    if (!source) {
      return this.newDraft = {form: createRotatorForm({protocol: this.defaultProtocol(), takenNames})};
    }
    return this.copyDraft = {source, form: createRotatorForm({takenNames, source, filters: editFilters(source.filters)})};
  }

  private show(draft: Draft): void {
    this.draft.set(draft);
    this.attempted.set(false);
    this.error.set('');
    this.limitsOpen.set(false);
    this.connectionOpen.set(false);
  }

  /** Waits for a render, because the field can sit in a group that is only just opening. */
  private focusInvalid(): void {
    afterNextRender(() => focusFirstInvalid(this.formElement()?.nativeElement), {injector: this.injector});
  }
}
