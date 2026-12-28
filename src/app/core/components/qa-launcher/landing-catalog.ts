import type { TQaPage, TQaPreview, TQaTarget } from '@/app/shared/types/environment.type';
import { publicPageId, publicPath, type QaRequest } from './qa-context';

const identifier = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const project = /^[a-z][a-z0-9-]{0,49}$/;
const types: readonly TQaTarget['type'][] = ['text', 'link', 'button', 'interaction-scope'];

function shape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 80 && !/[<>\p{C}]/u.test(value);
}

function validSummary(item: unknown, current = false): item is { id: string; title: string; path: string } {
  return shape(item, current ? ['id', 'title', 'path', 'controls'] : ['id', 'title', 'path'])
    && typeof item['id'] === 'string' && identifier.test(item['id'])
    && label(item['title']) && publicPath(item['path']);
}

function validControl(item: unknown): item is TQaTarget {
  return shape(item, ['id', 'type', 'label']) && typeof item['id'] === 'string'
    && item['id'] !== 'page' && identifier.test(item['id']) && label(item['label'])
    && types.some(type => item['type'] === type);
}

/** Reconcile the public board projection with the current site's static, unauthenticated routes. */
export function readLanding(request: QaRequest, data: unknown): TQaPreview | null {
  if (request.settings.mode !== 'testing' || !shape(data, ['domain', 'project', 'page', 'pages'])) return null;
  const { domain, project: slug, page, pages } = data;
  if (domain !== request.domain || typeof slug !== 'string' || !project.test(slug)
    || !validSummary(page, true) || page.path !== request.path
    || !Array.isArray(pages) || !pages.length || pages.length > 25) return null;
  const controls = (page as { controls?: unknown }).controls;
  if (!Array.isArray(controls) || controls.length > 20 || !controls.every(validControl)
    || new Set(controls.map(control => control.id)).size !== controls.length) return null;

  const ids = new Set<string>();
  const paths = new Set<string>();
  const approved: TQaPage[] = [];
  for (const item of pages) {
    if (!validSummary(item) || ids.has(item.id) || paths.has(item.path)) return null;
    paths.add(item.path);
    ids.add(item.id);
    const pageId = publicPageId(request.site, item.path);
    if (!pageId) continue;
    const current = item.path === request.path;
    if (current && (pageId !== request.pageId || item.id !== page.id || item.title !== page.title)) return null;
    approved.push({ path: item.path, pageId, alias: item.id, label: item.title, targets: current ? controls : [] });
  }
  if (!approved.some(item => item.path === request.path)) return null;
  return { ...request.settings, domain, project: slug, pages: approved };
}

export async function loadLanding(request: QaRequest, signal: AbortSignal): Promise<TQaPreview | null> {
  if (signal.aborted) return null;
  if (request.settings.mode === 'local') return request.settings;
  const url = new URL('/api/landing', request.settings.portal);
  url.searchParams.set('domain', request.domain);
  url.searchParams.set('path', request.path);
  try {
    const response = await fetch(url, {
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      cache: 'no-store', mode: 'cors', signal,
    });
    if (signal.aborted || response.status !== 200 || response.redirected) return null;
    const data: unknown = await response.json();
    return signal.aborted ? null : readLanding(request, data);
  } catch {
    return null;
  }
}
