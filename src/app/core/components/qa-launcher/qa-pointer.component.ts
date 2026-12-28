import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, DOCUMENT,
  ElementRef, inject, input, output, signal, viewChild,
} from '@angular/core';
import { ConfigStoreService } from '@/app/shared/services/config-store.service';
import type { TQaTarget } from '@/app/shared/types/environment.type';
import { environment } from '@/environments/environment';
import { reportDestination, resolveQaContext, type QaContext } from './qa-context';
import { pinLocation, placePin, type QaPin } from './qa-pin';

@Component({
  selector: 'app-qa-pointer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './qa-pointer.component.html',
  styleUrl: './qa-pointer.component.scss',
})
export class QaPointerComponent {
  readonly context = input.required<QaContext>();
  readonly review = input<QaPin>();
  readonly lookup = input.required<(target: TQaTarget) => HTMLElement | null>();
  readonly done = output<void>();
  readonly pin = signal<QaPin | undefined>(undefined);
  readonly marker = signal<{ x: number; y: number } | null>(null);
  readonly ring = signal<DOMRect | null>(null);
  readonly above = signal(false);
  readonly warning = signal('');
  readonly href = signal('');
  readonly label = computed(() => this.context().page.targets.find(t => t.id === this.pin()?.target)?.label
    ?? 'Punto de la página');
  private readonly doc = inject(DOCUMENT);
  private readonly store = inject(ConfigStoreService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cancel = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');
  private start?: { x: number; y: number };
  private outlined?: Element;
  private frame = 0;

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const win = this.doc.defaultView!;
      // A fixed overlay bypasses nested body scrolling on touch devices. Stretch
      // the shield in the page's own scroll space, leaving the tools fixed.
      const fit = () => {
        const host = this.host.nativeElement;
        host.style.height = '0px';
        host.style.height = this.documentBox().height + 'px';
      };
      fit();
      // Both html and body can be fixed-height scroll containers. Their resize
      // observers alone cannot see late content extending the scrollable area.
      const grow = () => {
        const host = this.host.nativeElement;
        const height = this.documentBox().height;
        if (height > parseInt(host.style.height, 10)) host.style.height = height + 'px';
      };
      const refresh = () => {
        if (this.frame) return;
        this.frame = win.requestAnimationFrame(() => {
          this.frame = 0;
          grow();
          this.draw();
        });
      };
      const observer = new ResizeObserver(() => { fit(); refresh(); });
      observer.observe(this.doc.documentElement);
      observer.observe(this.doc.body);
      const events = new AbortController();
      const signal = events.signal;
      win.addEventListener('scroll', refresh, { passive: true, capture: true, signal });
      win.addEventListener('resize', refresh, { signal });
      this.doc.addEventListener('load', refresh, { capture: true, signal });
      // Swallow any stray activation during layout shifts before the next paint.
      const block = (event: Event) => {
        if (event.composedPath().includes(this.host.nativeElement)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        grow();
      };
      for (const type of ['pointerdown', 'click', 'auxclick', 'submit']) {
        this.doc.addEventListener(type, block, { capture: true, signal });
      }
      win.addEventListener('keydown', e => this.keyboard(e), { capture: true, signal });
      destroy.onDestroy(() => {
        events.abort();
        observer.disconnect();
        win.cancelAnimationFrame(this.frame);
      });
      this.cancel().nativeElement.focus({ preventScroll: true });
      const pin = this.review();
      if (!pin) return;
      this.pin.set(pin);
      const element = this.registered(pin.target);
      element?.scrollIntoView({ block: 'center', behavior: 'instant' });
      this.draw();
      const point = this.marker();
      if (point) {
        const scroller = this.doc.body.scrollHeight > this.doc.documentElement.scrollHeight ? this.doc.body : win;
        scroller.scrollBy({ top: point.y - win.innerHeight / 2, behavior: 'instant' });
      }
      this.draw();
    });
  }

  private keyboard(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.done.emit();
    } else if (event.key === 'Tab') {
      const buttons = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('button,a[href]'));
      const i = buttons.indexOf(this.doc.activeElement as HTMLElement);
      event.preventDefault();
      buttons[(i + buttons.length + (event.shiftKey ? -1 : 1)) % buttons.length]?.focus();
    } else if (!this.host.nativeElement.contains(event.target as Node)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  down(event: PointerEvent): void {
    this.start = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : undefined;
  }

  clearGesture(): void {
    this.start = undefined;
  }

  pick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const start = this.start;
    this.clearGesture();
    if (!start || this.review() || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) return;
    const { clientX: x, clientY: y } = event;
    // Hit-test underneath the transparent shield. No event is re-dispatched to the page.
    const hit = this.doc.elementsFromPoint(x, y).find(node => !this.host.nativeElement.contains(node));
    if (!hit) return;
    const targets = this.context().page.targets;
    const matches = targets.map(target => ({ target, element: this.lookup()(target) }))
      .filter(item => item.element?.contains(hit));
    // A registered button inside a registered form wins over the outer form.
    const match = matches.find(item => !matches.some(other => item !== other && item.element?.contains(other.element)));
    this.outlined = match?.element ?? hit.closest('button,a,h1,h2,h3,h4,h5,h6,p,form,img,input,textarea,select') ?? hit;
    const target = match?.target.id ?? 'page';
    const box = match?.element?.getBoundingClientRect() ?? this.documentBox();
    const pin = placePin(target, box, x, y);
    this.pin.set(pin ?? undefined);
    if (!pin) {
      this.warning.set('No se pudo señalar esta zona. Prueba en otro punto o usa la lista.');
      this.marker.set(null);
      this.ring.set(null);
      this.href.set('');
      return;
    }
    this.draw();
  }

  private registered(id: string): HTMLElement | null {
    const target = this.context().page.targets.find(t => t.id === id);
    return target ? this.lookup()(target) : null;
  }

  private documentBox() {
    const win = this.doc.defaultView!;
    const root = this.doc.documentElement;
    // The shell can scroll its full-height body instead of the document element.
    const body = this.doc.body;
    return {
      left: -win.scrollX - body.scrollLeft, top: -win.scrollY - body.scrollTop,
      width: Math.max(root.scrollWidth, body.scrollWidth),
      height: Math.max(root.scrollHeight, body.scrollHeight),
    };
  }

  private draw(): void {
    const pin = this.pin();
    if (!pin) return;
    const win = this.doc.defaultView!;
    const target = this.registered(pin.target);
    const active = resolveQaContext(environment, new URL(win.location.href),
      this.store.siteConfig(), this.store.pageConfig(), this.context().preview);
    if (active?.page !== this.context().page || (pin.target !== 'page' && !target)) {
      this.marker.set(null);
      this.ring.set(null);
      this.href.set('');
      this.warning.set('Este elemento ya no está visible en esta página.');
      return;
    }
    const box = target?.getBoundingClientRect() ?? this.documentBox();
    const point = pinLocation(pin, box);
    this.marker.set(point);
    this.above.set(point.y > win.innerHeight / 2);
    this.ring.set((target ?? this.outlined)?.getBoundingClientRect() ?? null);
    const changed = Math.round(box.width) !== pin.width || Math.round(box.height) !== pin.height;
    this.warning.set(changed ? (this.review()
      ? 'El tamaño cambió. La posición es aproximada.'
      : 'El tamaño cambió. Vuelve a señalar el punto.') : '');
    this.href.set(!this.review() && !changed
      ? reportDestination(this.context(), pin.target, win.innerWidth, pin) ?? '' : '');
  }

  confirm(event: MouseEvent): void {
    const href = (event.currentTarget as HTMLAnchorElement).href;
    this.draw();
    if (!this.href() || href !== this.href()) {
      event.preventDefault();
      return;
    }
    this.done.emit();
  }
}
