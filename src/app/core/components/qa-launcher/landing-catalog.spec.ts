import { environment as hosted } from '@/environments/environment.testing';
import { environment as local } from '@/environments/environment';
import { loadLanding, readLanding } from './landing-catalog';
import { qaRequest, reportDestination, resolveQaContext } from './qa-context';

describe('Hosted landing catalog', () => {
  const domain = 'second.example.test';
  const url = new URL('https://test.zoolandingpage.com.mx/categories/all?draftDomain=' + domain + '&qa=send');
  const current = { domain, pageId: 'catalogue' };
  const site = {
    domain, notFoundPageId: 'missing', routes: [
      { path: '/categories/all', pageId: 'catalogue' }, { path: '/', pageId: 'default' },
      { path: '/member', pageId: 'account', auth: { required: true } },
      { path: '/missing', pageId: 'missing' }, { path: '/category/:id', pageId: 'category' },
    ],
  };
  const request = qaRequest(hosted, url, site, current)!;
  const first = { id: 'summary', title: 'Inicio', path: '/' };
  const active = { id: 'products', title: 'Productos', path: '/categories/all' };
  const control = { id: 'buy_cta', type: 'button', label: 'Comprar' };
  const data = {
    domain, project: 'second-store',
    page: { ...active, controls: [control] },
    pages: [first, active, { id: 'private', title: 'Cuenta', path: '/member' },
      { id: 'other', title: 'Otra', path: '/unknown' }, { id: 'absent', title: 'Ausente', path: '/missing' }],
  };

  it('queries only the registered domain and static public path without credentials or referrer', async () => {
    const fetcher = spyOn(window, 'fetch').and.resolveTo(Response.json(data));
    const controller = new AbortController();
    const catalog = await loadLanding(request, controller.signal);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetcher.calls.mostRecent().args;
    expect(String(endpoint)).toBe('https://qa-test.zooberiahsystems.com/api/landing?domain=second.example.test&path=%2Fcategories%2Fall');
    expect(init).toEqual({
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      cache: 'no-store', mode: 'cors', signal: controller.signal,
    });
    expect(catalog?.pages.map(item => item.path)).toEqual(['/', '/categories/all']);
    const context = resolveQaContext(hosted, url, site, current, catalog!)!;
    expect(context.page.pageId).toBe('catalogue');
    expect(reportDestination(context, 'buy_cta', 390)).toBe(
      'https://qa-test.zooberiahsystems.com/report?project=second-store&page=products&target=buy_cta&width=390',
    );
    expect(reportDestination(context, 'unregistered', 390)).toBeNull();
  });

  it('never starts for ambiguous, authenticated, unavailable or dynamic routes', () => {
    for (const [path, pageId] of [['/member', 'account'], ['/missing', 'missing'], ['/category/shoes', 'category']]) {
      expect(qaRequest(hosted, new URL(path + url.search, url), site, { domain, pageId })).toBeNull();
    }
    expect(qaRequest(hosted, url, { domain, routes: [...site.routes, ...site.routes] }, current)).toBeNull();
    expect(qaRequest(hosted, url, site, { ...current, domain: 'unrelated.test' })).toBeNull();
    expect(qaRequest(hosted, url, site, { ...current, pageId: 'other' })).toBeNull();
  });

  it('requires a unique match and rejects oversized, malformed or unreviewed configuration', () => {
    for (const candidate of [
      {}, { ...data, project: 'bad_alias' }, { ...data, domain: 'foreign.test' },
      { ...data, portal: 'https://other.test' }, { ...data, pages: [first] },
      { ...data, pages: [active, active] }, { ...data, pages: [active, { ...first, id: active.id }] },
      { ...data, pages: [active, { ...first, path: '//other.test' }] },
      { ...data, page: { ...data.page, title: 'Mismatch' } },
      { ...data, pages: Array.from({ length: 26 }, (_, i) => ({ ...first, id: 'p' + i, path: '/p' + i })) },
      ...[[{ ...control, id: 'page' }], [{ ...control, type: 'input' }], [{ ...control, id: 'a?b' }],
        [{ ...control, label: 'x'.repeat(81) }], [control, control],
        Array.from({ length: 21 }, (_, i) => ({ ...control, id: 'cta' + i }))].map(controls =>
          ({ ...data, page: { ...active, controls } })),
    ]) expect(readLanding(request, candidate)).toBeNull();
  });

  it('retains whole-page review with zero controls and honors the inclusive limits', () => {
    const catalog = readLanding(request, { ...data, page: { ...active, controls: [] } })!;
    const context = resolveQaContext(hosted, url, site, current, catalog)!;
    expect(context.page.targets.length).toBe(0);
    expect(reportDestination(context, 'page', 1440)).toContain('&target=page&width=1440');
    const controls = Array.from({ length: 20 }, (_, i) => ({ ...control, id: 'cta' + i }));
    const pages = [active, ...Array.from({ length: 24 }, (_, i) => ({ ...first, id: 'p' + i, path: '/p' + i }))];
    expect(readLanding(request, { ...data, pages, page: { ...active, controls } })?.pages[0].targets.length).toBe(20);
  });

  it('ignores errors, missing registrations, redirects and stale responses', async () => {
    const fetcher = spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 404 }));
    const controller = new AbortController();
    expect(await loadLanding(request, controller.signal)).toBeNull();
    fetcher.and.rejectWith(new Error('offline'));
    expect(await loadLanding(request, controller.signal)).toBeNull();
    fetcher.and.resolveTo(new Response('invalid JSON'));
    expect(await loadLanding(request, controller.signal)).toBeNull();
    const redirect = Response.json(data);
    Object.defineProperty(redirect, 'redirected', { value: true });
    fetcher.and.resolveTo(redirect);
    expect(await loadLanding(request, controller.signal)).toBeNull();
    fetcher.and.resolveTo(Response.json(data));
    const pending = loadLanding(request, controller.signal);
    controller.abort();
    expect(await pending).toBeNull();
    expect(await loadLanding(request, controller.signal)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('never queries a remote catalog for a local rehearsal', async () => {
    const fetcher = spyOn(window, 'fetch');
    const domain = 'zooberiahsystems.com';
    const site = { domain, routes: [{ path: '/', pageId: 'default' }] };
    const location = new URL('http://127.0.0.1:4331/?draftDomain=' + domain + '&qa=send');
    const scope = qaRequest(local, location, site, { domain, pageId: 'default' })!;
    if (scope.settings.mode !== 'local') throw new Error('Expected a local fixture.');
    expect(await loadLanding(scope, new AbortController().signal)).toBe(scope.settings);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
