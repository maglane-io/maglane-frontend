import {RotatingProxy} from '../models/RotatingProxy';
import {copyName, createRotatorForm, generatePassword, instanceLabel, maxNameLength, readRotatorForm} from './rotator-form';
import {createFilterForm, describeLimits, editFilters, locationRow, matchSpelling, readFilters, withSavedValues} from './rotator-filters';

const source: RotatingProxy = {
  id: 7, name: 'Vienna', instance_id: 'instance-1', protocol: 'socks5', listen_protocol: 'https',
  transport_protocol: 'quic', listen_transport_protocol: 'tcp', alive_proxy_count: 3, listen_port: 20000,
  auth_required: true, auth_username: 'demo', auth_password: 'p@ss', uptime_filter_type: 'max', uptime_percentage: 42.5,
  reputation_labels: ['good'], filters: {ports: [8080]}, created_at: '2026-01-01T00:00:00Z',
};

describe('rotator form', () => {
  it('creates a working rotating proxy from the defaults and a name', () => {
    const form = createRotatorForm({protocol: 'https'});
    form.patchValue({name: '  Pool ', instanceId: 'instance-1'});
    expect(form.valid).toBeTrue();
    expect(readRotatorForm(form)).toEqual({
      name: 'Pool', instance_id: 'instance-1', protocol: 'https', listen_protocol: 'http',
      listen_transport_protocol: 'tcp', auth_required: false,
      reputation_labels: ['good', 'neutral', 'poor'],
    });
  });

  it('requires a unique name of up to 120 characters', () => {
    const form = createRotatorForm({takenNames: () => ['Pool']});
    const {name} = form.controls;
    for (const invalid of ['', '   ', 'Pool', ' Pool ', 'x'.repeat(121)]) {
      name.setValue(invalid);
      expect(name.invalid).withContext(invalid).toBeTrue();
    }
    name.setValue('Pool 2');
    expect(name.valid).toBeTrue();
  });

  it('asks for credentials only while the login is required, and keeps what was typed', () => {
    const form = createRotatorForm();
    form.patchValue({name: 'Pool', instanceId: 'instance-1'});
    form.controls.authRequired.setValue(true);
    expect(form.invalid).toBeTrue();
    form.patchValue({authUsername: ' demo ', authPassword: ' p@ss '});
    expect(readRotatorForm(form)).toEqual(jasmine.objectContaining({auth_required: true, auth_username: 'demo', auth_password: ' p@ss '}));

    form.controls.authRequired.setValue(false);
    expect(form.valid).toBeTrue();
    expect(Object.keys(readRotatorForm(form))).not.toContain('auth_username');
    form.controls.authRequired.setValue(true);
    expect(form.controls.authPassword.value).toBe(' p@ss ');
  });

  it('does not accept a username or password of only spaces', () => {
    const form = createRotatorForm();
    form.patchValue({name: 'Pool', instanceId: 'instance-1', authRequired: true, authUsername: 'demo', authPassword: 'secret'});
    expect(form.valid).toBeTrue();
    for (const blank of [{authUsername: '  '}, {authUsername: 'demo', authPassword: '  '}]) {
      form.patchValue(blank);
      expect(form.invalid).withContext(JSON.stringify(blank)).toBeTrue();
    }
  });

  it('limits SOCKS clients to TCP, which is all the server supports', () => {
    const form = createRotatorForm();
    const {listenProtocol, listenTransportProtocol} = form.controls;
    form.patchValue({listenTransportProtocol: 'http3'});
    for (const socks of ['socks4', 'socks5']) {
      listenProtocol.setValue(socks);
      expect(listenTransportProtocol.disabled).toBeTrue();
      expect(readRotatorForm(form).listen_transport_protocol).toBe('tcp');
    }
    listenProtocol.setValue('http');
    expect(listenTransportProtocol.enabled).toBeTrue();

    const copy = createRotatorForm({source: {...source, listen_protocol: 'socks5', listen_transport_protocol: 'quic'}});
    expect(readRotatorForm(copy).listen_transport_protocol).toBe('tcp');
  });

  it('copies protocols, login, uptime, reputation and filters of a rotating proxy', () => {
    const form = createRotatorForm({source, takenNames: () => ['Vienna'], filters: editFilters(source.filters)});
    expect(form.valid).toBeTrue();
    expect(readRotatorForm(form)).toEqual({
      name: 'Vienna copy', instance_id: 'instance-1', protocol: 'socks5', listen_protocol: 'https',
      listen_transport_protocol: 'tcp', auth_required: true, auth_username: 'demo', auth_password: 'p@ss',
      uptime_filter_type: 'max', uptime_percentage: 42.5, reputation_labels: ['good'], filters: {ports: [8080]},
    });
  });

  it('does not add limits or credentials that the original does not have', () => {
    const plain = {...source, auth_required: false, uptime_filter_type: null, uptime_percentage: null, reputation_labels: null, filters: {}};
    expect(Object.keys(readRotatorForm(createRotatorForm({source: plain}))).sort()).toEqual([
      'auth_required', 'instance_id', 'listen_protocol', 'listen_transport_protocol', 'name', 'protocol',
    ]);
  });

  it('keeps copied names unique and short enough', () => {
    expect(copyName('Pool', ['Pool'])).toBe('Pool copy');
    expect(copyName('Pool', ['Pool', 'Pool copy', 'Pool copy 2'])).toBe('Pool copy 3');
    const long = 'x'.repeat(maxNameLength);
    const copy = copyName(long, [long]);
    expect(copy.length).toBe(maxNameLength);
    expect(copy).toMatch(/x copy$/);
    expect(copyName(long, [copy])).toMatch(/x copy 2$/);
  });

  it('generates long passwords that need no escaping', () => {
    const passwords = Array.from({length: 20}, () => generatePassword());
    expect(new Set(passwords).size).toBe(20);
    expect(passwords.every(password => /^[A-Za-z0-9]{24}$/.test(password))).toBeTrue();
  });

  it('shortens UUID instance names and hides unknown regions', () => {
    expect(instanceLabel({name: '2f6bb7e4-4364-5b91-b2e2-de84e78f144b', region: 'Unknown'})).toBe('2f6bb7e4');
    expect(instanceLabel({name: 'Primary', region: 'eu-central'})).toBe('Primary · eu-central');
  });
});

