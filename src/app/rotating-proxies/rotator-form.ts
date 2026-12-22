import {AbstractControl, FormControl, FormGroup, Validators} from '@angular/forms';
import {CreateRotatingProxy, RotatingProxy, RotatingProxyInstance} from '../models/RotatingProxy';
import {createFilterForm, createQualityForm, FilterForm, readFilters, readQuality} from './rotator-filters';

export const maxNameLength = 120;

export const protocolChoices = [
  {label: 'HTTP', value: 'http'},
  {label: 'HTTPS', value: 'https'},
  {label: 'SOCKS4', value: 'socks4'},
  {label: 'SOCKS5', value: 'socks5'},
];

export const transportChoices = [
  {label: 'TCP', value: 'tcp'},
  {label: 'QUIC', value: 'quic'},
  {label: 'HTTP/3', value: 'http3'},
];

interface RotatorFormOptions {
  protocol?: string;
  /** Names already used in the workspace. Read on every check, because the list can reload. */
  takenNames?: () => readonly string[];
  /** Prefills the form with a copy of this rotating proxy. */
  source?: RotatingProxy;
  filters?: FilterForm;
}

export function createRotatorForm({protocol = 'http', takenNames = () => [], source, filters}: RotatorFormOptions = {}) {
  const text = (value: string | null | undefined) =>
    new FormControl(value ?? '', {nonNullable: true, validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(120)]});
  const form = new FormGroup({
    name: new FormControl(source ? copyName(source.name, takenNames()) : '', {
      nonNullable: true,
      validators: [
        Validators.required, Validators.pattern(/\S/), Validators.maxLength(maxNameLength),
        (control: AbstractControl<string>) => takenNames().includes(control.value.trim()) ? {taken: true} : null,
      ],
    }),
    instanceId: new FormControl(source?.instance_id ?? '', {nonNullable: true, validators: Validators.required}),
    protocol: new FormControl(source?.protocol ?? protocol, {nonNullable: true, validators: Validators.required}),
    listenProtocol: new FormControl(source?.listen_protocol ?? 'http', {nonNullable: true, validators: Validators.required}),
    listenTransportProtocol: new FormControl(source?.listen_transport_protocol ?? 'tcp', {nonNullable: true, validators: Validators.required}),
    authRequired: new FormControl(source?.auth_required ?? false, {nonNullable: true}),
    authUsername: text(source?.auth_required ? source.auth_username : ''),
    authPassword: text(source?.auth_required ? source.auth_password : ''),
    filters: filters ?? createFilterForm(),
    quality: createQualityForm(source),
  });

  // Disabled fields do not block the form. They keep what was typed while the login is switched off.
  const {authRequired, authUsername, authPassword, listenProtocol, listenTransportProtocol} = form.controls;
  const syncLogin = (required: boolean) => {
    for (const control of [authUsername, authPassword]) {
      if (required) control.enable();
      else control.disable();
    }
  };
  syncLogin(authRequired.value);
  authRequired.valueChanges.subscribe(syncLogin);

  // The server does not start a SOCKS listener with any other transport.
  const syncTransport = (protocol: string) => {
    if (protocol.startsWith('socks')) {
      listenTransportProtocol.setValue('tcp');
      listenTransportProtocol.disable();
    } else {
      listenTransportProtocol.enable();
    }
  };
  syncTransport(listenProtocol.value);
  listenProtocol.valueChanges.subscribe(syncTransport);
  return form;
}

export type RotatorForm = ReturnType<typeof createRotatorForm>;

export function readRotatorForm(form: RotatorForm): CreateRotatingProxy {
  const value = form.getRawValue();
  const filters = readFilters(form.controls.filters);
  return {
    name: value.name.trim(),
    instance_id: value.instanceId,
    protocol: value.protocol,
    listen_protocol: value.listenProtocol,
    listen_transport_protocol: value.listenTransportProtocol,
    auth_required: value.authRequired,
    ...(Object.keys(filters).length && {filters}),
    ...readQuality(form.controls.quality),
    ...(value.authRequired && {auth_username: value.authUsername.trim(), auth_password: value.authPassword}),
  };
}

/** "Pool" becomes "Pool copy", then "Pool copy 2", cut so the result stays a valid name. */
export function copyName(name: string, takenNames: readonly string[]): string {
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt === 1 ? ' copy' : ` copy ${attempt}`;
    const candidate = name.slice(0, maxNameLength - suffix.length).trimEnd() + suffix;
    if (!takenNames.includes(candidate)) return candidate;
  }
}

/** Brings the first field that blocks `form` into view and focuses it. */
export function focusFirstInvalid(form: HTMLElement | undefined): void {
  const field = form?.querySelector<HTMLElement>(':is(input, app-select, app-password, .area).ng-invalid');
  const target = field?.matches('input') ? field : field?.querySelector<HTMLElement>('input, button');
  target?.scrollIntoView({block: 'center'});
  target?.focus({preventScroll: true});
}

/** Letters and digits only, so the password survives every client's own URL handling. */
export function generatePassword(length = 24): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const fair = 256 - 256 % alphabet.length;
  let password = '';
  while (password.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      // Bytes above the last full round would favour the first letters.
      if (byte < fair && password.length < length) password += alphabet[byte % alphabet.length];
    }
  }
  return password;
}

/** Instances without a configured name report their UUID, which nobody can read. */
export function instanceLabel(instance: Pick<RotatingProxyInstance, 'name' | 'region'>): string {
  const name = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(instance.name) ? instance.name.slice(0, 8) : instance.name;
  return instance.region && instance.region.toLowerCase() !== 'unknown' ? `${name} · ${instance.region}` : name;
}
