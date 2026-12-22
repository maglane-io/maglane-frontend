import {RotatingProxy} from '../models/RotatingProxy';
import {formatHostPort} from '../shared/proxy-address';

/** The host to start with, whatever the API reports: loopback always works on the Maglane machine. */
export const listenHost = '127.0.0.1';

export const maskedPassword = '••••••••';

/** Fills the fields older API responses leave out, so views can rely on them. */
export function normalizeRotator(rotator: RotatingProxy): RotatingProxy {
  const transport = clean(rotator.transport_protocol) || 'tcp';
  return {
    ...rotator,
    listen_protocol: clean(rotator.listen_protocol) || clean(rotator.protocol) || 'http',
    transport_protocol: transport,
    listen_transport_protocol: clean(rotator.listen_transport_protocol) || transport,
  };
}

export function rotatorAddress(rotator: RotatingProxy, host: string): string {
  return formatHostPort(host, rotator.listen_port);
}

/** Accepts a name or an IP address without scheme, port or path. Empty means the default, anything else is null. */
export function parseHost(text: string): string | null {
  const host = text.trim().replace(/^\[(.*)\]$/, '$1');
  if (!host) return listenHost;
  return /^[\p{L}\p{N}._-]+$/u.test(host) || /^[\da-f.]*(:[\da-f.]*){2,}$/i.test(host) ? host : null;
}

export function protocolLabel(protocol: string | null | undefined): string {
  return (protocol ?? '').toUpperCase();
}

export function transportLabel(transport: string | null | undefined): string {
  return transport === 'http3' ? 'HTTP/3' : (transport ?? '').toUpperCase();
}

/** "SOCKS5", or "HTTP over QUIC" when the transport is not the usual one. */
export function describeProtocol(protocol: string | null | undefined, transport: string | null | undefined): string {
  return protocolLabel(protocol) + (transport === 'tcp' ? '' : ` over ${transportLabel(transport)}`);
}

/** QUIC and HTTP/3 listeners have no URL scheme that common clients such as curl accept. */
export function hasConnectionUrl(rotator: RotatingProxy): boolean {
  return (clean(rotator.listen_transport_protocol) || clean(rotator.transport_protocol) || 'tcp') === 'tcp';
}

export function connectionUrl(rotator: RotatingProxy, host: string): string | null {
  if (!hasConnectionUrl(rotator)) return null;
  const protocol = listenProtocol(rotator);
  // An HTTPS listener is a plain HTTP proxy port as well, without TLS of its own.
  const scheme = protocol === 'https' ? 'http' : protocol;
  const login = rotator.auth_required && rotator.auth_username && rotator.auth_password
    ? `${encodeCredential(rotator.auth_username)}${loginSeparator(rotator)}${encodeCredential(rotator.auth_password)}@`
    : '';
  return `${scheme}://${login}${rotatorAddress(rotator, host)}`;
}

export function curlCommand(rotator: RotatingProxy, host: string): string | null {
  const url = connectionUrl(rotator, host);
  return url && `curl --max-time 30 --proxy ${shellQuote(url)} https://example.com/`;
}

/** Hides the password of a connection URL or curl command on screen. */
export function maskPassword(text: string, rotator: RotatingProxy): string {
  const separator = loginSeparator(rotator);
  return rotator.auth_password
    ? text.replace(`${separator}${encodeCredential(rotator.auth_password)}@`, () => `${separator}${maskedPassword}@`)
    : text;
}

/** SOCKS4 has no password. Its only login field, the user ID, has to be "username:password". */
export function usesUserId(rotator: RotatingProxy): boolean {
  return listenProtocol(rotator) === 'socks4';
}

export function shellQuote(value: string): string {
  return /^[\w@%+=:,./~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`;
}

function listenProtocol(rotator: RotatingProxy): string {
  return clean(rotator.listen_protocol) || clean(rotator.protocol) || 'http';
}

/** Clients such as curl send only what comes before ":" as SOCKS4 user ID, so there the colon is encoded. */
function loginSeparator(rotator: RotatingProxy): string {
  return usesUserId(rotator) ? '%3A' : ':';
}

function clean(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

// encodeURIComponent leaves !'()* alone, which shells and some URL parsers do not.
function encodeCredential(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
}
