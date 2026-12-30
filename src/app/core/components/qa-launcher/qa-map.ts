import type { TQaTarget } from '@/app/shared/types/environment.type';
import { previewLink, type QaContext } from './qa-context';
import { documentBox, pinLocation } from './qa-pin';

type Box = { target: string; x: number; y: number; width: number; height: number };
type Lookup = (target: TQaTarget) => HTMLElement | null;

function coordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10000;
}

/** Only the portal paints markers. The document never receives report content or credentials. */
export function connectReviewMap(win: Window, context: QaContext, lookup: Lookup): () => void {
  const { preview, page, map } = context;
  const parent = win.parent;
  const href = win.location.href;
  const url = new URL(href);
  url.searchParams.sort();
  if (!map || parent === win || preview.mode !== 'testing'
    || url.href !== previewLink(preview, page, true) + '#qa-map') return () => {};
  const origin = new URL(preview.portal).origin;
  const { project } = preview;
  const doc = win.document;
  const events = new AbortController();
  const { signal } = events;
  let connected = false;
  let frame = 0;
  const observed = new Set<HTMLElement>();
  const refresh = () => {
    if (!connected || frame || signal.aborted || win.location.href !== href) return;
    frame = win.requestAnimationFrame(draw);
  };
  const resize = new ResizeObserver(refresh);
  const mutations = new MutationObserver(refresh);

  function visible(target: TQaTarget) {
    const el = lookup(target);
    if (!el || (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) return null;
    const { left, top, width, height } = el.getBoundingClientRect();
    if (!(Math.abs(left) <= 1_000_000 && Math.abs(top) <= 1_000_000
      && width > 0 && width <= 1_000_000 && height > 0 && height <= 1_000_000)) return null;
    return { element: el, box: { target: target.id, x: left, y: top, width, height } };
  }

  function draw() {
    frame = 0;
    if (signal.aborted || win.location.href !== href) return;
    const area = documentBox(win);
    const boxes: Box[] = [{ target: 'page', x: area.left, y: area.top, width: area.width, height: area.height }];
    const current = new Set<HTMLElement>([doc.documentElement, doc.body]);
    for (const target of page.targets) {
      const result = visible(target);
      if (!result) continue;
      current.add(result.element);
      boxes.push(result.box);
    }
    for (const node of observed) {
      if (current.has(node)) continue;
      resize.unobserve(node);
      observed.delete(node);
    }
    for (const node of current) {
      if (observed.has(node)) continue;
      resize.observe(node);
      observed.add(node);
    }
    parent.postMessage({ type: 'qa-map:layout', project, page: page.alias, boxes }, origin);
  }

  win.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== parent || event.origin !== origin || win.location.href !== href) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || !('type' in data)
      || !('project' in data) || data.project !== project || !('page' in data) || data.page !== page.alias) return;
    if (data.type === 'qa-map:connect' && Object.keys(data).length === 3) {
      if (!connected) {
        connected = true;
        win.addEventListener('scroll', refresh, { passive: true, capture: true, signal });
        win.addEventListener('resize', refresh, { signal });
        doc.addEventListener('load', refresh, { capture: true, signal });
        mutations.observe(doc.body, {
          subtree: true, childList: true, attributes: true,
          attributeFilter: ['hidden', 'inert', 'aria-hidden', 'style', 'class', 'id'],
        });
      }
      refresh();
      return;
    }
    if (!connected || data.type !== 'qa-map:locate' || Object.keys(data).length !== 6
      || !('target' in data) || !('px' in data) || !('py' in data)
      || !coordinate(data.px) || !coordinate(data.py)) return;
    const target = page.targets.find(item => item.id === data.target);
    const element = target && visible(target)?.element;
    if (data.target !== 'page' && !element) return;
    element?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const box = element?.getBoundingClientRect() ?? documentBox(win);
    const point = pinLocation({ x: data.px, y: data.py }, box);
    const scroller = doc.body.scrollHeight > doc.documentElement.scrollHeight ? doc.body : win;
    scroller.scrollBy({ top: point.y - win.innerHeight / 2, left: point.x - win.innerWidth / 2, behavior: 'instant' });
    refresh();
  }, { signal });

  return () => {
    events.abort();
    win.cancelAnimationFrame(frame);
    resize.disconnect();
    mutations.disconnect();
  };
}
