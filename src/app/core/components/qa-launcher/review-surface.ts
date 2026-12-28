import { computed, DestroyRef, effect, inject, signal, type Type } from '@angular/core';
import { Router } from '@angular/router';
import type { ConfigStoreService } from '@/app/shared/services/config-store.service';
import { environment } from '@/environments/environment';
import { qaRequest, requestedPreview, resolveQaContext, type QaContext, type QaRequest } from './qa-context';
import { loadLanding } from './landing-catalog';

export function isReviewSession(): boolean {
  return typeof window !== 'undefined' && !!requestedPreview(environment, new URL(window.location.href));
}

export function reviewSurface(store: ConfigStoreService, ready: () => boolean) {
  const router = inject(Router);
  const revision = signal(0);
  if (typeof window !== 'undefined' && environment.qaPreview?.origin === window.location.origin) {
    const refresh = () => revision.update(value => value + 1);
    window.addEventListener('popstate', refresh);
    window.addEventListener('hashchange', refresh);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('popstate', refresh);
      window.removeEventListener('hashchange', refresh);
    });
  }
  const request = computed(() => {
    revision();
    // SSR hydration can populate the store before the first navigation commits.
    if (!ready() || !isReviewSession() || !router.lastSuccessfulNavigation() || !store.ready()) return null;
    return qaRequest(environment, new URL(window.location.href), store.siteConfig(), store.pageConfig());
  });
  const loaded = signal<{ request: QaRequest; type: Type<unknown>; context: QaContext } | null>(null);
  effect(onCleanup => {
    loaded.set(null);
    const active = request();
    if (!active) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    onCleanup(() => {
      controller.abort();
      window.clearTimeout(timeout);
    });
    void loadLanding(active, controller.signal).then(async catalog => {
      if (!catalog || controller.signal.aborted || active !== request()) return;
      const { QaLauncherComponent } = await import('./qa-launcher.component');
      if (controller.signal.aborted || active !== request()) return;
      const context = resolveQaContext(environment, new URL(window.location.href),
        store.siteConfig(), store.pageConfig(), catalog);
      if (context) loaded.set({ request: active, type: QaLauncherComponent, context });
    }).catch(() => { /* A failed optional component must not block the landing. */ })
      .finally(() => window.clearTimeout(timeout));
  });
  return computed(() => {
    const active = loaded();
    return active && active.request === request() ? { type: active.type, inputs: { context: active.context } } : null;
  });
}
