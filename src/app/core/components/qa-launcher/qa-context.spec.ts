import { environment as local } from '@/environments/environment';
import { environment as hosted } from '@/environments/environment.testing';
import { environment as production } from '@/environments/environment.prod';
import { previewLink, reportDestination, requestedPreview, resolveQaContext } from './qa-context';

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
