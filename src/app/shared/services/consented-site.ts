import type { TDraftSiteConfigPayload } from '../types/config-payloads.types';
import { normalizeDraftRoutePath } from '../utility/route-matching/draft-route-matching';
import { createPrivateMeasurement } from './private-measurement';
import { watchCalculators } from './calculator-measurement';
import { setupBookingWidget } from './booking-widget';

const copy = {
  es: {
    title: 'Cookies de análisis', details: 'Con tu permiso, Google Analytics mide visitas, su origen, el uso de la calculadora sin importes, clics en WhatsApp y citas. Puedes usar el sitio aunque rechaces.',
    privacy: 'Privacidad', yes: 'Aceptar', no: 'Rechazar', settings: 'Cookies', change: 'Cambiar preferencias de cookies',
  },
  en: {
    title: 'Analytics cookies', details: 'With your permission, Google Analytics measures visits, their sources, calculator use without amounts, WhatsApp clicks and bookings. You can still use the site if you decline.',
    privacy: 'Privacy', yes: 'Accept', no: 'Decline', settings: 'Cookies', change: 'Change cookie preferences',
  },
  zh: {
    title: '分析 Cookie', details: '经您同意，Google Analytics 会统计访问量、访客来源、计算器使用情况（不含金额）、WhatsApp 点击和网站预约。拒绝后仍可正常使用网站。',
    privacy: '隐私说明', yes: '接受', no: '拒绝', settings: 'Cookie 设置', change: '更改 Cookie 设置',
  },
};

const css = [
  '[data-analytics-box]{position:fixed;inset:auto auto max(12px,env(safe-area-inset-bottom)) 12px;z-index:1050;color:#272321;font:normal 15px/1.42 system-ui,sans-serif;text-align:left;max-width:calc(100vw - 24px)}',
  '[data-analytics-box] [hidden]{display:none!important}',
  '[data-analytics-consent]{box-sizing:border-box;width:min(26rem,100%);max-height:65dvh;overflow:auto;background:#fffdf9;padding:1rem 1.1rem;border:1px solid #d5ccc1;border-radius:14px;box-shadow:0 4px 28px #20130929}',
  '[data-analytics-box] p{margin:.35rem 0 .75rem;color:inherit;font:inherit}',
  '[data-analytics-box] strong{color:inherit;font:650 1.05rem/1.3 system-ui,sans-serif}',
  '[data-analytics-box] a{color:#991336;text-decoration:underline;text-underline-offset:3px}',
  '[data-analytics-box] button{font:600 .93rem/1.3 system-ui,sans-serif;min-height:44px;background:#fff;color:#801030;cursor:pointer;padding:.38rem .78rem;border:1px solid #ac2144;border-radius:9px}',
  '[data-analytics-box] button:hover{background:#fff1ef}',
  '[data-analytics-box] [data-analytics-settings]{font-size:.82rem;min-height:34px;border-color:#cdc5bb;box-shadow:0 2px 8px #2013091c}',
  '[data-analytics-box] :focus-visible{outline:3px solid #6d0925;outline-offset:2px}',
  '[data-analytics-box] div{display:grid;grid-template-columns:1fr 1fr;gap:.65rem}',
  '@media print{[data-analytics-box]{display:none}}',
].join('\n');

export function publicMeasurementRoute(routes: TDraftSiteConfigPayload['routes'], notFound: string | undefined, pathname: string) {
  const normalized = normalizeDraftRoutePath(pathname);
  return routes.find(route => route.path === normalized && !route.auth?.required && route.pageId !== notFound);
}

