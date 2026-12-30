import { environment as hosted } from '@/environments/environment.testing';
import { environment as local } from '@/environments/environment';
import { environment as production } from '@/environments/environment.prod';
import { requestedPreview, resolveQaContext } from './qa-context';
import { applyReviewFramePolicy } from './qa-frame-policy.testing';
import { applyReviewFramePolicy as defaultPolicy } from './qa-frame-policy';
import { connectReviewMap } from './qa-map';
import { protectReviewMap } from './review-surface';

const host = 'test.zoolandingpage.com.mx';
const parentOrigin = 'https://qa-test.zooberiahsystems.com';
const path = '/shop';
const domain = 'example.test';
const pageId = 'catalog';
const url = path + '?draftDomain=' + domain + '&qa=send';
const href = 'https://' + host + url + '#qa-map';
const site = { domain, routes: [{ path, pageId }] };
const current = { domain, pageId };
const page = {
  alias: 'store', pageId, path, label: 'Tienda',
  targets: [{ id: 'buy', label: 'Comprar', type: 'button' as const }],
};
const preview = { ...hosted.qaPreview!, domain, project: 'example', pages: [page] };
const context = resolveQaContext(hosted, new URL(href), site, current, preview)!;

describe('QA map admission', () => {
  it('requires the exact fragment and a matching public catalog in TEST', () => {
    expect(context?.map).toBeTrue();
    expect(resolveQaContext(hosted, new URL(href), site, current)).toBeNull();
    expect(resolveQaContext(hosted, new URL(href), site, current, { ...preview, domain: 'other.test' })).toBeNull();
    expect(requestedPreview(production, new URL(href))).toBeNull();
    expect(requestedPreview(local, new URL(href))).toBeNull();
    expect(requestedPreview(hosted, new URL(href + '&extra'))).toBeNull();
  });

  it('preserves existing protection and prevents reuse outside the TEST document', () => {
    const headers = new Headers({ 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "object-src 'none'" });
    defaultPolicy(headers, host, url, site, current);
    expect(headers.get('Content-Security-Policy')).toBe("object-src 'none'");
    applyReviewFramePolicy(headers, host, url, site, current);
    expect(headers.get('Content-Security-Policy')).toBe("object-src 'none', frame-ancestors 'self' " + parentOrigin);
    expect(headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
    expect(headers.get('Cache-Control')).toBe('no-store');
  });

  it('rejects private and ambiguous routes, other hosts, hidden parameters and stale page configs', () => {
    const headers = new Headers();
    for (const route of ['/api', '/api/shop', '/auth/login', '/account', '/foo/../shop', '//other.test']) {
      applyReviewFramePolicy(headers, host, url.replace(path, route), { domain, routes: [{ path: route, pageId }] }, current);
    }
    for (const invalid of [url + '#qa-map', url + '&', url + '&extra=1', url + '&qa=send', url.replace('send', '%73end'),
      url.replace('draftDomain', 'draft%44omain'), url.replace('&qa=send', ''), url.replace(domain, 'other.test')]) {
      applyReviewFramePolicy(headers, host, invalid, site, current);
    }
    applyReviewFramePolicy(headers, host + '.invalid', url, site, current);
    applyReviewFramePolicy(headers, host, url, site, { domain, pageId: 'different' });
    applyReviewFramePolicy(headers, host, url, site, null);
    applyReviewFramePolicy(headers, host, url, { ...site, notFoundPageId: pageId }, current);
    applyReviewFramePolicy(headers, host, url, { ...site, runtime: { auth: { loginPath: path } } }, current);
    applyReviewFramePolicy(headers, host, url, { ...site, runtime: { auth: { callbackPageId: pageId } } }, current);
    applyReviewFramePolicy(headers, host, url, { domain, routes: [...site.routes, ...site.routes] }, current);
    applyReviewFramePolicy(headers, host, url, { domain, routes: [{ path, pageId, auth: {} }] }, current);
    expect([...headers]).toEqual([]);
  });
});

describe('QA map geometry bridge', () => {
  const connect = { type: 'qa-map:connect', project: 'example', page: 'store' };
  const locate = { ...connect, type: 'qa-map:locate', target: 'buy', px: 2500, py: 5000 };
  const cleanups: (() => void)[] = [];
  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  });

  function mount() {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    cleanups.push(() => iframe.remove());
    const parent = iframe.contentWindow!;
    const doc = parent.document;
    const root = doc.createElement('app-root');
    const button = doc.createElement('button');
    root.append(button);
    doc.body.append(root);
    const box = new DOMRect(30, 750, 100, 40);
    spyOn(button, 'getBoundingClientRect').and.returnValue(box);
    const reveal = spyOn(button, 'scrollIntoView');
    const post: jasmine.Spy = spyOn(parent, 'postMessage');
    const scroll = jasmine.createSpy('scrollBy');
    const animation = jasmine.createSpy('frame').and.returnValue(1);
    const paint = () => animation.calls.mostRecent().args[0]();
    const win = Object.assign(new EventTarget(), {
      parent, location: { href }, document: doc, innerWidth: 300, innerHeight: 400,
      scrollX: 10, scrollY: 50, scrollBy: scroll, requestAnimationFrame: animation, cancelAnimationFrame: () => {},
    }) as unknown as Window;
    const send = (data: unknown, origin = parentOrigin, source: Window = parent) => {
      win.dispatchEvent(new MessageEvent('message', { data, origin, source }));
    };
    const stop = connectReviewMap(win, context, () => button);
    cleanups.push(stop);
    return { send, post, scroll, reveal, button, win, paint, animation, stop };
  }

  it('ignores the wrong origin, source, project, page and malformed messages, including early locations', () => {
    const { send, animation, scroll } = mount();
    send(connect, parentOrigin + '.invalid');
    send(connect, parentOrigin, window);
    for (const payload of [null, 'connect', locate, { ...connect, type: 'open' }, { ...connect, extra: true },
      { ...connect, project: 'other' }, { ...connect, page: 'catalog' }]) send(payload);
    expect(animation).not.toHaveBeenCalled();
    expect(scroll).not.toHaveBeenCalled();
  });

  it('never connects a standalone tab, stale path, or the ordinary preview', () => {
    const { win, animation, stop } = mount();
    stop();
    const parent = win.parent;
    const lookup = jasmine.createSpy('lookup');
    for (const [source, url] of [[win, href], [parent, href.replace('/shop', '/')], [parent, href.split('#')[0]]] as const) {
      Object.assign(win, { parent: source, location: { href: url } });
      const cleanup = connectReviewMap(win, context, lookup);
      // The standalone window in this test is an EventTarget, not a native WindowProxy.
      win.dispatchEvent(Object.assign(new Event('message'), { data: connect, origin: parentOrigin, source }));
      cleanup();
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(animation).not.toHaveBeenCalled();
  });

  it('batches viewport-relative geometry only, omits hidden controls and releases listeners', () => {
    const { send, post, animation, paint, win, button, stop } = mount();
    send(connect);
    win.dispatchEvent(new Event('scroll'));
    win.dispatchEvent(new Event('resize'));
    expect(animation).toHaveBeenCalledTimes(1);
    paint();
    expect(post).toHaveBeenCalledOnceWith({ type: 'qa-map:layout', project: 'example', page: 'store', boxes: [
      { target: 'page', x: -10, y: -50, width: jasmine.any(Number), height: jasmine.any(Number) },
      { target: 'buy', x: 30, y: 750, width: 100, height: 40 },
    ] }, parentOrigin);
    button.hidden = true;
    win.dispatchEvent(new Event('scroll'));
    paint();
    expect(post.calls.mostRecent().args[0].boxes.length).toBe(1);
    button.hidden = false;
    button.style.visibility = 'hidden';
    win.dispatchEvent(new Event('resize'));
    paint();
    expect(post.calls.mostRecent().args[0].boxes.length).toBe(1);
    stop();
    win.dispatchEvent(new Event('scroll'));
    send(connect);
    expect(animation).toHaveBeenCalledTimes(3);
  });

  it('scrolls only to known targets and integer coordinates from the connected parent', () => {
    const { send, scroll, reveal, win } = mount();
    send(connect);
    send(locate, 'null');
    for (const invalid of [{ px: -1 }, { px: 10001 }, { py: '5' }, { py: 1.2 }, { px: NaN }, { target: 'missing' },
      { project: 'another' }, { page: 'catalog' }, { extra: true }]) send({ ...locate, ...invalid });
    expect(reveal).not.toHaveBeenCalled();
    expect(scroll).not.toHaveBeenCalled();
    send(locate);
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledOnceWith({ top: 570, left: -95, behavior: 'instant' });
    send({ ...locate, target: 'page', px: 0, py: 10000 });
    expect(scroll).toHaveBeenCalledTimes(2);
    win.location.href = href + 'other';
    send(locate);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('blocks landing actions while preserving wheel and touch scrolling, and restores the original state', () => {
    const { win, button } = mount();
    const release = protectReviewMap(win);
    expect(button.parentElement!.inert).toBeTrue();
    const allowed = (name: string) => win.dispatchEvent(new Event(name, { cancelable: true }));
    for (const name of ['click', 'submit', 'beforeinput', 'pointerdown', 'auxclick']) expect(allowed(name)).toBeFalse();
    for (const name of ['wheel', 'touchstart', 'touchmove']) expect(allowed(name)).toBeTrue();
    release();
    expect(button.parentElement!.inert).toBeFalse();
    expect(allowed('click')).toBeTrue();
  });
});
