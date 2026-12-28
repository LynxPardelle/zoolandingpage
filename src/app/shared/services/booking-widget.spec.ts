import { setupBookingWidget } from './booking-widget';

describe('setupBookingWidget', () => {
  const bookingUrl = 'https://calendly.com/example/consultation';
  const selector = 'dialog[data-booking-widget]';
  const dialog = () => document.querySelector<HTMLDialogElement>(selector)!;
  const button = () => dialog().querySelector<HTMLButtonElement>('[data-booking-close]')!;
  const frame = () => dialog().querySelector<HTMLIFrameElement>('[data-booking-frame]')!;
  const target = window as Window & { Calendly?: { initInlineWidget: (options: { url: string; parentElement: HTMLElement }) => void } };
  const original = target.Calendly;
  let anchor: HTMLAnchorElement;
  let record: jasmine.Spy;
  let dispose: () => void;
  let lang: string;
  let init: jasmine.Spy;

  function linkClick(element: Element = anchor, options: MouseEventInit = {}, expectModal = false): void {
    const event = new MouseEvent('click', { cancelable: true, bubbles: true, ...options });
    // Prevent real navigation even for links that the widget intentionally ignores.
    let handled = false;
    window.addEventListener('click', e => {
      handled = e.defaultPrevented;
      e.preventDefault();
    }, { once: true });
    element.dispatchEvent(event);
    expect(handled).toBe(expectModal);
  }

  function open(): void {
    anchor.focus();
    linkClick(anchor, {}, true);
  }

  function message(source: Window | null, origin = 'https://calendly.com', event = 'calendly.event_scheduled'): void {
    window.dispatchEvent(new MessageEvent('message', { source, origin, data: { event, payload: { ignored: 1 } } }));
  }

  beforeEach(() => {
    lang = 'es';
    record = jasmine.createSpy('record');
    init = jasmine.createSpy('init').and.callFake(({ url, parentElement }) => {
      const el = document.createElement('iframe');
      // Keep the real browsing context on about:blank. No test contacts the provider.
      Object.defineProperty(el, 'src', { value: url + '?utm_term=ignored&embed_type=Inline', writable: true });
      parentElement.appendChild(el);
    });
    target.Calendly = { initInlineWidget: init };
    dispose = setupBookingWidget(document, bookingUrl, () => lang, record);
    anchor = document.createElement('a');
    anchor.href = bookingUrl;
    anchor.target = '_blank';
    document.body.appendChild(anchor);
  });

  afterEach(() => {
    dispose();
    anchor.remove();
    if (original) target.Calendly = original;
    else delete target.Calendly;
  });

  it('waits for an ordinary click and delegates to links inserted after setup', () => {
    expect(dialog()).toBeNull();
    expect(init).not.toHaveBeenCalled();
    const child = document.createElement('span');
    anchor.appendChild(child);
    anchor.href = bookingUrl + '/';
    linkClick(child, {}, true);
    expect(dialog().open).toBeTrue();
    expect(document.activeElement).toBe(button());
    expect(init.calls.count()).toBe(1);
    expect(init.calls.first().args[0].url).toBe(bookingUrl);
    expect(frame().referrerPolicy).toBe('no-referrer');
    expect(frame().src).not.toContain('utm_term');
    expect(record.calls.allArgs()).toEqual([['appointment_open']]);
    const fallback = dialog().querySelector<HTMLAnchorElement>('[data-booking-fallback]')!;
    expect(fallback.href).toBe(bookingUrl);
    expect(fallback.rel).toBe('noopener noreferrer');
    linkClick(fallback);
    expect(record.calls.count()).toBe(1);
    button().click();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(anchor);
  });

  it('never intercepts unrelated, modified or download links', () => {
    for (const modifier of [{ ctrlKey: true }, { shiftKey: true }, { altKey: true }, { metaKey: true }, { button: 1 }]) {
      linkClick(anchor, modifier);
    }
    anchor.download = 'test';
    linkClick();
    anchor.removeAttribute('download');
    for (const href of ['https://calendly.com.example.org/example/consultation', bookingUrl + '-other',
      'http://calendly.com/example/consultation', bookingUrl + '/other']) {
      anchor.href = href;
      linkClick();
    }
    expect(dialog()).toBeNull();
    expect(record).not.toHaveBeenCalled();
  });

  it('requires the exact iframe and provider and records just one parameter-free booking', () => {
    open();
    const source = frame().contentWindow;
    expect(source).not.toBeNull();
    message(window);
    message(null);
    message(source, 'https://calendly.com.example.org');
    message(source, 'https://calendly.com', 'calendly.date_and_time_selected');
    expect(record.calls.count()).toBe(1);
    message(source);
    message(source);
    expect(record.calls.allArgs()).toEqual([['appointment_open'], ['appointment_booked']]);
    button().click();
    open();
    message(source);
    expect(record.calls.count()).toBe(3);
    message(frame().contentWindow);
    expect(record.calls.count()).toBe(4);
  });

  it('restores focus on Escape and localizes each opening', () => {
    for (const [locale, expected] of [['zh-CN', 'zh'], ['en-US', 'en'], ['fr', 'es']]) {
      lang = locale;
      open();
      expect(dialog().lang).toBe(expected);
      expect(dialog().getAttribute('aria-labelledby')).toBeTruthy();
      dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(anchor);
    }
  });

  it('keeps a direct booking link on provider failure and cleans up pending listeners', () => {
    delete target.Calendly;
    const scriptAdd = spyOn(document.head, 'appendChild').and.stub();
    open();
    const script = scriptAdd.calls.mostRecent().args[0] as HTMLScriptElement;
    expect(script.src).toBe('https://assets.calendly.com/assets/external/widget.js');
    expect(script.async).toBeTrue();
    script.dispatchEvent(new Event('error'));
    expect(dialog().querySelector<HTMLAnchorElement>('[data-booking-fallback]')!.href).toBe(bookingUrl);
    expect(dialog().querySelector('[data-booking-status]')?.textContent).toContain('Calendly');
    dispose();
    target.Calendly = { initInlineWidget: init };
    script.dispatchEvent(new Event('load'));
    expect(init).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    linkClick();
  });

  it('destroys a pending script when the user closes before the SDK is ready', () => {
    delete target.Calendly;
    const scriptAdd = spyOn(document.head, 'appendChild').and.stub();
    open();
    const script = scriptAdd.calls.mostRecent().args[0] as HTMLScriptElement;
    button().click();
    target.Calendly = { initInlineWidget: init };
    script.dispatchEvent(new Event('load'));
    expect(init).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(record.calls.allArgs()).toEqual([['appointment_open']]);
  });

  it('ignores an SDK frame with a different scheduling route', () => {
    init.and.callFake(({ parentElement }) => {
      const unrelated = document.createElement('iframe');
      Object.defineProperty(unrelated, 'src', { value: bookingUrl + '/other' });
      parentElement.appendChild(unrelated);
    });
    open();
    expect(frame()).toBeNull();
    expect(dialog().querySelector<HTMLAnchorElement>('[data-booking-fallback]')!.href).toBe(bookingUrl);
    expect(record.calls.allArgs()).toEqual([['appointment_open']]);
  });

  it('keeps link navigation when showModal fails and does not load the SDK', () => {
    spyOn(HTMLDialogElement.prototype, 'showModal').and.throwError('unavailable');
    linkClick();
    expect(dialog()).toBeNull();
    expect(record).not.toHaveBeenCalled();
    expect(init).not.toHaveBeenCalled();
  });

  it('ignores unsupported targets and server-side documents', () => {
    dispose();
    const cleanup = setupBookingWidget(document, 'https://example.org/', () => lang, record);
    anchor.href = 'https://example.org/';
    linkClick();
    cleanup();
    expect(() => setupBookingWidget(document.implementation.createHTMLDocument(), bookingUrl, () => lang, record)()).not.toThrow();
  });
});
