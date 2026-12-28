const provider = 'https://calendly.com';
const sdkUrl = 'https://assets.calendly.com/assets/external/widget.js';

type BookingSdk = {
  initInlineWidget(options: { url: string; parentElement: HTMLElement; resize: false }): void;
};

const copy = {
  es: { title: 'Agendar valoración', close: 'Cerrar', open: 'Abrir Calendly en otra pestaña', loading: 'Cargando la agenda…', error: 'Abre Calendly en otra pestaña para elegir tu horario.' },
  en: { title: 'Schedule a consultation', close: 'Close', open: 'Open Calendly in another tab', loading: 'Loading available times…', error: 'Open Calendly in another tab to choose a time.' },
  zh: { title: '预约咨询', close: '关闭', open: '在新标签页中打开 Calendly', loading: '正在加载可预约时间…', error: '请在新标签页中打开 Calendly 选择时间。' },
};

function bookingPath(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.origin !== provider || url.username || url.password || url.protocol !== 'https:') return null;
    return url.pathname.replace(/\/+$/, '') || null;
  } catch {
    return null;
  }
}

export function setupBookingWidget(
  doc: Document,
  bookingUrl: string,
  language: () => string,
  record: (event: 'appointment_open' | 'appointment_booked') => void,
): () => void {
  const view = doc.defaultView;
  const path = bookingPath(bookingUrl);
  if (!view || !path || !view.HTMLDialogElement?.prototype.showModal) return () => {};
  const url = provider + path;
  const sdk = () => (view as Window & { Calendly?: BookingSdk }).Calendly;
  let closeActive: (() => void) | undefined;

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || closeActive || !event.cancelable) return;
    const trigger = event.target instanceof view.Element ? event.target.closest('a[href]') : null;
    if (!(trigger instanceof view.HTMLAnchorElement) || trigger.hasAttribute('download') ||
        trigger.hasAttribute('data-booking-fallback') || bookingPath(trigger.href) !== path) return;

    const locale = language().toLowerCase().split(/[-_]/)[0];
    const lang = locale === 'en' || locale === 'zh' ? locale : 'es';
    const labels = copy[lang];
    const dialog = doc.createElement('dialog');
    dialog.dataset['bookingWidget'] = '';
    dialog.lang = lang;
    const style = doc.createElement('style');
    style.textContent = [
      'dialog[data-booking-widget]{box-sizing:border-box;width:min(98vw,62rem);height:min(96vh,54rem);height:min(96dvh,54rem);max-width:100vw;max-height:100dvh;margin:auto;padding:0;border:0;border-radius:1rem;background:white;color:#272325;box-shadow:0 12px 52px #0003;font:1rem/1.4 system-ui,sans-serif;overflow:auto}',
      'dialog[data-booking-widget][open]{display:grid;grid-template-rows:auto minmax(12rem,1fr)}',
      'dialog[data-booking-widget]::backdrop{background:rgb(19 17 21 / 60%)}',
      'dialog[data-booking-widget] > header{display:grid;grid-template-columns:1fr auto;align-items:center;gap:.25rem .5rem;padding:.75rem 1rem;border-bottom:1px solid #ded9d7}',
      'dialog[data-booking-widget] h2{margin:0;font:600 1.15rem/1.25 system-ui,sans-serif}',
      'dialog[data-booking-widget] button{color:inherit;background:white;border:1px solid #918b88;cursor:pointer;border-radius:.5rem;min-height:44px;padding:.4rem .8rem;font:inherit}',
      'dialog[data-booking-widget] a{grid-column:1/-1;justify-self:start;color:#98112e;text-decoration:underline;text-underline-offset:.15em;font-size:.95rem;padding:.3rem 0}',
      'dialog[data-booking-widget] :focus-visible{outline:3px solid #a41333;outline-offset:2px}',
      'dialog[data-booking-widget] [role=status]{text-align:center;margin:auto;padding:1.5rem}',
      'dialog[data-booking-widget] iframe{display:block;border:0;width:100%;height:100%;min-width:0;min-height:0}',
      '@media(max-width:420px){dialog[data-booking-widget]{width:100vw;height:100dvh;border-radius:0}}',
    ].join('\n');
    const header = doc.createElement('header');
    const title = doc.createElement('h2');
    title.textContent = labels.title;
    title.id = 'zlp-booking-dialog-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const close = doc.createElement('button');
    close.type = 'button';
    close.autofocus = true;
    close.textContent = labels.close;
    close.dataset['bookingClose'] = '';
    const fallback = doc.createElement('a');
    fallback.dataset['bookingFallback'] = '';
    fallback.href = url;
    fallback.target = '_blank';
    fallback.rel = 'noopener noreferrer';
    fallback.textContent = labels.open;
    const status = doc.createElement('div');
    status.setAttribute('role', 'status');
    status.dataset['bookingStatus'] = '';
    status.textContent = labels.loading;
    header.append(title, close, fallback);
    dialog.append(style, header, status);
    try {
      doc.body.appendChild(dialog);
      dialog.showModal();
    } catch {
      dialog.remove();
      return;
    }
    event.preventDefault();
    close.focus({ preventScroll: true });

    let script: HTMLScriptElement | undefined;
    let observer: MutationObserver | undefined;
    let frame: HTMLIFrameElement | undefined;
    let booked = false;
    const stopLoading = () => {
      observer?.disconnect();
      view.clearTimeout(timer);
      if (script) {
        script.onload = script.onerror = null;
        script.remove();
      }
    };
    const unavailable = () => {
      stopLoading();
      status.textContent = labels.error;
    };
    const timer = view.setTimeout(unavailable, 15000);
    const onMessage = (message: MessageEvent) => {
      if (!dialog.open || booked || !frame?.contentWindow || message.source !== frame.contentWindow ||
          message.origin !== provider || message.data?.event !== 'calendly.event_scheduled') return;
      booked = true;
      record('appointment_booked');
    };
    const dismiss = () => {
      if (closeActive !== dismiss) return;
      closeActive = undefined;
      stopLoading();
      view.removeEventListener('message', onMessage);
      if (dialog.open) dialog.close();
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    closeActive = dismiss;
    close.addEventListener('click', dismiss);
    dialog.addEventListener('close', dismiss);
    dialog.addEventListener('cancel', dismiss);
    dialog.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    });
    view.addEventListener('message', onMessage);

    const mount = () => {
      const calendly = sdk();
      if (!calendly || !dialog.open) return unavailable();
      // The SDK copies host campaign parameters. Stage the frame off-DOM and permit
      // only Calendly's technical embed fields before a browsing context exists.
      const host = doc.createElement('div');
      const attach = () => {
        const next = host.querySelector('iframe');
        if (!next || frame || !dialog.open) return;
        if (bookingPath(next.src) !== path) return unavailable();
        stopLoading();
        frame = next;
        const source = new URL(url);
        source.searchParams.set('embed_domain', view.location.host);
        source.searchParams.set('embed_type', 'Inline');
        frame.src = source.href;
        frame.referrerPolicy = 'no-referrer';
        frame.title = labels.title;
        frame.dataset['bookingFrame'] = '';
        status.replaceWith(frame);
      };
      observer = new view.MutationObserver(attach);
      observer.observe(host, { childList: true, subtree: true });
      try {
        calendly.initInlineWidget({ url, parentElement: host, resize: false });
        attach();
      } catch {
        unavailable();
      }
    };
    if (sdk()) mount();
    else {
      script = doc.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.onload = mount;
      script.onerror = unavailable;
      try {
        script.src = sdkUrl;
        doc.head.appendChild(script);
      } catch {
        unavailable();
      }
    }
    record('appointment_open');
  };
  doc.addEventListener('click', onClick);
  return () => {
    doc.removeEventListener('click', onClick);
    closeActive?.();
  };
}
