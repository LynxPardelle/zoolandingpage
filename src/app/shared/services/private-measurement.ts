const actions = [
  'whatsapp_click', 'appointment_open', 'appointment_booked',
  'calculator_view', 'calculator_start', 'calculator_complete', 'calculator_result_view', 'calculator_whatsapp_click',
] as const;
type Action = typeof actions[number];
export type CalculatorAction = Extract<Action, `calculator_${string}`>;

const sources = new Set([
  'google', 'bing', 'meta', 'whatsapp', 'instagram', 'newsletter', 'chatgpt', 'perplexity',
  'copilot', 'claude', 'gemini', 'facebook', 'tiktok',
]);
const media = new Set(['paid_social', 'organic_social', 'cpc', 'social', 'email', 'referral', 'organic']);
const referrers = new Set([
  'google.com', 'google.com.mx', 'bing.com', 'facebook.com', 'instagram.com', 'whatsapp.com',
  'chatgpt.com', 'perplexity.ai', 'copilot.microsoft.com', 'claude.ai', 'gemini.google.com', 'tiktok.com',
]);

function campaign(query: URLSearchParams) {
  const source = query.get('utm_source')?.toLowerCase();
  const medium = query.get('utm_medium')?.toLowerCase();
  const name = query.get('utm_campaign')?.toLowerCase();
  return {
    ...(source && sources.has(source) ? { campaign_source: source } : {}),
    ...(medium && media.has(medium) ? { campaign_medium: medium } : {}),
    ...(name && /^(?:mx[0-9]{2}|c[0-9]{3})$/.test(name) ? { campaign_name: name } : {}),
  };
}

function referral(doc: Document) {
  try {
    const url = new URL(doc.referrer);
    if (url.protocol === 'https:' && !url.port && url.origin !== doc.location.origin
      && referrers.has(url.hostname.replace(/^www\./, ''))) {
      return { page_referrer: url.origin + '/' };
    }
  } catch { /* Direct visit or an invalid referrer. */ }
  // Override the browser default even when the referrer cannot be shared.
  return { page_referrer: doc.location.origin + '/', ignore_referrer: true };
}

const deniedAds = {
  ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', personalization_storage: 'denied',
};

// A route can dispose the controller while its loaded script remains in this document.
const loadedTags = new WeakMap<Document, { measurementId: string; layer: IArguments[] }>();

/** getPath must return an exact public catalog route, or an empty string to opt the current page out. */
export function createPrivateMeasurement(doc: Document, measurementId: string, getPath: () => string,
  resolvedLocale?: () => { language: string; fixed: boolean }) {
  const target = doc.defaultView as (Window & {
    zlpMeasurementLayer?: IArguments[];
    [key: `ga-disable-${string}`]: boolean;
  }) | null;
  const valid = /^G-[A-Z0-9]{4,20}$/.test(measurementId);
  const disabled = `ga-disable-${measurementId}` as const;
  let allowed = false;
  let current = '';
  let script: HTMLScriptElement | undefined;
  let loaded = false;
  let layer: IArguments[] | undefined;

  // Google Tag expects the arguments object, not an array. Keep unrelated dataLayer entries isolated.
  function tag(..._args: unknown[]) {
    layer?.push(arguments);
  }

  function context() {
    if (!allowed) return null;
    const path = getPath();
    if (!path || !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path)) return null;
    const query = new URLSearchParams(doc.location.search);
    const routeLocale = resolvedLocale?.();
    const locale = (routeLocale?.language || doc.documentElement.lang).toLowerCase().split(/[-_]/)[0];
    const language = locale === 'en' || locale === 'zh' ? locale : 'es';
    return {
      page_location: doc.location.origin + path + (routeLocale?.fixed || language === 'es' ? '' : '?lang=' + language),
      page_title: path === '/' ? 'Inicio' : path.slice(1).replace(/[-/]/g, ' '),
      language,
      ...referral(doc),
      ...campaign(query),
    };
  }

  function page() {
    const safe = context();
    if (!target || !safe) {
      current = '';
      return;
    }
    if (current === safe.page_location) return;
    if (!layer && target.zlpMeasurementLayer) {
      const owner = loadedTags.get(doc);
      if (owner?.measurementId !== measurementId || owner.layer !== target.zlpMeasurementLayer) return;
      layer = owner.layer;
      loaded = true;
    }
    if (!layer) {
      layer = target.zlpMeasurementLayer = [];
      target[disabled] = false;
      tag('consent', 'default', { ...deniedAds, analytics_storage: 'granted' });
      tag('set', 'ads_data_redaction', true);
      // Suppress automatic page views before the tag can infer a raw location.
      tag('set', { ...safe, send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
      tag('js', new Date());
      tag('config', measurementId, {
        ...safe, send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        cookie_domain: 'none', cookie_path: '/', cookie_flags: 'SameSite=Lax;Secure',
      });
      const request = doc.createElement('script');
      script = request;
      request.async = true;
      request.referrerPolicy = 'no-referrer';
      request.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId + '&l=zlpMeasurementLayer';
      request.onload = () => {
        if (request !== script || !layer || target.zlpMeasurementLayer !== layer) return;
        loaded = true;
        loadedTags.set(doc, { measurementId, layer });
      };
      request.onerror = () => {
        if (request !== script) return;
        request.remove();
        script = undefined;
        loaded = false;
        current = '';
        if (target.zlpMeasurementLayer === layer) delete target.zlpMeasurementLayer;
        layer = undefined;
      };
      doc.head.appendChild(request);
    } else if (!current && loaded) {
      if (target.zlpMeasurementLayer !== layer) return;
      target[disabled] = false;
      tag('consent', 'update', { ...deniedAds, analytics_storage: 'granted' });
    }
    current = safe.page_location;
    tag('event', 'page_view', { ...safe, send_to: measurementId });
  }

  return {
    grant(): void {
      if (!valid || !target || allowed) return;
      allowed = true;
      page();
    },
    revoke(reason: 'withdrawal' | 'disconnect' = 'withdrawal'): void {
      if (!valid || !target) return;
      allowed = false;
      current = '';
      target[disabled] = true;
      if (layer && loaded && reason === 'withdrawal') {
        tag('consent', 'update', { ...deniedAds, analytics_storage: 'denied' });
      } else if (layer && !loaded) {
        // Discard all unprocessed commands if consent is withdrawn while the script is loading.
        layer.length = 0;
        script?.remove();
        script = undefined;
        if (target.zlpMeasurementLayer === layer) delete target.zlpMeasurementLayer;
        layer = undefined;
      }
      // A shell teardown pauses delivery without changing the visitor's cookie choice.
      if (reason === 'disconnect') return;
      for (const key of ['_ga', '_ga_' + measurementId.slice(2)]) {
        try {
          doc.cookie = key + '=; Path=/; Max-Age=0; SameSite=Lax; Secure';
          doc.cookie = key + '=; Path=/; Max-Age=0; Domain=' + doc.location.hostname + '; SameSite=Lax; Secure';
        } catch { /* Delivery remains disabled when cookie access is blocked. */ }
      }
    },
    page,
    record(event: Action): void {
      if (!actions.includes(event) || !layer) return;
      const safe = context();
      if (safe) tag('event', event, { ...safe, send_to: measurementId });
    },
  };
}
