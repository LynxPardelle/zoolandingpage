import type { TDraftSiteRouteEntry, TPageConfigPayload } from '@/app/shared/types/config-payloads.types';
import type { TEnvironment, TQaPage, TQaPreview } from '@/app/shared/types/environment.type';

export type QaContext = { preview: TQaPreview; page: TQaPage };

/** The query may show an affordance. Only locally reviewed configuration selects the destination. */
export function resolveQaContext(
  env: Pick<TEnvironment, 'production' | 'development' | 'drafts' | 'qaPreview'>,
  location: URL,
  site: { domain: string; routes: readonly TDraftSiteRouteEntry[] } | null,
  current: Pick<TPageConfigPayload, 'domain' | 'pageId'> | null,
): QaContext | null {
  const preview = env.qaPreview;
  if (!preview || env.production || !env.development || !env.drafts.enabled) return null;
  if (location.origin !== preview.origin || location.hostname !== '127.0.0.1'
    || location.hash || location.username || location.password) return null;
  const query = location.searchParams;
  if (!location.search.slice(1).split('&').includes('qa=send') || query.getAll('qa').length !== 1) return null;
  for (const key of query.keys()) {
    if (!['qa', 'draftDomain', 'draftPageId', 'lang'].includes(key) || query.getAll(key).length !== 1) return null;
  }
  if (current?.domain !== preview.domain || site?.domain !== preview.domain
    || query.get('draftDomain') !== preview.domain
    || (query.has('draftPageId') && query.get('draftPageId') !== current.pageId)) return null;
  const page = preview.pages.find((item) => item.path === location.pathname && item.pageId === current.pageId);
  if (!page) return null;
  const routes = site.routes.filter((route) => route.path === page.path);
  if (routes.length !== 1 || routes[0].auth || routes[0].pageId !== page.pageId) return null;
  return { preview, page };
}

export function reportDestination({ preview, page }: QaContext, target: string, width: number): string | null {
  if (!Number.isInteger(width) || width < 200 || width > 10000) return null;
  if (target !== 'page' && !page.targets.some((candidate) => candidate.id === target)) return null;
  const portal = new URL(preview.portal);
  if (portal.hostname !== '127.0.0.1' || portal.protocol !== 'http:' || portal.pathname !== '/report'
    || portal.username || portal.password || portal.search || portal.hash) return null;
  portal.search = new URLSearchParams({
    project: preview.project, page: page.alias, target, width: String(width),
  }).toString();
  return portal.href;
}
