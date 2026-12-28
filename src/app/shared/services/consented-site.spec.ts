import { publicMeasurementRoute, startSiteMeasurement } from './consented-site';
import type { TDraftSiteConfigPayload } from '../types/config-payloads.types';

describe('consented site measurement', () => {
  let stop: (() => void) | undefined;
  const key = 'site-measurement-v1';
  const site = {
    domain: 'example.test',
    routes: [{ path: '/', pageId: 'home' }, { path: '/privacy', pageId: 'notice' }],
    runtime: { analytics: { enabled: false }, consentMeasurement: { measurementId: 'G-EXAMPLE001', privacyPath: '/privacy' } },
  } as unknown as TDraftSiteConfigPayload;
  const start = (origin: string) => {
    const handle = startSiteMeasurement(document, site, '', origin);
    stop = handle.dispose;
    return handle;
  };
  beforeEach(() => localStorage.removeItem(key));
  it('uses the catalog path for aliases and rejects private and unknown routes', () => {
    const routes = [...site.routes, { path: '/staff', pageId: 'admin', auth: { required: true } },
      { path: '/404', pageId: 'error' }];
    expect(publicMeasurementRoute(routes, 'error', '/privacy/')?.path).toBe('/privacy');
    expect(publicMeasurementRoute(routes, 'error', '//privacy///')?.path).toBe('/privacy');
    expect(publicMeasurementRoute(routes, 'error', '/unknown/')).toBeUndefined();
    expect(publicMeasurementRoute(routes, 'error', '/staff/')).toBeUndefined();
    expect(publicMeasurementRoute(routes, 'error', '/404/')).toBeUndefined();
  });
  afterEach(() => {
    stop?.();
    localStorage.removeItem(key);
  });
  it('does not offer or load analytics on preview and test origins', () => {
    start('https://preview.example.test');
    expect(document.querySelector('[data-analytics-consent]')).toBeNull();
    expect(document.querySelector('script[src*="zlpMeasurementLayer"]')).toBeNull();
  });
  it('keeps a refusal across visits, exposes settings and updates the language', () => {
    const handle = start('https://example.test');
    handle.update('en');
    const find = (name: string) => document.querySelector<HTMLElement>('[data-analytics-' + name + ']')!;
    expect(find('consent').hidden).toBeFalse();
    expect(find('accept').textContent).toContain('Accept');
    find('deny').click();
    expect(find('consent').hidden).toBeTrue();
    handle.dispose();
    start('https://example.test').update('zh');
    expect(find('consent').hidden).toBeTrue();
    find('settings').click();
    expect(find('consent').hidden).toBeFalse();
    expect(find('deny').textContent).toContain('拒绝');
    expect(document.querySelector('script[src*="zlpMeasurementLayer"]')).toBeNull();
  });
});
