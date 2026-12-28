import { watchCalculators } from './calculator-measurement';
import type { CalculatorAction } from './private-measurement';

describe('consented calculator stages', () => {
  const original = window.IntersectionObserver;
  let handle: ReturnType<typeof watchCalculators>;
  let form: HTMLFormElement;
  let result: HTMLDivElement;
  let estimate: HTMLDivElement;
  let contact: HTMLAnchorElement;
  let events: CalculatorAction[];
  let intersect: (element: Element, ratio?: number) => void;
  let hidden: boolean;

  beforeEach(() => {
    events = [];
    hidden = false;
    spyOnProperty(document, 'hidden').and.callFake(() => hidden);
    window.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = (target, intersectionRatio = 1) => callback([
          { target, intersectionRatio, isIntersecting: intersectionRatio > 0 } as IntersectionObserverEntry,
        ], this as unknown as IntersectionObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof IntersectionObserver;
    form = document.createElement('form');
    form.className = 'measure-calculator';
    form.onsubmit = event => { event.preventDefault(); event.stopPropagation(); };
    result = document.createElement('div');
    result.className = 'measure-result';
    estimate = document.createElement('div');
    estimate.className = 'measure-estimate';
    contact = document.createElement('a');
    contact.className = 'measure-contact';
    result.append(estimate, contact);
    document.body.append(form);
    handle = watchCalculators(document, name => events.push(name));
  });

  afterEach(() => {
    handle.dispose();
    window.IntersectionObserver = original;
    form.remove();
  });

  it('does not infer visible estimates from a submit, focus, background tab or repeated scrolling', async () => {
    intersect(form, 0);
    expect(events).toEqual([]);
    intersect(form);
    intersect(form);
    form.requestSubmit();
    form.requestSubmit();
    await Promise.resolve();
    expect(events).toEqual(['calculator_view', 'calculator_start']);
    form.append(result);
    await Promise.resolve();
    expect(events.at(-1)).toBe('calculator_complete');
    hidden = true;
    intersect(estimate);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    intersect(estimate, 0.01);
    expect(events.length).toBe(3);
    intersect(estimate);
    intersect(estimate);
    handle.contact(document.createElement('a'));
    handle.contact(contact);
    expect(events).toEqual(['calculator_view', 'calculator_start', 'calculator_complete',
      'calculator_result_view', 'calculator_whatsapp_click']);
  });

  it('allows a new attempt after reset without recounting the same form view', async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      intersect(form);
      form.requestSubmit();
      form.append(result);
      await Promise.resolve();
      intersect(estimate);
      result.remove();
      await Promise.resolve();
      intersect(estimate);
    }
    expect(events).toEqual(['calculator_view', 'calculator_start', 'calculator_complete',
      'calculator_result_view', 'calculator_start', 'calculator_complete', 'calculator_result_view']);
  });

  it('ignores unrelated forms and never replays a previous submission after consent or disposal', async () => {
    handle.dispose();
    form.requestSubmit();
    form.append(result);
    handle = watchCalculators(document, name => events.push(name));
    intersect(estimate);
    form.className = '';
    form.replaceChildren();
    await Promise.resolve();
    form.requestSubmit();
    form.append(result);
    await Promise.resolve();
    handle.contact(contact);
    intersect(form);
    expect(events).toEqual([]);
  });

  it('discovers later mounts and cancels pending observations and submissions on withdrawal', async () => {
    form.remove();
    await Promise.resolve();
    document.body.append(form);
    await Promise.resolve();
    form.requestSubmit();
    form.append(result);
    handle.dispose();
    await Promise.resolve();
    intersect(form);
    intersect(estimate);
    handle.contact(contact);
    expect(events).toEqual(['calculator_start']);
  });
});
