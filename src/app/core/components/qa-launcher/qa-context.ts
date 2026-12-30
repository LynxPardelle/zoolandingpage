import type { TDraftAuthRuntimeConfig, TDraftSiteRouteEntry, TPageConfigPayload } from '@/app/shared/types/config-payloads.types';
import type { TEnvironment, TQaPage, TQaPreview, TQaSettings } from '@/app/shared/types/environment.type';

import { readPin, validPin, type QaPin } from './qa-pin';

export type QaContext = { preview: TQaPreview; page: TQaPage; pin?: QaPin; map?: true };

type PreviewEnvironment = Pick<TEnvironment, 'production' | 'development' | 'drafts' | 'qaPreview'>;
export type QaSiteRoutes = {
  routes: readonly { path?: string; pageId?: string; auth?: unknown }[];
  notFoundPageId?: string;
  runtime?: { auth?: Partial<Pick<TDraftAuthRuntimeConfig, 'loginPageId' | 'logoutPageId' | 'accountPageId'
    | 'callbackPageId' | 'loginPath' | 'logoutPath' | 'redirectPath'>> };
};
type Site = QaSiteRoutes & { domain: string; routes: readonly TDraftSiteRouteEntry[] };
type Page = Pick<TPageConfigPayload, 'domain' | 'pageId'>;
type Requested = { settings: TQaSettings; domain: string; path: string };
export type QaRequest = Requested & { site: Site; pageId: string };

const domainName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// Mirror the board's private-path filter before sending even the catalog lookup.
const privatePath = /(?:^|[/-])(?:login|logout|mfa|otp|2fa|token|verificar|verify|sign-in|sign-up|iniciar-sesion|register|captcha|usuarios?|auth|admin|cuenta|account|password|contrasena|checkout|pagos?|payment|perfil|profile|oauth|signin|signup|registro|recuperar|sesion|private|privado|billing|acceso|callback|reset|dashboard|carrito)(?=$|[/-])|[0-9]{8}|[0-9a-f]{24}/;
export function publicPath(path: unknown): path is string {
  return typeof path === 'string' && path.length <= 200 && !privatePath.test(path)
    && (path === '/' || /^(?:\/[a-z][a-z0-9-]*)+$/.test(path));
}

export function publicPageId(site: QaSiteRoutes, path: string): string | null {
  const routes = site.routes.filter(route => route.path === path);
  if (routes.length !== 1 || routes[0].auth || routes[0].pageId === site.notFoundPageId) return null;
  const auth = site.runtime?.auth;
  if (auth && ([auth.loginPageId, auth.logoutPageId, auth.callbackPageId, auth.accountPageId].includes(routes[0].pageId)
    || [auth.loginPath, auth.logoutPath, auth.redirectPath].some(value => value?.split(/[?#]/)[0] === path))) return null;
  return routes[0].pageId || null;
}

/** Only a build-time origin and a reviewed route may opt in. Never forward the host URL. */
export function requestedPreview(env: PreviewEnvironment, location: URL): Requested | null {
  const preview = env.qaPreview;
  if (!preview || location.origin !== preview.origin || location.username || location.password) return null;
  if (location.href.includes('#') && (preview.mode !== 'testing'
    || (location.hash !== '#qa-map' && !readPin(location.hash)))) return null;
  const query = location.searchParams;
  if (!location.search.slice(1).split('&').includes('qa=send') || query.getAll('qa').length !== 1) return null;
  const domain = query.get('draftDomain');
  const path = location.pathname;
  if (!domain || domain.length > 253 || !domainName.test(domain)
    || /\.(?:localhost|internal|local|invalid)$/.test(domain) || !publicPath(path)) return null;
  if (preview.mode === 'testing') {
    if (!env.production || env.development || env.drafts.enabled || query.size !== 2 || /^\/api(?:\/|$)/.test(path)
      || !['?draftDomain=' + domain + '&qa=send', '?qa=send&draftDomain=' + domain].includes(location.search)
      || location.origin !== 'https://test.zoolandingpage.com.mx'
      || preview.portal !== 'https://qa-test.zooberiahsystems.com/report') return null;
    return { settings: preview, domain, path };
  }
  if (preview.mode !== 'local' || env.production || !env.development || !env.drafts.enabled
    || location.hostname !== '127.0.0.1') return null;
  for (const key of query.keys()) {
    if (!['qa', 'draftDomain', 'draftPageId', 'lang'].includes(key) || query.getAll(key).length !== 1) return null;
  }
  const page = preview.pages.find((item) => item.path === location.pathname);
  if (!page || query.get('draftDomain') !== preview.domain
    || (query.has('draftPageId') && query.get('draftPageId') !== page.pageId)
    || (query.has('lang') && query.get('lang') !== 'es')) return null;
  return { settings: preview, domain, path };
}

export function qaRequest(env: PreviewEnvironment, location: URL, site: Site | null, current: Page | null): QaRequest | null {
  const requested = requestedPreview(env, location);
  if (!requested || current?.domain !== requested.domain || site?.domain !== requested.domain) return null;
  const pageId = publicPageId(site, requested.path);
  if (!pageId || pageId !== current.pageId) return null;
  return { ...requested, site, pageId };
}

export function resolveQaContext(
  env: PreviewEnvironment,
  location: URL,
  site: Site | null,
  current: Page | null,
  catalog?: TQaPreview,
): QaContext | null {
  const request = qaRequest(env, location, site, current);
  if (!request) return null;
  const { settings, domain, path, pageId } = request;
  const preview = settings.mode === 'local' ? settings : catalog;
  if (!preview || preview.mode !== settings.mode || preview.domain !== domain
    || preview.origin !== settings.origin || preview.portal !== settings.portal) return null;
  const page = preview.pages.find(item => item.path === path && item.pageId === pageId);
  if (!page) return null;
  if (location.hash === '#qa-map') return { preview, page, map: true };
  const pin = readPin(location.hash);
  if (pin && pin.target !== 'page' && !page.targets.some(item => item.id === pin.target)) return null;
  return pin ? { preview, page, pin } : { preview, page };
}

/** Rebuild known preview links, never copy parameters supplied by the visitor. */
export function previewLink(preview: TQaPreview, page: TQaPage, enabled: boolean): string {
  const url = new URL(page.path, preview.origin);
  url.searchParams.set('draftDomain', preview.domain);
  if (enabled) url.searchParams.set('qa', 'send');
  return url.href;
}

export function reportDestination({ preview, page }: QaContext, target: string, width: number, pin?: QaPin): string | null {
  if (!Number.isInteger(width) || width < 200 || width > 10000) return null;
  if (pin && (pin.target !== target || !validPin(pin))) return null;
  if (target !== 'page' && !page.targets.some((candidate) => candidate.id === target)) return null;
  const portal = new URL(preview.portal);
  if (portal.pathname !== '/report' || portal.username || portal.password || portal.search || portal.hash) return null;
  if (preview.mode === 'local') {
    if (portal.hostname !== '127.0.0.1' || portal.port !== '4330' || portal.protocol !== 'http:') return null;
  } else if (preview.mode !== 'testing' || portal.origin !== 'https://qa-test.zooberiahsystems.com') return null;
  portal.search = new URLSearchParams({
    project: preview.project, page: page.alias, target, width: String(width),
  }).toString();
  if (pin) {
    portal.searchParams.set('pinX', String(pin.x));
    portal.searchParams.set('pinY', String(pin.y));
    portal.searchParams.set('pinWidth', String(pin.width));
    portal.searchParams.set('pinHeight', String(pin.height));
  }
  return portal.href;
}
