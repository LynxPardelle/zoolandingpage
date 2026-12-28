import type { CalculatorAction } from './private-measurement';
import { observeFormInteractions } from '../utility/form-interactions';

type RecordStage = (stage: CalculatorAction) => void;
const selector = 'form.measure-calculator';

// Track structural transitions only. Never subscribe to the scope snapshot, values or link contents.
function watchForm(form: HTMLFormElement, record: RecordStage) {
  const doc = form.ownerDocument;
  const view = doc.defaultView!;
  let active = true;
  let viewed = false;
  let started = false;
  let submitted = false;
  let result = form.querySelector('.measure-result');
  let estimate: Element | null = null;
  let completed = false;
  let seen = false;

  const visibility = typeof view.IntersectionObserver === 'function'
    ? new view.IntersectionObserver(entries => {
        if (!active || doc.hidden || !form.isConnected) return;
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.1 || !form.contains(entry.target)) continue;
          if (entry.target === form && !viewed) {
            viewed = true;
            record('calculator_view');
          } else if (entry.target === estimate && !seen) {
            seen = true;
            record('calculator_result_view');
          } else continue;
          visibility?.unobserve(entry.target);
        }
      }, { threshold: 0.1 })
    : undefined;

  const observe = () => {
    visibility?.disconnect();
    if (doc.hidden) return;
    if (!viewed) visibility?.observe(form);
    if (estimate && !seen) visibility?.observe(estimate);
  };
  const start = (submit: boolean) => {
    if (result || doc.hidden) return;
    if (submit) submitted = true;
    if (!started) {
      started = true;
      record('calculator_start');
    }
  };
  const reset = () => {
    started = submitted = completed = seen = false;
  };
  const use = (event: Event) => {
    if (event.isTrusted) start(event.type === 'submit');
  };
  const stopControls = observeFormInteractions(form, kind => kind === 'reset' ? reset() : start(false));
  const nativeReset = (event: Event) => {
    if (!event.defaultPrevented) reset();
  };
  const refresh = () => {
    const next = form.querySelector('.measure-result');
    if (result && !next) {
      reset();
    } else if (!result && next && submitted) {
      // A valid final submission mounts the result. Invalid and intermediate submits do not.
      completed = true;
      record('calculator_complete');
    }
    result = next;
    const range = completed ? result?.querySelector('.measure-estimate') ?? null : null;
    if (range !== estimate) {
      estimate = range;
      observe();
    }
  };
  const events = ['input', 'change', 'submit'];
  form.addEventListener('reset', nativeReset);
  for (const name of events) form.addEventListener(name, use, true);
  doc.addEventListener('visibilitychange', observe);
  observe();
  return {
    refresh,
    dispose() {
      active = false;
      stopControls();
      form.removeEventListener('reset', nativeReset);
      visibility?.disconnect();
      doc.removeEventListener('visibilitychange', observe);
      for (const name of events) form.removeEventListener(name, use, true);
    },
  };
}

export function watchCalculators(doc: Document, record: RecordStage) {
  const forms = new Map<HTMLFormElement, ReturnType<typeof watchForm>>();
  const refresh = () => {
    for (const [form, state] of forms) {
      if (form.isConnected && form.matches(selector)) state.refresh();
      else {
        state.dispose();
        forms.delete(form);
      }
    }
    for (const form of doc.querySelectorAll<HTMLFormElement>(selector)) {
      if (!forms.has(form)) forms.set(form, watchForm(form, record));
    }
  };
  // The SPA mounts and removes forms after the consent manager starts.
  const changes = new MutationObserver(refresh);
  changes.observe(doc.body, { childList: true, subtree: true });
  refresh();
  return {
    contact(link: HTMLAnchorElement) {
      const form = link.closest<HTMLFormElement>(selector);
      if (form && forms.has(form) && link.matches('.measure-result .measure-contact')) {
        record('calculator_whatsapp_click');
      }
    },
    dispose() {
      changes.disconnect();
      for (const state of forms.values()) state.dispose();
      forms.clear();
    },
  };
}
