import { computed, effect, signal, type Type } from '@angular/core';
import type { ConfigStoreService } from '@/app/shared/services/config-store.service';
import { environment } from '@/environments/environment';
import { requestedPreview, resolveQaContext } from './qa-context';

export function isReviewSession(): boolean {
  return typeof window !== 'undefined' && !!requestedPreview(environment, new URL(window.location.href));
}

export function reviewSurface(store: ConfigStoreService, ready: () => boolean) {
  const context = computed(() => {
    if (!ready() || !isReviewSession() || !store.ready()) return null;
    return resolveQaContext(environment, new URL(window.location.href), store.siteConfig(), store.pageConfig());
  });
  const component = signal<Type<unknown> | null>(null);
  effect(() => {
    if (!context() || component()) return;
    void import('./qa-launcher.component').then(module => component.set(module.QaLauncherComponent))
      .catch(() => { /* Review tools must never block the site. */ });
  });
  return computed(() => {
    const type = component();
    const active = context();
    return active && type ? { type, inputs: { context: active } } : null;
  });
}