describe('rotator filters', () => {
  it('blocks incomplete areas, invalid ports, fractional limits and blank providers', () => {
    const {filters: form} = createRotatorForm().controls;
    for (const invalid of [{ports: '0,80'}, {ports: '65536'}, {maxAge: 1.5}, {minScore: 101}, {isps: 'one,,two'}]) {
      form.reset();
      form.patchValue(invalid);
      expect(form.invalid).withContext(JSON.stringify(invalid)).toBeTrue();
      expect(form.parent!.invalid).toBeTrue();
    }
    form.reset();
    form.controls.areas.push(locationRow());
    expect(form.invalid).toBeTrue();
    form.patchValue({areas: [{country: 'Austria', region: 'Vienna'}]});
    expect(form.valid).toBeTrue();
  });

  it('rejects uptimes outside 0 to 100 and rounds to one decimal', () => {
    const form = createRotatorForm();
    const {uptimePercentage} = form.controls.quality.controls;
    for (const invalid of [-1, 101]) {
      uptimePercentage.setValue(invalid);
      expect(uptimePercentage.invalid).toBeTrue();
    }
    uptimePercentage.setValue(99.96);
    expect(readRotatorForm(form)).toEqual(jasmine.objectContaining({uptime_filter_type: 'min', uptime_percentage: 100}));
    uptimePercentage.setValue(0);
    expect(readRotatorForm(form).uptime_percentage).toBe(0);
  });

  it('keeps every filter through an edit without changes', () => {
    const filters = {
      locations: [{country: 'Germany'}, {country: 'austria', city: 'vienna'}], isps: ['company, inc.'], tag_ids: [42, 55],
      types: ['ISP'], anonymity_levels: ['Elite'], ports: [80, 8080], has_auth: false,
      max_response_time_ms: 120, max_check_age_minutes: 15, min_reputation_score: 0,
    };
    expect(readFilters(editFilters(filters))).toEqual(filters);
    expect(readFilters(createFilterForm())).toEqual({});
  });

  it('keeps saved values selectable and spells them like the options once those arrive', () => {
    const saved = {locations: [{country: 'germany'}, {country: 'atlantis'}, {country: 'austria', city: 'vienna'}], types: ['isp'], tag_ids: [42, 55], anonymity_levels: ['elite']};
    const form = editFilters(saved);
    expect(withSavedValues(undefined, saved).countries).toEqual(['germany', 'atlantis']);

    const choices = withSavedValues({countries: ['Austria', 'Germany'], types: ['ISP'], anonymityLevels: [], tags: [{id: 42, name: 'Paid', color: '#333333'}]}, saved);
    expect(choices.countries).toEqual(['Austria', 'Germany', 'atlantis']);
    expect(choices.types).toEqual(['ISP']);
    expect(choices.anonymityLevels).toEqual(['Elite', 'Anonymous', 'Transparent']);
    expect(choices.tags.map(tag => tag.name)).toEqual(['Paid', 'Tag #55']);
    matchSpelling(form, choices);
    expect(form.getRawValue()).toEqual(jasmine.objectContaining({countries: ['Germany', 'atlantis'], types: ['ISP'], anonymity: ['Elite']}));
    expect(form.dirty).toBeFalse();
  });

  it('describes filters, uptime and reputation in one summary', () => {
    const options = {countries: ['Germany', 'Austria'], types: ['Residential'], anonymityLevels: [], tags: [{id: 42, name: 'Paid', color: '#333333'}]};
    const limits = {
      filters: {locations: [{country: 'germany'}, {country: 'austria', city: 'vienna'}, {country: 'france'}], types: ['residential'], tag_ids: [42, 55], ports: [80], max_response_time_ms: 1500},
      uptime_filter_type: 'min', uptime_percentage: 99.5, reputation_labels: ['good', 'neutral'],
    };
    expect(describeLimits(limits, options)).toEqual([
      'Germany or Vienna, Austria or france', 'Residential', 'Tagged Paid + Tag #55', 'Port 80', 'Uptime ≥ 99,5%',
      'Good or Neutral reputation', '≤ 1.500 ms',
    ]);
    expect(describeLimits(limits, options, 2)[0]).toBe('Germany or Vienna, Austria +1');
    expect(describeLimits({filters: {}, reputation_labels: ['good', 'neutral', 'poor']})).toEqual([]);
    expect(describeLimits({reputation_labels: null, uptime_percentage: null})).toEqual([]);
  });
});
