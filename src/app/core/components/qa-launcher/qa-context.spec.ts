import { environment as local } from '@/environments/environment';
import { environment as hosted } from '@/environments/environment.testing';
import { environment as production } from '@/environments/environment.prod';
import { previewLink, reportDestination, requestedPreview, resolveQaContext } from './qa-context';
import { pinLocation, placePin, readPin, validPin } from './qa-pin';

describe('Development QA context', () => {
  const qaPreview = local.qaPreview;
  if (qaPreview?.mode !== 'local') throw new Error('Tests require the offline catalog.');
  const env = { development: true, production: false, drafts: { enabled: true, basePath: 'drafts' }, qaPreview };
  const domain = qaPreview.domain;
  const pageId = 'default';
  const site = { domain, routes: [{ path: '/', pageId }] };
  const current = { domain, pageId };
  const base = qaPreview.origin + '/?draftDomain=' + domain + '&draftPageId=default&qa=send';
  const resolve = (href: string) => resolveQaContext(env, new URL(href), site, current);

  it('uses only approved identifiers with the actual originating width', () => {
    const home = resolve(base)!;
    expect(reportDestination(home, 'heroPrimaryAction', 390)).toBe(
      qaPreview.portal + '?project=zooberiah&page=home&target=heroPrimaryAction&width=390',
    );
    expect(reportDestination(home, 'landingApply', 1440)).toBeNull();
    expect(reportDestination(home, 'page&next=other', 1440)).toBeNull();
    for (const width of [NaN, 199, 200.5, 10001]) expect(reportDestination(home, 'page', width)).toBeNull();
  });

  it('rejects inactive builds and projects, route mismatches, stale or private pages', () => {
    const url = new URL(base);
    expect(resolveQaContext({ ...env, production: true }, url, site, current)).toBeNull();
    expect(resolveQaContext({ ...env, qaPreview: undefined }, url, site, current)).toBeNull();
    expect(resolveQaContext({ ...env, development: false }, url, site, current)).toBeNull();
    expect(resolveQaContext(env, url, null, current)).toBeNull();
    expect(resolveQaContext(env, url, site, { domain, pageId: 'private' })).toBeNull();
    expect(resolveQaContext(env, url, site, { domain: 'other.test', pageId })).toBeNull();
    const privateSite = { domain, routes: [{ path: '/', pageId, auth: { required: true } }] };
    expect(resolveQaContext(env, url, privateSite, current)).toBeNull();
    expect(resolveQaContext(env, url, { domain, routes: [...site.routes, ...site.routes] }, current)).toBeNull();
  });

  it('requires an unambiguous opt-in on the approved origin without extra URL data', () => {
    for (const href of [
      base.replace('&qa=send', ''), base.replace('qa=send', 'qa=sending'), base.replace('send', '%73end'),
      base.replace('4331', '4332'), base + '&qa=send', base + '&next=other', base + '#other',
      base.replace('default', 'admin'), base.replace('/?', '/private?'), base + '&draftPageId=default',
    ]) expect(resolve(href)).withContext(href).toBeNull();
  });

  it('identifies a form by its registered ID without using form values', () => {
    const path = '/sitios-web';
    const pageId = 'sitios-web';
    const url = new URL(path + '?draftDomain=' + domain + '&qa=send', qaPreview.origin);
    const sites = resolveQaContext(env, url, { domain, routes: [{ path, pageId }] }, { domain, pageId })!;
    expect(reportDestination(sites, 'landingFilters', 1440)).toBe(
      qaPreview.portal + '?project=zooberiah&page=sites&target=landingFilters&width=1440',
    );
  });
});

