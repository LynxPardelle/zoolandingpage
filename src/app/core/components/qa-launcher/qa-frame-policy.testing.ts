import { environment } from '@/environments/environment.testing';
import { publicPageId, requestedPreview, type QaSiteRoutes } from './qa-context';

type Site = Partial<QaSiteRoutes> & { domain?: string };
type Page = { domain?: string; pageId?: string };

/** Fragments are browser-only. Authorize the public document, never the private portal data. */
export function applyReviewFramePolicy(
  headers: Headers, host: string, url: string, site: Site | null, page: Page | null,
): void {
  const origin = 'https://' + host;
  if (environment.qaPreview?.origin !== origin || !url.startsWith('/') || url.includes('#')
    || !Array.isArray(site?.routes) || !page) return;
  const location = new URL(origin + url);
  if (location.href !== origin + url) return;
  const request = requestedPreview(environment, location);
  if (!request || request.domain !== site.domain || request.domain !== page.domain) return;
  const pageId = publicPageId({ routes: site.routes, notFoundPageId: site.notFoundPageId, runtime: site.runtime }, request.path);
  if (!pageId || pageId !== page.pageId) return;
  // Keep any additional policies in force, including a stricter pre-existing frame-ancestors.
  headers.append('Content-Security-Policy', "frame-ancestors 'self' " + new URL(request.settings.portal).origin);
  headers.set('Cache-Control', 'no-store');
}
