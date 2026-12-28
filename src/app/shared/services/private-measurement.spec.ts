import { createPrivateMeasurement } from './private-measurement';

describe('consent-only site measurement', () => {
  const id = 'G-TEST000001';
  function setup() {
    const target: Record<string, unknown> = {};
    const detached = document.implementation.createHTMLDocument('Untrusted document title');
    const location = new URL('https://example.test/registro-de-marca');
    const deleted: string[] = [];
    const local = {
      defaultView: target, location, title: detached.title, documentElement: detached.documentElement,
      head: detached.head, scripts: detached.scripts, createElement: detached.createElement.bind(detached),
      referrer: 'https://www.google.com/search?q=untrusted',
      set cookie(cookie: string) { deleted.push(cookie); },
    } as unknown as Document;
    const path = jasmine.createSpy('getPath').and.callFake(() => location.pathname);
    const measure = createPrivateMeasurement(local, id, path);
    const commands = () => ((target['zlpMeasurementLayer'] ?? []) as IArguments[]).map(c => Array.from(c));
    const events = () => commands().filter(c => c[0] === 'event');
    return { local, location, target, path, measure, deleted, commands, events };
  }

  it('does not read a page, create a queue, add a tag or replay events before consent', () => {
    const { local, target, measure, path, events } = setup();
    measure.page();
    measure.record('whatsapp_click');
    expect(path).not.toHaveBeenCalled();
    expect(Object.keys(target)).toEqual([]);
    expect(local.scripts.length).toBe(0);
    measure.grant();
    measure.grant();
    expect(local.scripts.length).toBe(1);
    expect(events().map(c => c[1])).toEqual(['page_view']);
  });

  it('uses an isolated layer, denies ads and sends only manually named events to one GA4 ID', () => {
    const { local, target, measure, commands, events } = setup();
    const prior = [{ event: 'other_event' }];
    target['dataLayer'] = prior;
    measure.grant();
    expect(target['dataLayer']).toEqual(prior);
    expect(local.scripts[0].referrerPolicy).toBe('no-referrer');
    expect(local.scripts[0].src).toBe('https://www.googletagmanager.com/gtag/js?id=' + id + '&l=zlpMeasurementLayer');
    expect(commands()[0]).toEqual(['consent', 'default', jasmine.objectContaining({
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted',
    })]);
    expect(commands()).toContain(['config', id, jasmine.objectContaining({
      send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
    })]);
    measure.record('whatsapp_click');
    measure.record('appointment_open');
    measure.record('appointment_booked');
    measure.record('arbitrary' as 'appointment_booked');
    expect(events().map(c => c[1])).toEqual(['page_view', 'whatsapp_click', 'appointment_open', 'appointment_booked']);
    for (const command of events()) expect(command[2]).toEqual(jasmine.objectContaining({ send_to: id }));
  });

  it('sends the five fixed calculator names with exactly the filtered page context', () => {
    const { local, location, measure, events } = setup();
    const names = ['calculator_view', 'calculator_start', 'calculator_complete',
      'calculator_result_view', 'calculator_whatsapp_click'] as const;
    location.search = '?amount=untrusted&year=untrusted&contact=untrusted';
    location.hash = 'untrusted';
    for (const name of names) measure.record(name);
    measure.grant();
    local.scripts[0].dispatchEvent(new Event('load'));
    for (const name of names) measure.record(name);
    measure.record('calculator_untrusted' as 'calculator_start');
    expect(events().map(row => row[1])).toEqual(['page_view', ...names]);
    expect(JSON.stringify(events())).not.toContain('untrusted');
    for (const row of events().slice(1)) expect(row[2]).toEqual(events()[0][2]);
    measure.revoke();
    for (const name of names) measure.record(name);
    expect(events().length).toBe(6);
  });

  it('deduplicates consecutive views by public path and selected language, including back navigation', () => {
    const { local, location, measure, events } = setup();
    local.documentElement.lang = 'es-MX';
    measure.grant();
    location.search = '?utm_source=google';
    measure.page();
    location.search = '?lang=en';
    local.documentElement.lang = 'en';
    measure.page();
    measure.page();
    location.pathname = '/contacto';
    measure.page();
    location.pathname = '/registro-de-marca';
    measure.page();
    expect(events().map(c => (c[2] as { language: string }).language)).toEqual(['es', 'en', 'en', 'en']);
  });

  it('disables automatic views and sets only the safe location before tag initialization', () => {
    const { local, location, measure, commands, events } = setup();
    local.documentElement.lang = 'en';
    location.search = '?lang=en&anything=untrusted';
    location.hash = 'untrusted';
    measure.grant();
    const queue = commands();
    const init = queue.findIndex(c => c[0] === 'js');
    expect(init).toBeGreaterThan(0);
    expect(queue[init - 1]).toEqual(['set', jasmine.objectContaining({
      page_location: 'https://example.test/registro-de-marca?lang=en', send_page_view: false,
      allow_google_signals: false, allow_ad_personalization_signals: false,
    })]);
    expect(queue[init + 1]).toEqual(['config', id, jasmine.objectContaining({ send_page_view: false })]);
    expect(JSON.stringify(queue)).not.toContain('untrusted');
    expect(events().map(c => c[1])).toEqual(['page_view']);
  });

  it('prefers the rendered route language and keeps language-bound paths canonical', () => {
    const { local, location, path, events } = setup();
    location.pathname = '/offices/eng';
    location.search = '?lang=zh';
    local.documentElement.lang = 'zh';
    const measure = createPrivateMeasurement(local, id, path, () => ({ language: 'en', fixed: true }));
    measure.grant();
    measure.record('whatsapp_click');
    expect(events().length).toBe(2);
    for (const event of events()) expect(event[2]).toEqual(jasmine.objectContaining({
      page_location: 'https://example.test/offices/eng', language: 'en',
    }));
  });

  it('drops sensitive input, arbitrary campaign tags, click IDs, hashes and referrer paths', () => {
    const { local, location, measure, commands, events } = setup();
    local.documentElement.lang = 'zh';
    location.search = '?lang=zh&utm_campaign=mx01&utm_medium=paid_social&utm_source=instagram&utm_term=untrusted&gclid=untrusted&anything=untrusted';
    location.hash = 'untrusted';
    measure.grant();
    expect(events()[0][2]).toEqual(jasmine.objectContaining({
      page_referrer: 'https://www.google.com/', language: 'zh',
      campaign_source: 'instagram', campaign_medium: 'paid_social', campaign_name: 'mx01',
    }));
    location.search = '?utm_source=untrusted&utm_medium=untrusted&utm_campaign=untrusted';
    measure.record('appointment_open');
    expect(JSON.stringify(commands()).toLowerCase()).not.toContain('untrusted');
  });

  it('never loads a tag for invalid destinations or records an unapproved page', () => {
    const { local, path, measure, events } = setup();
    createPrivateMeasurement(local, 'AW-INVALID', path).grant();
    path.and.returnValue('');
    measure.grant();
    measure.record('whatsapp_click');
    expect(local.scripts.length).toBe(0);
    path.and.returnValue('/registro-de-marca');
    measure.page();
    path.and.returnValue('/private?unexpected=1');
    measure.page();
    measure.record('appointment_booked');
    expect(events().length).toBe(1);
  });

  it('disables delivery and clears the GA cookies on revocation, including during loading', () => {
    const { local, target, measure, deleted, events } = setup();
    measure.grant();
    measure.revoke();
    expect(target['ga-disable-' + id]).toBeTrue();
    expect(deleted.some(c => c.startsWith('_ga=') && c.includes('Max-Age=0'))).toBeTrue();
    expect(deleted.some(c => c.startsWith('_ga_TEST000001='))).toBeTrue();
    const before = events().length;
    measure.page();
    measure.record('whatsapp_click');
    expect(events().length).toBe(before);
    measure.grant();
    expect(local.scripts.length).toBe(1);
    expect(target['ga-disable-' + id]).toBeFalse();
    expect(events().map(c => c[1])).not.toContain('whatsapp_click');
  });

  it('keeps a single loaded tag when consent is withdrawn and later restored', () => {
    const { local, target, measure, events, commands } = setup();
    measure.grant();
    local.scripts[0].dispatchEvent(new Event('load'));
    measure.revoke();
    expect(target['ga-disable-' + id]).toBeTrue();
    expect(commands().at(-1)).toEqual(['consent', 'update', jasmine.objectContaining({ analytics_storage: 'denied' })]);
    measure.record('appointment_open');
    measure.grant();
    expect(events().map(c => c[1])).toEqual(['page_view', 'page_view']);
    expect(local.scripts.length).toBe(1);
    expect(commands().filter(c => c[0] === 'config').length).toBe(1);
  });

  it('resumes its own loaded tag on a public return after a protected route', () => {
    const { local, location, target, measure, events, commands, path, deleted } = setup();
    measure.grant();
    local.scripts[0].dispatchEvent(new Event('load'));
    measure.revoke('disconnect');
    expect(deleted).toEqual([]);
    const replacement = createPrivateMeasurement(local, id, path);
    path.and.returnValue('');
    replacement.grant();
    expect(target['ga-disable-' + id]).toBeTrue();
    expect(events().length).toBe(1);
    location.pathname = '/contacto';
    path.and.returnValue('/contacto');
    replacement.page();
    replacement.record('whatsapp_click');
    expect(target['ga-disable-' + id]).toBeFalse();
    expect(commands().filter(c => c[0] === 'consent').at(-1)).toEqual([
      'consent', 'update', jasmine.objectContaining({ analytics_storage: 'granted' }),
    ]);
    expect(events().map(c => c[1])).toEqual(['page_view', 'page_view', 'whatsapp_click']);
    expect(events()[1][2]).toEqual(jasmine.objectContaining({ page_location: 'https://example.test/contacto' }));
    expect(local.scripts.length).toBe(1);
    expect(commands().filter(c => c[0] === 'config').length).toBe(1);
    replacement.revoke();
    expect(deleted.length).toBeGreaterThan(0);
    expect(target['ga-disable-' + id]).toBeTrue();
  });

  it('refuses another stream or a replaced queue when recreating a controller', () => {
    const { local, target, measure, path, events } = setup();
    measure.grant();
    local.scripts[0].dispatchEvent(new Event('load'));
    measure.revoke();
    createPrivateMeasurement(local, 'G-OTHER00001', path).grant();
    expect(events().length).toBe(1);
    expect(target['ga-disable-' + id]).toBeTrue();
    const foreign: unknown[] = [];
    target['zlpMeasurementLayer'] = foreign;
    createPrivateMeasurement(local, id, path).grant();
    expect(foreign.length).toBe(0);
    expect(target['ga-disable-' + id]).toBeTrue();
    expect(local.scripts.length).toBe(1);
  });

  it('never reuses a foreign queue and ignores a failed stale request after another grant', () => {
    const foreign = setup();
    foreign.target['zlpMeasurementLayer'] = [{ event: 'outside' }];
    foreign.measure.grant();
    expect(foreign.local.scripts.length).toBe(0);
    const { local, measure, events } = setup();
    measure.grant();
    const previous = local.scripts[0];
    measure.revoke();
    measure.grant();
    previous.dispatchEvent(new Event('error'));
    measure.record('whatsapp_click');
    expect(events().map(c => c[1])).toEqual(['page_view', 'whatsapp_click']);
    expect(local.scripts.length).toBe(1);
  });

  it('rejects unknown origins, private campaign values and fake language parameters', () => {
    const { local, location, measure, commands, events } = setup();
    Object.defineProperty(local, 'referrer', { value: 'https://www.google.com.untrusted.test/private' });
    location.search = '?utm_source=untrusted&utm_campaign=mx123456&utm_medium=untrusted&lang=untrusted';
    measure.grant();
    expect(events()[0][2]).toEqual(jasmine.objectContaining({ language: 'es', ignore_referrer: true }));
    expect(JSON.stringify(commands())).not.toMatch(/untrusted|mx123456|private/);
  });
});
