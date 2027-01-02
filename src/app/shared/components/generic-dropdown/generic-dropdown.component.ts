import { ConnectedPosition, OverlayRef } from '@angular/cdk/overlay';
import { DomPortalOutlet, TemplatePortal } from '@angular/cdk/portal';

import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  Injector,
  Input,
  input,
  output,
  signal,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
} from '@angular/core';
import { resolveLocaleMapValue } from '../../i18n/locale.utils';
import { AngoraCombosService } from '../../services/angora-combos.service';
import { LanguageService } from '../../services/language.service';
import { OverlayPositioningService } from '../../services/overlay-positioning.service';
import { DRAFT_RUNTIME_STICKY_QUERY_PARAMS } from '../../services/draft-runtime.service';
import { resolveDynamicValue } from '../../utility/component-orchestrator.utility';
import { navigateInCurrentWindow } from '../../utility/navigation/browser-navigation.utility';
import { resolveNavigationTarget, toNavigationHref } from '../../utility/navigation/navigation-target.utility';
import { GenericButtonComponent } from '../generic-button/generic-button.component';
import type {
  DropdownConfig,
  DropdownItem,
  MenuTemplateContext,
} from './generic-dropdown.types';

let dropdownMenuIdCounter = 0;

const DROPDOWN_DEFAULT: Required<Pick<DropdownConfig, 'closeOnSelect'>> = {
  closeOnSelect: true,
};

