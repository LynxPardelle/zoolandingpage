import type { TDraftSiteRouteEntry, TPageConfigPayload } from '@/app/shared/types/config-payloads.types';
import type { TEnvironment, TQaPage, TQaPreview } from '@/app/shared/types/environment.type';

export type QaContext = { preview: TQaPreview; page: TQaPage };

type PreviewEnvironment = Pick<TEnvironment, 'production' | 'development' | 'drafts' | 'qaPreview'>;

/** Only a build-time origin and a reviewed route may opt in. Never forward the host URL. */
export function requestedPreview(env: PreviewEnvironment, location: URL): QaContext | null {
  const preview = env.qaPreview;
  if (!preview || location.origin !== preview.origin || location.hash || location.username || location.password) return null;
  if (preview.mode === 'local') {
    if (env.production || !env.development || !env.drafts.enabled || location.hostname !== '127.0.0.1') return null;
  } else if (preview.mode !== 'testing' || !env.production || env.development || env.drafts.enabled
    || location.origin !== 'https://test.zoolandingpage.com.mx') return null;
  const query = location.searchParams;
  if (!location.search.slice(1).split('&').includes('qa=send') || query.getAll('qa').length !== 1) return null;
  for (const key of query.keys()) {
    if (!['qa', 'draftDomain', 'draftPageId', 'lang'].includes(key) || query.getAll(key).length !== 1) return null;
  }
  const page = preview.pages.find((item) => item.path === location.pathname);
  if (!page || query.get('draftDomain') !== preview.domain
    || (query.has('draftPageId') && query.get('draftPageId') !== page.pageId)
    || (query.has('lang') && query.get('lang') !== 'es')) return null;
  return { preview, page };
}

export function resolveQaContext(
  env: PreviewEnvironment,
  location: URL,
  site: { domain: string; routes: readonly TDraftSiteRouteEntry[] } | null,
  current: Pick<TPageConfigPayload, 'domain' | 'pageId'> | null,
): QaContext | null {
  const requested = requestedPreview(env, location);
  if (!requested) return null;
  const { preview, page } = requested;
  if (current?.domain !== preview.domain || current.pageId !== page.pageId || site?.domain !== preview.domain) return null;
  const routes = site.routes.filter((route) => route.path === page.path);
  if (routes.length !== 1 || routes[0].auth || routes[0].pageId !== page.pageId) return null;
  return requested;
}

/** Rebuild known preview links, never copy parameters supplied by the visitor. */
export function previewLink(preview: TQaPreview, page: TQaPage, enabled: boolean): string {
  const url = new URL(page.path, preview.origin);
  url.searchParams.set('draftDomain', preview.domain);
  if (enabled) url.searchParams.set('qa', 'send');
  return url.href;
}

export function reportDestination({ preview, page }: QaContext, target: string, width: number): string | null {
  if (!Number.isInteger(width) || width < 200 || width > 10000) return null;
  if (target !== 'page' && !page.targets.some((candidate) => candidate.id === target)) return null;
  const portal = new URL(preview.portal);
  if (portal.pathname !== '/report' || portal.username || portal.password || portal.search || portal.hash) return null;
  if (preview.mode === 'local') {
    if (portal.hostname !== '127.0.0.1' || portal.port !== '4330' || portal.protocol !== 'http:') return null;
  } else if (preview.mode !== 'testing' || portal.origin !== 'https://qa-test.zooberiahsystems.com') return null;
  portal.search = new URLSearchParams({
    project: preview.project, page: page.alias, target, width: String(width),
  }).toString();
  return portal.href;
}
