// A custom control can change outside the DOM (e.g. an overlay or keyboard selection).
// Only the owning form can observe the signal. No field, value or scope data crosses here.
type Interaction = 'selection' | 'reset';
const observers = new WeakMap<Element, (kind: Interaction) => void>();

export function observeFormInteractions(form: HTMLFormElement, observer: (kind: Interaction) => void) {
  observers.set(form, observer);
  return () => observers.delete(form);
}

export function notifyFormInteraction(form: Element | null, kind: Interaction) {
  if (form) observers.get(form)?.(kind);
}
