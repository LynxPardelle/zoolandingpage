import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DOCUMENT, inject, input, signal } from '@angular/core';
import { ConfigStoreService } from '@/app/shared/services/config-store.service';
import type { TQaTarget } from '@/app/shared/types/environment.type';
import { resolveComponentRootDomId } from '@/app/shared/utility/component-orchestrator.utility';
import { environment } from '@/environments/environment';
import { previewLink, reportDestination, resolveQaContext, type QaContext } from './qa-context';
import { QaPointerComponent } from './qa-pointer.component';
import { connectReviewMap } from './qa-map';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-qa-launcher',
  imports: [QaPointerComponent],
  host: {
    '(window:resize)': 'refresh()',
    '(window:hashchange)': 'refresh()',
    '(window:popstate)': 'refresh()',
  },
  styleUrl: './qa-launcher.component.scss',
  templateUrl: './qa-launcher.component.html',
})
export class QaLauncherComponent {
  readonly context = input.required<QaContext>();
  readonly pointing = signal<boolean | null>(null);
  readonly visual = computed(() => this.pointing() ?? !!this.context().pin);
  readonly alternate = computed(() => {
    const { preview, page } = this.context();
    const other = preview.pages.find(item => item.path !== page.path);
    return other ? { label: other.label, href: previewLink(preview, other, true) } : null;
  });
  private readonly doc = inject(DOCUMENT);
  private readonly store = inject(ConfigStoreService);
  readonly options = signal<readonly TQaTarget[]>([]);
  readonly selected = signal('page');
  readonly width = signal(0);
  readonly highlight = signal<DOMRect | null>(null);
  readonly destination = computed(() => reportDestination(this.context(), this.selected(), this.width()));

  constructor() {
    afterRenderEffect(cleanup => {
      const context = this.context();
      const win = this.doc.defaultView;
      if (context.map && win) cleanup(connectReviewMap(win, context, this.element));
    });
  }

  point(dialog: HTMLDialogElement): void {
    this.refresh();
    if (!this.width()) return;
    dialog.close();
    this.pointing.set(true);
  }

  finishPoint(launcher: HTMLButtonElement): void {
    const win = this.doc.defaultView;
    if (win && this.context().pin && this.pointing() === null) {
      win.history.replaceState(win.history.state, '', previewLink(this.context().preview, this.context().page, true));
    }
    this.pointing.set(false);
    win?.requestAnimationFrame(() => launcher.focus({ preventScroll: true }));
  }

  exit(): void {
    const { preview, page } = this.context();
    this.doc.defaultView?.location.replace(previewLink(preview, page, false));
  }

  switchPage(alias: string): void {
    const { preview, page } = this.context();
    const next = preview.pages.find(item => item.alias === alias);
    if (!next || page.path === next.path) return;
    this.doc.defaultView?.location.assign(previewLink(preview, next, true));
  }

  open(dialog: HTMLDialogElement): void {
    this.selected.set('page');
    this.clearHighlight();
    this.refresh();
    if (this.width()) dialog.showModal();
  }

  refresh(): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const active = resolveQaContext(environment, new URL(win.location.href),
      this.store.siteConfig(), this.store.pageConfig(), this.context().preview);
    this.width.set(active?.page === this.context().page ? win.innerWidth : 0);
    this.options.set(this.context().page.targets.filter((target) => this.element(target)));
    this.clearHighlight();
  }

  select(panel: HTMLDialogElement, target?: TQaTarget): void {
    this.clearHighlight();
    this.selected.set(target?.id ?? 'page');
    if (!target) return;
    const element = this.element(target);
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    // Keep the ring above a bottom sheet, including in a nested scrolling container.
    const sheet = panel.getBoundingClientRect();
    let rect = element.getBoundingClientRect();
    for (let parent = element.parentElement; parent && rect.right > sheet.left - 12
        && rect.bottom > sheet.top - 12; parent = parent.parentElement) {
      if (parent.scrollHeight <= parent.clientHeight) continue;
      parent.scrollBy({ top: rect.bottom - sheet.top + 16, behavior: 'instant' });
      rect = element.getBoundingClientRect();
    }
    if (rect.bottom <= sheet.top - 12 || rect.right <= sheet.left - 12) this.highlight.set(rect);
  }

  clearHighlight(): void {
    this.highlight.set(null);
  }

  verify(event: MouseEvent, dialog: HTMLDialogElement): void {
    const previous = this.destination();
    this.refresh();
    if (!previous || previous !== this.destination() || (event.currentTarget as HTMLAnchorElement).href !== previous ||
      (this.selected() !== 'page' && !this.options().some((option) => option.id === this.selected()))) {
      event.preventDefault();
      return;
    }
    dialog.close();
  }

  readonly element = (target: TQaTarget): HTMLElement | null => {
    const payload = this.store.components();
    if (payload?.pageId !== this.context().page.pageId || payload.domain !== this.context().preview.domain) return null;
    const component = payload.components.find((item) => item.id === target.id && item.type === target.type);
    if (!component) return null;
    const config = component['config'] as { id?: unknown } | undefined;
    const id = resolveComponentRootDomId(config?.id, component.id, component.type);
    if (!id) return null;
    const matches = this.doc.querySelectorAll<HTMLElement>('#' + CSS.escape(id));
    const element = matches[0];
    const tags = { text: 'h1,h2,h3,h4,h5,h6,p,span,small,strong,em', link: 'a', button: 'button', 'interaction-scope': 'form' };
    if (matches.length !== 1 || !element.matches(tags[target.type]) || !element.getClientRects().length
      || element.closest('[hidden], [aria-hidden="true"]')
      || element.closest(this.context().map ? '[inert]:not(app-root)' : '[inert]')) return null;
    return element;
  };
}
