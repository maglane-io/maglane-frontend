import {RotatingProxy} from '../models/RotatingProxy';
import {connectionUrl, curlCommand, listenHost, maskPassword, normalizeRotator, parseHost, rotatorAddress, shellQuote} from './rotator-connection';

function rotator(overrides: Partial<RotatingProxy> = {}): RotatingProxy {
  return {
    id: 1, name: 'Pool', protocol: 'http', listen_protocol: 'http', transport_protocol: 'tcp', listen_transport_protocol: 'tcp',
    alive_proxy_count: 1, listen_port: 20000, auth_required: false, created_at: '2026-01-01T00:00:00Z', ...overrides,
  };
}

const login = {auth_required: true, auth_username: 'us er@x', auth_password: `p:a/s$'!*()s`};
const encodedLogin = 'us%20er%40x:p%3Aa%2Fs%24%27%21%2A%28%29s';
// The server compares the SOCKS4 user ID with "user:password", and curl cuts it off at a plain colon.
const encodedUserId = 'us%20er%40x%3Ap%3Aa%2Fs%24%27%21%2A%28%29s';

describe('rotator connection', () => {
  for (const [listener, scheme, credentials] of [
    ['http', 'http', encodedLogin], ['https', 'http', encodedLogin], ['socks4', 'socks4', encodedUserId], ['socks5', 'socks5', encodedLogin],
  ]) {
    it(`builds the URL and curl command of a ${listener} listener`, () => {
      const open = rotator({listen_protocol: listener});
      expect(connectionUrl(open, listenHost)).toBe(`${scheme}://127.0.0.1:20000`);
      expect(curlCommand(open, listenHost)).toBe(`curl --max-time 30 --proxy ${scheme}://127.0.0.1:20000 https://example.com/`);

      const locked = rotator({listen_protocol: listener, ...login});
      expect(connectionUrl(locked, listenHost)).toBe(`${scheme}://${credentials}@127.0.0.1:20000`);
      expect(curlCommand(locked, listenHost)).toBe(`curl --max-time 30 --proxy ${scheme}://${credentials}@127.0.0.1:20000 https://example.com/`);
    });
  }

  it('offers no URL or curl command for QUIC and HTTP/3 listeners', () => {
    for (const transport of ['quic', 'http3']) {
      const endpoint = rotator({listen_transport_protocol: transport, ...login});
      expect(connectionUrl(endpoint, listenHost)).toBeNull();
      expect(curlCommand(endpoint, listenHost)).toBeNull();
      expect(rotatorAddress(endpoint, listenHost)).toBe('127.0.0.1:20000');
    }
  });

  it('uses the listener for the URL, not the protocol or transport of the proxies behind it', () => {
    expect(connectionUrl(rotator({protocol: 'socks5', transport_protocol: 'quic'}), listenHost)).toBe('http://127.0.0.1:20000');
  });

  it('leaves out credentials that are not required or not known', () => {
    expect(connectionUrl(rotator({...login, auth_required: false}), listenHost)).toBe('http://127.0.0.1:20000');
    expect(connectionUrl(rotator({...login, auth_password: null}), listenHost)).toBe('http://127.0.0.1:20000');
  });

  it('uses the chosen host, with brackets around IPv6 addresses', () => {
    const endpoint = rotator({listen_host: '10.0.0.5', listen_port: 19001});
    expect(connectionUrl(endpoint, 'proxy.lan')).toBe('http://proxy.lan:19001');
    expect(rotatorAddress(endpoint, '2001:db8::5')).toBe('[2001:db8::5]:19001');
    expect(connectionUrl(endpoint, '2001:db8::5')).toBe('http://[2001:db8::5]:19001');
    expect(curlCommand(endpoint, '2001:db8::5')).toBe(`curl --max-time 30 --proxy 'http://[2001:db8::5]:19001' https://example.com/`);
  });

  it('accepts names and IP addresses as host, but no other part of a URL', () => {
    for (const [text, host] of [['proxy.lan', 'proxy.lan'], [' 192.168.1.5 ', '192.168.1.5'], ['[::1]', '::1'], ['2001:db8::5', '2001:db8::5'], ['', listenHost]]) {
      expect(parseHost(text)).withContext(text).toBe(host);
    }
    for (const text of ['http://proxy.lan', 'proxy.lan:8080', 'proxy.lan/', 'two words', 'user@proxy.lan', '[proxy']) {
      expect(parseHost(text)).withContext(text).toBeNull();
    }
  });

  it('hides only the password on screen', () => {
    const endpoint = rotator(login);
    expect(maskPassword(connectionUrl(endpoint, listenHost)!, endpoint)).toBe('http://us%20er%40x:••••••••@127.0.0.1:20000');
    const socks4 = rotator({...login, listen_protocol: 'socks4', auth_password: '3A'});
    expect(maskPassword(connectionUrl(socks4, listenHost)!, socks4)).toBe('socks4://us%20er%40x%3A••••••••@127.0.0.1:20000');
    expect(maskPassword(curlCommand(endpoint, listenHost)!, endpoint)).toContain(':••••••••@');
    expect(maskPassword('http://127.0.0.1:20000', rotator())).toBe('http://127.0.0.1:20000');
  });

  it('quotes anything a POSIX shell could interpret', () => {
    expect(shellQuote('http://a:b@127.0.0.1:1')).toBe('http://a:b@127.0.0.1:1');
    expect(shellQuote(`it's $(id)`)).toBe(`'it'\\''s $(id)'`);
  });

  it('fills in missing protocols', () => {
    expect(normalizeRotator(rotator({
      protocol: 'socks5', listen_protocol: null, transport_protocol: null, listen_transport_protocol: null,
    }))).toEqual(jasmine.objectContaining({listen_protocol: 'socks5', transport_protocol: 'tcp', listen_transport_protocol: 'tcp'}));
  });
});