describe('Hosted QA preview', () => {
  const preview = {
    ...hosted.qaPreview!, domain: 'example.test', project: 'another-project',
    pages: [
      { alias: 'home', path: '/', label: 'Inicio', pageId: 'landing', targets: [] },
      { alias: 'shop', path: '/shop', label: 'Tienda', pageId: 'catalog', targets: [] },
    ],
  };
  const site = { domain: preview.domain, routes: preview.pages };
  const base = preview.origin + '/?draftDomain=example.test&qa=send';
  const page = { ...preview.pages[0], targets: [{ id: 'buy', type: 'button' as const, label: 'Comprar' }] };
  const current = { domain: preview.domain, pageId: page.pageId };
  const pin = { target: 'buy', x: 0, y: 10000, width: 120, height: 44 };

  it('normalizes the complete document including the scrolled portion', () => {
    const box = { left: -100, top: -2000, width: 800, height: 10000 };
    const point = placePin('page', box, 300, 500)!;
    expect(point).toEqual({ target: 'page', x: 5000, y: 2500, width: 800, height: 10000 });
    expect(pinLocation(point, box)).toEqual({ x: 300, y: 500 });
    expect(pinLocation(point, { ...box, top: 0, height: 2000 })).toEqual({ x: 300, y: 500 });
  });

  it('uses the selected control bounds without clipping either edge', () => {
    const box = { left: 300, top: 230, width: 120, height: 44 };
    expect(placePin('buy', box, 300, 274)).toEqual(pin);
    expect(placePin('buy', box, 420, 230)).toEqual({ ...pin, x: 10000, y: 0 });
    expect(placePin('buy', box, 200, 230)).toBeNull();
    expect(placePin('buy', { ...box, width: 0 }, 300, 250)).toBeNull();
  });

  it('does not add coordinates to list selections or trust foreign or partial inputs', () => {
    const url = preview.portal + '?project=another-project&page=home&target=buy&width=390';
    const ctx = { preview, page, pin };
    expect(reportDestination(ctx, 'buy', 390)).toBe(url);
    expect(reportDestination(ctx, 'buy', 390, pin)).toBe(url + '&pinX=0&pinY=10000&pinWidth=120&pinHeight=44');
    expect(reportDestination(ctx, 'page', 390, pin)).toBeNull();
    expect(reportDestination(ctx, 'other', 390, { ...pin, target: 'other' })).toBeNull();
    for (const change of [
      { x: -1 }, { x: 0.1 }, { y: 10001 }, { height: 0 }, { height: 200001 }, { width: 0 },
      { width: 10001 }, { x: Number.NaN }, { y: Infinity }, { target: 'buy&x=' },
    ]) {
      expect(validPin({ ...pin, ...change })).toBeFalse();
      expect(reportDestination(ctx, 'buy', 390, { ...pin, ...change })).toBeNull();
    }
  });

  it('restores only a known board control or the page on the verified testing host', () => {
    const context = (hash: string) => resolveQaContext(hosted, new URL(base + hash), site, current, { ...preview, pages: [page] });
    expect(context('#pin=buy,0,10000,120,44')?.pin).toEqual(pin);
    expect(context('#pin=page,0,10000,10000,200000')?.pin?.target).toBe('page');
    expect(context('#pin=unknown,0,10000,120,44')).toBeNull();
    expect(requestedPreview(production, new URL(base + '#pin=page,0,0,1,1'))).toBeNull();
    expect(requestedPreview(hosted, new URL(base.replace('&qa=send', '') + '#pin=page,0,0,1,1'))).toBeNull();
  });

  it('rejects fragments with surplus data, alternate encodings, leading zeros or illegal ranges', () => {
    for (const hash of [
      '#', '#other', '#pin=x,1,2,3', '#pin=x,01,2,3,4', '#pin=x,1,2,3,4&private',
      '#pin=page,-1,1,1,1', '#pin=page,0,0,0,1', '#pin=page,0,0,10001,1',
      '#pin=page,10001,0,1,1', '#pin=buy%2C0,0,1,1', '#pin=x,1,2,3,4,5', '#pin=page,0,0,1,200001',
    ]) {
      expect(readPin(hash)).toBeNull();
      expect(requestedPreview(hosted, new URL(base + hash))).withContext(hash).toBeNull();
    }
  });

  for (const page of preview.pages) {
    it('preserves the selected route on entering and leaving ' + page.alias, () => {
      const clean = 'https://test.zoolandingpage.com.mx' + page.path + '?draftDomain=example.test';
      const url = new URL(clean + '&qa=send');
      expect(previewLink(preview, page, false)).toBe(clean);
      expect(previewLink(preview, page, true)).toBe(url.href);
      const current = { domain: preview.domain, pageId: page.pageId };
      expect(resolveQaContext(hosted, url, site, current)).toBeNull();
      const context = resolveQaContext(hosted, url, site, current, preview)!;
      expect(context.page).toBe(page);
      expect(requestedPreview(hosted, new URL(clean))).toBeNull();
      expect(resolveQaContext(production, url, site, current)).toBeNull();
      expect(resolveQaContext(local, url, site, current)).toBeNull();
      expect(reportDestination(context, 'page', 390)).toBe(
        'https://qa-test.zooberiahsystems.com/report?project=another-project&page=' + page.alias + '&target=page&width=390',
      );
      for (const portal of ['https://other.test/report', preview.portal + '?name=example', preview.portal + '#test']) {
        expect(reportDestination({ preview: { ...preview, portal }, page }, 'page', 390)).toBeNull();
      }
    });
  }

  it('ignores non-canonical origins, unexpected selectors, private parameters and unapproved pages', () => {
    const base = previewLink(preview, preview.pages[0], true);
    for (const candidate of [
      base.replace('https:', 'http:'), base.replace('test.', ''), base.replace('test.', 'alias.'),
      base.replace('/?', '/blog/:article?'), base + '&qa=send', base + '&qa=other', base + '&lang=en',
      base.replace('qa=send', 'QA=send'), base + '&target=other', base + '&draftDomain=other.test',
      base.replace('example.test', '127.0.0.1'), base + '#anchor', base + '&draftPageId=landing',
      base.replace('qa=send', 'qa=%73end'), base.replace('example.test', 'other.test%2Fprofile'),
      base.replace('example.test', 'other.internal'), base.replace('/?', '/tienda/checkout?'),
      base.replace('/?', '/admin-panel?'), base.replace('/?', '/order-12345678?'),
    ]) expect(requestedPreview(hosted, new URL(candidate))).withContext(candidate).toBeNull();
  });
});