export function startSiteMeasurement(doc: Document, site: TDraftSiteConfigPayload, calendar: string, origin: string) {
  const view = doc.defaultView!;
  const settings = site.runtime!.consentMeasurement!;
  const routeFor = (pathname: string) => publicMeasurementRoute(site.routes, site.notFoundPageId, pathname);
  const current = () => routeFor(doc.location.pathname);
  const live = origin === 'https://' + site.domain && !!routeFor(settings.privacyPath);
  const key = 'site-measurement-v1';
  let lang: keyof typeof copy = 'es';
  const metrics = createPrivateMeasurement(doc, settings.measurementId, () => current()?.path ?? '',
    () => ({ language: lang, fixed: !!current()?.language }));
  let initialized = false;
  const unbind = setupBookingWidget(doc, calendar, () => lang, metrics.record);
  const box = doc.createElement('aside');
  const panel = doc.createElement('section');
  const title = doc.createElement('strong');
  const text = doc.createTextNode('');
  const privacy = doc.createElement('a');
  const accept = doc.createElement('button');
  const decline = doc.createElement('button');
  const change = doc.createElement('button');
  let choice: string | null = null;
  let calculators: ReturnType<typeof watchCalculators> | undefined;
  const sync = (value: string | null) => {
    const wasGranted = choice === 'accepted';
    choice = value;
    change.hidden = !(panel.hidden = value === 'accepted' || value === 'declined');
    if (choice === 'accepted') {
      metrics.grant();
      calculators ??= watchCalculators(doc, metrics.record);
    } else if (wasGranted) {
      calculators?.dispose();
      calculators = undefined;
      metrics.revoke();
    }
  };
  const choose = (value: string) => {
    try { view.localStorage.setItem(key, value); } catch { /* Apply the choice for this document. */ }
    sync(value);
    change.focus({ preventScroll: true });
  };
  const storage = (event: StorageEvent) => {
    if (event.storageArea === view.localStorage && (!event.key || event.key === key)) sync(event.newValue);
  };
  const click = (e: MouseEvent) => {
    if (choice !== 'accepted' || e.defaultPrevented || !(e.target instanceof view.Element)) return;
    const link = e.target.closest('a[href]');
    if (link instanceof view.HTMLAnchorElement && link.protocol === 'https:'
        && ['wa.me', 'api.whatsapp.com', 'web.whatsapp.com'].includes(link.hostname)) {
      metrics.record('whatsapp_click');
      if (e.isTrusted) calculators?.contact(link);
    }
  };
  if (live) {
    const style = doc.createElement('style');
    style.textContent = css;
    const description = doc.createElement('p');
    description.append(text, privacy);
    const buttons = doc.createElement('div');
    buttons.append(decline, accept);
    panel.append(title, description, buttons);
    box.append(style, panel, change);
    box.dataset['analyticsBox'] = '';
    panel.dataset['analyticsConsent'] = '';
    accept.dataset['analyticsAccept'] = '';
    decline.dataset['analyticsDeny'] = '';
    change.dataset['analyticsSettings'] = '';
    accept.type = decline.type = change.type = 'button';
    change.addEventListener('click', () => {
      panel.hidden = false;
      change.hidden = true;
      decline.focus({ preventScroll: true });
    });
    accept.addEventListener('click', () => choose('accepted'));
    decline.addEventListener('click', () => choose('declined'));
    doc.body.appendChild(box);
    doc.addEventListener('click', click);
    view.addEventListener('storage', storage);
  }
  return {
    update(language: string) {
      const locale = (current()?.language || language).toLowerCase().split(/[-_]/)[0];
      lang = locale === 'en' || locale === 'zh' ? locale : 'es';
      if (!live) return;
      if (!initialized) {
        initialized = true;
        let stored = null;
        try { stored = view.localStorage.getItem(key); } catch { /* Start without consent. */ }
        sync(stored);
      }
      const words = copy[lang];
      box.lang = lang;
      box.setAttribute('aria-label', words.title);
      title.textContent = words.title;
      text.data = words.details + ' ';
      privacy.href = settings.privacyPath + (lang === 'es' ? '' : '?lang=' + lang);
      privacy.textContent = words.privacy;
      accept.textContent = words.yes;
      decline.textContent = words.no;
      change.textContent = words.settings;
      change.setAttribute('aria-label', words.change);
      metrics.page();
    },
    dispose() {
      calculators?.dispose();
      unbind();
      view.removeEventListener('storage', storage);
      doc.removeEventListener('click', click);
      box.remove();
      if (choice === 'accepted') metrics.revoke('disconnect');
    },
  };
}
