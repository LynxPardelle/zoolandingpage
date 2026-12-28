import { qaPreview } from '@/environments/qa-preview';
import { reportDestination, resolveQaContext } from './qa-context';

describe('Development QA context', () => {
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