@Component({
  selector: 'generic-dropdown',
  imports: [GenericButtonComponent],
  templateUrl: './generic-dropdown.component.html',
  styleUrls: ['./generic-dropdown.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GenericDropdown {
  private readonly vcr = inject(ViewContainerRef);
  private readonly combos = inject(AngoraCombosService);
  private readonly language = inject(LanguageService);
  private readonly injector = inject(Injector);
  private overlayRef: OverlayRef | null = null;
  private inlineOutlet: DomPortalOutlet | null = null;
  private inlinePortal: TemplatePortal | null = null;
  private inlineMenuRoot: HTMLElement | null = null;
  private host = inject(ElementRef<HTMLElement>);
  private readonly defaultMenuId = `dd-menu-${++dropdownMenuIdCounter}`;

  readonly items = input<readonly DropdownItem[]>([]);
  readonly config = input<DropdownConfig | null>(null);
  readonly opened = signal(false);
  readonly selectItem = output<DropdownItem>();
  readonly classes = computed<string>(() =>
    this.resolveString(this.config()?.classes)
  );
  readonly buttonClasses = computed<string>(() =>
    this.resolveString(this.config()?.buttonClasses)
  );
  readonly itemLinkClasses = computed<string>(() =>
    this.resolveString(this.config()?.itemLinkClasses)
  );
  readonly selectedItemClasses = computed<string>(() =>
    this.resolveString(this.config()?.selectedItemClasses)
  );
  readonly disabledItemClasses = computed<string>(() =>
    this.resolveString(this.config()?.disabledItemClasses)
  );
  readonly menuContainerClasses = computed<string>(() =>
    this.resolveString(this.config()?.menuContainerClasses)
  );
  readonly menuNavClasses = computed<string>(() =>
    this.resolveString(this.config()?.menuNavClasses)
  );
  readonly menuListClasses = computed<string>(() =>
    this.resolveString(this.config()?.menuListClasses)
  );
  readonly triggerRole = computed<string | undefined>(() =>
    this.resolveOptionalString(this.config()?.triggerRole)
  );
  readonly ariaLabel = computed<string | undefined>(() =>
    this.resolveOptionalString(this.config()?.ariaLabel)
  );
  readonly menuId = computed<string>(
    () =>
      this.resolveOptionalString(this.config()?.menuId) ?? this.defaultMenuId
  );
  readonly menuRole = computed<'menu' | 'listbox'>(
    () => this.config()?.menuRole ?? 'menu'
  );
  readonly itemRole = computed<'menuitem' | 'option'>(
    () => this.config()?.itemRole ?? 'menuitem'
  );
  readonly selectedItemId = computed<string>(() => {
    const raw = this.resolveValue(this.config()?.selectedItemId);
    return raw == null ? '' : String(raw).trim();
  });
  readonly renderMode = computed<'overlay' | 'inline'>(
    () => this.config()?.renderMode ?? 'overlay'
  );
  readonly menuContainerId = computed<string | null>(
    () => this.resolveOptionalString(this.config()?.menuContainerId) ?? null
  );
  readonly normalizedItems = computed<readonly DropdownItem[]>(() => {
    const raw = this.resolveValue(this.items() as unknown);

    const entries = Array.isArray(raw)
      ? raw.filter(
          (item): item is DropdownItem => !!item && typeof item === 'object'
        )
      : raw && typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>).filter(
          (item): item is DropdownItem => !!item && typeof item === 'object'
        )
      : [];

    return entries.map((item) => this.normalizedItem(item));
  });

  readonly stateClasses = computed(() =>
    this.opened() ? 'ank-opacity-100' : 'ank-opacity-80'
  );
  readonly activeIndex = signal<number>(-1); // exposed for aria-activedescendant
  private menuItems: HTMLElement[] = [];
  private menuKeydownUnlisten: (() => void) | null = null;
  private triggerBtn!: HTMLButtonElement;
  private navigationUnlisten: (() => void) | null = null;
  @Input('menuTpl') menuTpl!: TemplateRef<unknown>; // scaffold placeholder (template reference)
  @ViewChild('defaultMenuTpl', { static: true })
  private defaultMenuTpl!: TemplateRef<MenuTemplateContext>;

  constructor() {
    if (typeof window === 'undefined') {
      return;
    }

    const closeOnNavigation = () => {
      if (this.opened()) {
        this.close(false);
      }
    };
    window.addEventListener('popstate', closeOnNavigation);
    this.navigationUnlisten = () =>
      window.removeEventListener('popstate', closeOnNavigation);
  }

  ngAfterViewInit(): void {
    // capture trigger for focus restoration
    this.triggerBtn = this.host.nativeElement.querySelector(
      'button[aria-haspopup]'
    ) as HTMLButtonElement;
  }

  ngOnDestroy(): void {
    this.navigationUnlisten?.();
    this.navigationUnlisten = null;
    this.close(false);
  }

  toggle(): void {
    this.opened() ? this.close() : this.open();
  }

  private classTokens(value: string | null | undefined): string[] | undefined {
    const tokens = String(value ?? '')
      .split(/\s+/)
      .map((entry) => entry.trim())
      .filter(Boolean);

    return tokens.length > 0 ? tokens : undefined;
  }

  open(): void {
    // Inline menus render into a normal DOM container (no cdk-overlay-* wrappers)
    if (this.renderMode() === 'inline') {
      if (this.inlineOutlet) return;
      const selector =
        this.resolveOptionalString(this.config()?.inlinePortalTargetSelector) ??
        '';
      const target = selector
        ? (this.host.nativeElement.closest(selector) as HTMLElement | null) ??
          document.querySelector<HTMLElement>(selector) ??
          document.body
        : this.host.nativeElement.parentElement ?? document.body;

      const menuRoot = document.createElement('div');
      const id = this.menuContainerId();
      if (id) menuRoot.id = id;
      const containerClasses = this.menuContainerClasses();
      if (containerClasses) menuRoot.className = containerClasses;
      target.appendChild(menuRoot);
      this.inlineMenuRoot = menuRoot;

      this.inlineOutlet = new DomPortalOutlet(
        menuRoot,
        this.injector.get(ApplicationRef),
        this.injector
      );
      this.inlinePortal = new TemplatePortal(this.defaultMenuTpl, this.vcr, {
        items: this.normalizedItems(),
        select: (item: DropdownItem) => this.handleSelect(item),
      });
      this.inlineOutlet.attach(this.inlinePortal);
      this.listenForMenuKeys(menuRoot);
      this.opened.set(true);
      this.scheduleCssRefresh();
      queueMicrotask(() => this.captureMenuItemsAndFocusFirst());
      return;
    }

    if (this.overlayRef) return;

    const cfg = this.config();
    const originMode = cfg?.overlayOrigin ?? 'host';
    const originEl =
      originMode === 'closestContainer'
        ? (this.host.nativeElement.closest(
            '.ank-container'
          ) as HTMLElement | null)
        : originMode === 'closestHeader'
        ? (this.host.nativeElement.closest('header') as HTMLElement | null)
        : null;
    const originRef = originEl
      ? new ElementRef<HTMLElement>(originEl)
      : this.host;

    const matchWidth = cfg?.overlayMatchWidth ?? 'none';
    const originRect = originRef.nativeElement.getBoundingClientRect();
    const offsetX = matchWidth === 'viewport' ? -originRect.left : 0;

    const positions: readonly ConnectedPosition[] = [
      {
        originX: 'start',
        originY: 'bottom',
        overlayX: 'start',
        overlayY: 'top',
        offsetX,
      },
    ];
    this.overlayRef = this.injector.get(OverlayPositioningService).createConnected(originRef, {
      positions,
      offsetY: cfg?.overlayOffsetY ?? 0,
      // For full-viewport menus, avoid CDK "push" adjusting our left alignment.
      push: matchWidth === 'viewport' ? false : undefined,
      disableFlexibleDimensions: matchWidth === 'viewport' ? true : undefined,
      panelClass: this.classTokens(
        this.resolveOptionalString(cfg?.menuContainerClasses)
      ),
    });

    const portal = new TemplatePortal(
      this.menuTpl ?? this.defaultMenuTpl,
      this.vcr,
      this.menuContext()
    );
    this.overlayRef.attach(portal);
    this.listenForMenuKeys(this.overlayRef.overlayElement);

    if (matchWidth === 'origin') {
      const w = originRef.nativeElement.getBoundingClientRect().width;
      this.overlayRef.updateSize({ width: w });
      this.overlayRef.updatePosition();
    } else if (matchWidth === 'viewport') {
      this.overlayRef.updateSize({ width: '100vw' });
      this.overlayRef.updatePosition();
    }

    this.scheduleCssRefresh();
    this.overlayRef.backdropClick().subscribe(() => this.close());
    this.opened.set(true);
    queueMicrotask(() => this.captureMenuItemsAndFocusFirst());
  }

  handleSelect(it: DropdownItem): void {
    if (this.itemDisabled(it)) return;

    const normalized = this.normalizedItem(it);
    this.selectItem.emit(normalized);

    const cfg = { ...DROPDOWN_DEFAULT, ...(this.config() || {}) };
    if (cfg.closeOnSelect) this.close(!this.itemHasNavigationTarget(it));
  }

  private menuContext(): MenuTemplateContext {
    return {
      items: this.normalizedItems(),
      select: (item: DropdownItem) => this.handleSelect(item),
    };
  }

  close(restoreFocus = true): void {
    this.menuKeydownUnlisten?.();
    this.menuKeydownUnlisten = null;
    this.menuItems = [];
    if (this.renderMode() === 'inline') {
      try {
        this.inlineOutlet?.detach();
        this.inlineOutlet?.dispose();
      } catch {
        /* no-op */
      }
      this.inlinePortal = null;
      this.inlineOutlet = null;
      try {
        this.inlineMenuRoot?.remove();
      } catch {
        /* no-op */
      }
      this.inlineMenuRoot = null;
      this.opened.set(false);
      this.activeIndex.set(-1);
      if (restoreFocus) this.triggerBtn?.focus();
      this.scheduleCssRefresh();
      return;
    }

    this.overlayRef?.dispose();
    this.overlayRef = null;
    this.opened.set(false);
    this.activeIndex.set(-1);
    // restore focus to trigger
    if (restoreFocus) this.triggerBtn?.focus();
    this.scheduleCssRefresh();
  }

  onSelect(it: DropdownItem): void {
    this.handleSelect(it);
  }

  onItemClick(event: MouseEvent, item: DropdownItem): void {
    event.preventDefault();
    if (this.itemDisabled(item)) return;

    const href = this.itemHref(item);
    this.handleSelect(item);
    if (this.itemHasNavigationTarget(item) && href && href !== '#') {
      navigateInCurrentWindow(href);
    }
  }

  @HostListener('keydown', ['$event']) onHostKey(e: KeyboardEvent): void {
    // Portals can also be attached inside the host. Only the trigger belongs to
    // this listener; menu events are handled at their actual rendered root.
    if (e.defaultPrevented || !this.triggerBtn?.contains(e.target as Node)) return;
    if (!this.opened()) {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey) {
        this.open();
        e.preventDefault();
      }
      return;
    }
    // Let the native button click toggle the menu on Enter/Space, rather than
    // selecting whichever menu item was most recently active.
    if (e.key !== 'Enter' && e.key !== ' ') this.onMenuKey(e);
  }

  private listenForMenuKeys(root: HTMLElement): void {
    this.menuKeydownUnlisten?.();
    const listener = (event: KeyboardEvent) => this.onMenuKey(event);
    root.addEventListener('keydown', listener);
    this.menuKeydownUnlisten = () => root.removeEventListener('keydown', listener);
  }

  private onMenuKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || !this.opened()) return;
    const focusedIndex = this.menuItems.findIndex((item) => item.contains(e.target as Node));
    if (focusedIndex < 0 && !this.triggerBtn?.contains(e.target as Node)) return;
    if (focusedIndex >= 0) this.activeIndex.set(focusedIndex);

    if (e.key === 'Escape') {
      this.close();
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      this.moveActive(1);
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      this.moveActive(-1);
      e.preventDefault();
    } else if (e.key === 'Home') {
      this.focusBoundary();
      e.preventDefault();
    } else if (e.key === 'End') {
      this.focusBoundary(true);
      e.preventDefault();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (focusedIndex >= 0 && !this.isDisabled(this.menuItems[focusedIndex])) {
        this.menuItems[focusedIndex].click();
      }
    } else if (e.key === 'Tab') {
      // Restore the trigger before the native Tab default action so traversal
      // starts from the menu's logical location, not a removed portal node.
      this.close();
    }
  }

  private captureMenuItemsAndFocusFirst(): void {
    if (!this.opened()) return;
    const root =
      this.renderMode() === 'inline'
        ? this.inlineMenuRoot
        : this.overlayRef?.overlayElement;
    const list = root?.querySelectorAll(`a[role="${this.itemRole()}"]`);
    this.menuItems = list ? (Array.from(list) as HTMLElement[]) : [];
    this.focusBoundary();
  }

  private focusBoundary(last = false): void {
    const step = last ? -1 : 1;
    let idx = last ? this.menuItems.length - 1 : 0;
    while (idx >= 0 && idx < this.menuItems.length && this.isDisabled(this.menuItems[idx])) {
      idx += step;
    }
    this.setActive(idx);
  }

  private moveActive(delta: number): void {
    const count = this.menuItems.length;
    for (let step = 1; step <= count; step++) {
      const idx = (this.activeIndex() + delta * step + count) % count;
      if (!this.isDisabled(this.menuItems[idx])) {
        this.setActive(idx);
        return;
      }
    }
    this.setActive(-1);
  }

  private setActive(idx: number): void {
    const active = this.menuItems[idx] && !this.isDisabled(this.menuItems[idx]) ? idx : -1;
    this.activeIndex.set(active);
    this.menuItems.forEach((el, i) => {
      el.tabIndex = i === active ? 0 : -1;
      if (i === active) el.focus();
    });
  }

  private isDisabled(el: Element | null | undefined): boolean {
    if (!el) return true;
    return el.getAttribute('aria-disabled') === 'true';
  }

  itemDisabled(item: DropdownItem): boolean {
    return Boolean(this.resolveValue(item.disabled) ?? false);
  }

  isSelectedItem(item: DropdownItem): boolean {
    const selected = this.selectedItemId();
    if (!selected) return false;

    return selected === this.itemValue(item) || selected === item.id;
  }

  itemClasses(item: DropdownItem): string {
    return [
      this.itemLinkClasses(),
      this.isSelectedItem(item) ? this.selectedItemClasses() : '',
      this.itemDisabled(item) ? this.disabledItemClasses() : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  resolveValue(value: unknown): unknown {
    return resolveDynamicValue(value as never);
  }

  private resolveString(value: unknown): string {
    const resolved = this.resolveValue(value);
    return resolved == null ? '' : String(resolved);
  }

  private resolveOptionalString(value: unknown): string | undefined {
    const resolved = this.resolveString(value).trim();
    return resolved.length > 0 ? resolved : undefined;
  }

  private scheduleCssRefresh(delayMs = 350): void {
    this.combos.scheduleCssCreate(delayMs);
  }

  private resolveText(value: unknown): string {
    const raw = this.resolveValue(value);
    if (typeof raw === 'string' && raw.trim().length > 0) return raw;

    const localized = resolveLocaleMapValue(
      raw,
      this.language.currentLanguage()
    );
    return typeof localized === 'string' && localized.trim().length > 0
      ? localized
      : '';
  }

  itemLabel(item: DropdownItem): string {
    const label = this.resolveText(item.label);
    if (label) return label;

    if (typeof item.id === 'string' && item.id.trim().length > 0)
      return item.id;
    return '';
  }

  itemValue(item: DropdownItem): string {
    const raw = this.resolveValue(item.value);
    if (typeof raw === 'string' && raw.trim().length > 0) return raw;

    return typeof item.id === 'string' ? item.id.trim() : '';
  }

  itemHref(item: DropdownItem): string {
    const explicitHref = this.resolveValue(
      (item as Record<string, unknown>)['href']
    );
    if (typeof explicitHref === 'string' && explicitHref.trim().length > 0) {
      return this.navigationHref(explicitHref, item);
    }

    const value = this.itemValue(item).trim();
    return this.navigationHref(value, item);
  }

  private navigationHref(value: unknown, item: DropdownItem): string {
    return resolveNavigationTarget(toNavigationHref(value), {
      stickyQueryParams: item.preserveLanguageQueryParam === false
        ? DRAFT_RUNTIME_STICKY_QUERY_PARAMS.filter((key) => key !== 'lang')
        : DRAFT_RUNTIME_STICKY_QUERY_PARAMS,
    }).href || '#';
  }

  private itemHasNavigationTarget(item: DropdownItem): boolean {
    const explicitHref = this.resolveValue((item as Record<string, unknown>)['href']);
    if (typeof explicitHref === 'string' && explicitHref.trim().length > 0) return true;

    const value = this.itemValue(item).trim();
    return value.startsWith('/') || value.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(value);
  }

  itemAriaLabel(item: DropdownItem): string {
    const ariaLabel = this.resolveText(
      (item as Record<string, unknown>)['ariaLabel']
    );
    return ariaLabel || this.itemLabel(item);
  }

  normalizedItem(item: DropdownItem): DropdownItem {
    const href = this.itemHref(item);

    return {
      ...item,
      label: this.itemLabel(item),
      value: this.itemValue(item),
      href: this.itemHasNavigationTarget(item) && href !== '#' ? href : undefined,
      ariaLabel: this.itemAriaLabel(item),
      disabled: this.itemDisabled(item),
    };
  }
}
