import { AnalyticsCategories } from '@/app/shared/services/analytics.events';
import { AnalyticsService } from '@/app/shared/services/analytics.service';
import { AngoraCombosService } from '@/app/shared/services/angora-combos.service';
import { ConfigBootstrapService } from '@/app/shared/services/config-bootstrap.service';
import { ConfigSourceService } from '@/app/shared/services/config-source.service';
import { ConfigStoreService } from '@/app/shared/services/config-store.service';
import { ConfigurationsOrchestratorService } from '@/app/shared/services/configurations-orchestrator';
import { ComboCatalogRuntimeService } from '@/app/shared/services/combo-catalog-runtime.service';
import { DraftFontService } from '@/app/shared/services/draft-font.service';
import { DRAFT_RUNTIME_STICKY_QUERY_PARAMS, DraftRuntimeService } from '@/app/shared/services/draft-runtime.service';
import { RuntimeDataSourceService } from '@/app/shared/services/runtime-data-source.service';
import { RuntimeConfigService } from '@/app/shared/services/runtime-config.service';
import { ThemeService } from '@/app/shared/services/theme.service';
import { I18nService } from '@/app/shared/services/i18n.service';
import { AuthFacade } from '@/app/state/auth/auth.facade';
import { AuthRuntimeService } from '@/app/state/auth/auth-runtime.service';
import { FixedArticleDeskService } from '@/app/state/blog/fixed-article-desk.service';
import { applyNavigationScroll, currentBrowserPath, dispatchClientNavigationEnd, navigateInCurrentWindow } from '@/app/shared/utility/navigation/browser-navigation.utility';
import { findPublishedContentHubArticleForPath, matchContentHubArticleRoute } from '@/app/shared/utility/content-hub/content-hub-public-route';
import { normalizeDraftRoutePath } from '@/app/shared/utility/route-matching/draft-route-matching';
import { environment } from '@/environments/environment';
import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { LoadingCurtainService } from './loading-curtain.service';
import { AuthBrowserFlowService } from '@/app/state/auth/auth-browser-flow.service';
import type { AnalyticsEventPayload } from '@/app/shared/services/analytics.events';
import type { TComponentsPayload, TDraftSiteRouteEntry, TRuntimeDataSourceConfig } from '@/app/shared/types/config-payloads.types';

@Injectable({ providedIn: 'root' })
export class RuntimeService {
    private readonly prefetchSiblingCap = 5;
    private readonly protectedRouteAccessTimeoutMs = 12_000;
    private readonly configBootstrap = inject(ConfigBootstrapService);
    private readonly configSource = inject(ConfigSourceService);
    private readonly orchestrator = inject(ConfigurationsOrchestratorService);
    private readonly draftRuntime = inject(DraftRuntimeService);
    private readonly draftFonts = inject(DraftFontService);
    private readonly combosService = inject(AngoraCombosService);
    private readonly analytics = inject(AnalyticsService);
    private readonly runtimeDataSources = inject(RuntimeDataSourceService);
    private readonly configStore = inject(ConfigStoreService);
    private readonly runtimeConfig = inject(RuntimeConfigService);
    private readonly comboCatalogRuntime = inject(ComboCatalogRuntimeService);
    private readonly auth = inject(AuthFacade);
    private readonly authRuntime = inject(AuthRuntimeService);
    private readonly articleDesk = inject(FixedArticleDeskService);
    private readonly authBrowserFlow = inject(AuthBrowserFlowService);
    private readonly theme = inject(ThemeService);
    private readonly i18n = inject(I18nService);
    private readonly loadingCurtain = inject(LoadingCurtainService);
    private readonly platformId = inject(PLATFORM_ID);
    private readonly isBrowser = isPlatformBrowser(this.platformId);

    readonly rootComponentsIds = signal<readonly string[]>([]);
    readonly modalRootIds = signal<readonly string[]>([]);
    readonly debugWorkspaceRootIds = signal<readonly string[]>([]);
    readonly debugWorkspaceModalRootIds = signal<readonly string[]>([]);
    private readonly privateRouteLoadingState = signal<{
        readonly active: boolean;
        readonly phase: 'session' | 'content' | null;
    }>({
        active: false,
        phase: null,
    });
    readonly privateRouteLoading = this.privateRouteLoadingState.asReadonly();
    private initializeQueue: Promise<void> = Promise.resolve();
    private debugWorkspaceEnabled = false;
    private debugWorkspaceInit: Promise<void> | null = null;
    private cssMutationObserver: MutationObserver | null = null;
    private navigationUnlisten: (() => void) | null = null;
    private pendingBrowserNavigationHref: string | null = null;
    private pendingBrowserNavigationReplace = false;
    private currentLanguageResolver: (() => string) | null = null;
    private showDebugWorkspaceResolver: (() => boolean) | null = null;
    private renderedClassesRoot: HTMLElement | null = null;
    private hasCompletedInitialBootstrap = false;
    private hasRequestedInitialBootstrap = false;
    private initializeId = 0;
    private initialPageViewTracked = false;
    private measurement?: { update(language: string): void; dispose(): void };
    private measurementRoute?: { path: string; pageId: string; language: string; mounted: boolean };
    private postBootstrapBrowserWorkId = 0;
    private renderedCssUpdateId = 0;
    private renderedCssUpdateScheduled = false;
    private loadingCurtainReadyId = 0;
    private activeCssReadinessSignature: string | null = null;
    private completedCssReadinessSignature: string | null = null;
    private cssReadinessAbortController: AbortController | null = null;
    private lastInitializeLanguage: string | undefined;
    private readonly cssReadyRetryDelayMs = 250;
    private readonly cssRenderedComboRetryDelayMs = 50;
    private readonly cssReadyAttemptWaitMs = 750;
    private readonly cssReadyMaxWaitMs = 20_000;
    private readonly cssReadySoftFallbackMs = 2_500;
    private readonly criticalRenderedTextCombos = [
        { className: 'sectionTitle', tokenName: 'titleColor' },
        { className: 'sectionSubtitle', tokenName: 'secondaryTitleColor' },
        { className: 'heroCaption', tokenName: 'secondaryTitleColor' },
    ] as const;

    connect(options: {
        host: HTMLElement;
        destroyRef: DestroyRef;
        showDebugWorkspace: () => boolean;
        currentLanguage: () => string;
    }): void {
        if (options.destroyRef.destroyed) {
            return;
        }

        this.currentLanguageResolver = options.currentLanguage;
        this.showDebugWorkspaceResolver = options.showDebugWorkspace;
        this.debugWorkspaceEnabled = options.showDebugWorkspace();
        this.renderedClassesRoot = options.host;
        if (this.isBrowser) {
            this.bindCssMutationRefresh(options.host);
            this.bindNavigationRefresh();
            this.flushPendingBrowserNavigation();
        }

        options.destroyRef.onDestroy(() => this.disconnect());

        if (!this.hasCompletedInitialBootstrap) {
            if (this.hasRequestedInitialBootstrap) {
                return;
            }

            void this.initialize(options.currentLanguage())
                .catch((error) => {
                    this.hasRequestedInitialBootstrap = false;
                    console.error('[Runtime] Initial page bootstrap failed.', error);
                });
            return;
        }

        // Completed payloads survive disconnect, but document-scoped resources do not.
        const siteConfig = this.configStore.siteConfig();
        if (siteConfig) void this.draftFonts.activate(siteConfig.domain, siteConfig.site?.fonts);
        this.mountMeasurement();
        this.configureDebugWorkspaceAfterConnect();
    }

    disconnect(): void {
        this.initializeId++;
        this.draftFonts.clear();
        if (!this.hasCompletedInitialBootstrap) {
            this.hasRequestedInitialBootstrap = false;
        }
        this.analytics.stopPageEngagementTracking();
        this.disposeMeasurement(true);
        this.runtimeDataSources.stop();
        this.combosService.stopCssRuntime();
        this.postBootstrapBrowserWorkId++;
        this.renderedCssUpdateId++;
        this.renderedCssUpdateScheduled = false;
        this.loadingCurtainReadyId++;
        this.cancelActiveCssReadinessCycle();
        this.completedCssReadinessSignature = null;
        this.navigationUnlisten?.();
        this.navigationUnlisten = null;
        this.pendingBrowserNavigationHref = null;

        try {
            this.cssMutationObserver?.disconnect();
        } catch {
            // no-op
        }

        this.cssMutationObserver = null;
        this.currentLanguageResolver = null;
        this.showDebugWorkspaceResolver = null;
        this.renderedClassesRoot = null;
    }

    requestCssCreate(delayMs = 0): void {
        this.combosService.scheduleCssCreate(delayMs);
    }

    requestRenderedComponentsCssUpdate(): void {
        if (!this.isBrowser) {
            return;
        }

        const authoredClasses = this.orchestrator.getAllTheClassesFromComponents();
        const renderedClasses = this.combosService.collectRenderedDomClasses(this.renderedClassesRoot ?? undefined);
        const requiredCssClasses = [...authoredClasses, ...renderedClasses];
        const signature = this.cssReadinessSignature(requiredCssClasses);
        this.beginCssReadinessCycle('rendered-components-css-updated', requiredCssClasses, signature);
    }

    private beginCssReadinessCycle(
        reason: string,
        requiredCssClasses: readonly string[],
        signature: string,
    ): void {
        if (signature === this.activeCssReadinessSignature) {
            return;
        }

        if (signature === this.completedCssReadinessSignature) {
            if (this.activeCssReadinessSignature !== null) {
                this.loadingCurtainReadyId++;
                this.cancelActiveCssReadinessCycle();
            }
            return;
        }

        this.cancelActiveCssReadinessCycle();
        const readyId = ++this.loadingCurtainReadyId;
        const controller = new AbortController();
        this.activeCssReadinessSignature = signature;
        this.cssReadinessAbortController = controller;

        try {
            this.combosService.updateClasses(requiredCssClasses);
            this.theme.applyTheme();
            this.hideLoadingCurtainAfterCssReady(
                reason,
                Date.now(),
                requiredCssClasses,
                readyId,
                signature,
                controller.signal,
            );
        } catch (error) {
            this.failCssReadinessCycle(readyId, signature, controller.signal);
            throw error;
        }
    }

    async initialize(lang?: string): Promise<void> {
        if (!this.hasCompletedInitialBootstrap) {
            this.hasRequestedInitialBootstrap = true;
        }

        const nextLanguage = lang ?? this.lastInitializeLanguage;
        if (lang !== undefined) {
            this.lastInitializeLanguage = lang;
        }
        const initializeId = this.initializeId;
        this.initializeQueue = this.initializeQueue
            .catch(() => undefined)
            .then(async () => {
                if (initializeId !== this.initializeId) return;
                this.debugWorkspaceEnabled = this.showDebugWorkspaceResolver?.() ?? false;
                await this.ensureDebugWorkspaceConfigured();
                if (initializeId !== this.initializeId) return;
                await this.doInitialize(nextLanguage, initializeId);
                if (initializeId !== this.initializeId) return;
                this.hasCompletedInitialBootstrap = this.hasRenderableState();
            });

        return this.initializeQueue;
    }

    private hasRenderableState(): boolean {
        return this.rootComponentsIds().length > 0
            || this.modalRootIds().length > 0
            || this.debugWorkspaceRootIds().length > 0
            || this.debugWorkspaceModalRootIds().length > 0;
    }

    private async ensureDebugWorkspaceConfigured(): Promise<void> {
        if (!this.debugWorkspaceEnabled) {
            this.debugWorkspaceInit = null;
            this.debugWorkspaceRootIds.set([]);
            this.debugWorkspaceModalRootIds.set([]);
            this.orchestrator.setAuxiliaryComponentsFromPayload('debug-workspace', null);
            this.combosService.clearAuxiliaryCombos('debug-workspace');
            return;
        }

        if (!this.debugWorkspaceInit) {
            this.debugWorkspaceInit = this.loadDebugWorkspacePayloads();
        }

        await this.debugWorkspaceInit;
    }

    private configureDebugWorkspaceAfterConnect(): void {
        if (!this.debugWorkspaceEnabled) {
            return;
        }

        void this.ensureDebugWorkspaceConfigured()
            .then(() => {
                this.modalRootIds.set(this.resolveModalRootIds(this.modalRootIds()));
                this.requestRenderedComponentsCssUpdate();
            })
            .catch(() => undefined);
    }

    private async loadDebugWorkspacePayloads(): Promise<void> {
        const [pageConfig, components, combos] = await Promise.all([
            this.configSource.loadDebugWorkspacePageConfig?.() ?? Promise.resolve(null),
            this.configSource.loadDebugWorkspaceComponents?.() ?? Promise.resolve(null),
            this.configSource.loadDebugWorkspaceCombos?.() ?? Promise.resolve(null),
        ]);

        this.orchestrator.setAuxiliaryComponentsFromPayload('debug-workspace', components);
        this.combosService.setAuxiliaryCombos('debug-workspace', combos);
        this.debugWorkspaceRootIds.set(pageConfig?.rootIds ?? []);
        this.debugWorkspaceModalRootIds.set(pageConfig?.modalRootIds ?? []);
    }

    private resolveAuthRedirectHref(redirectTo: string): string {
        if (!this.isSafeSameOriginRedirectPath(redirectTo)) {
            return '/';
        }

        if (!this.isBrowser || typeof window === 'undefined' || !window.location) {
            return redirectTo;
        }

        const nextUrl = new URL(redirectTo, window.location.href);
        const currentUrl = new URL(window.location.href);
        DRAFT_RUNTIME_STICKY_QUERY_PARAMS.forEach((key) => {
            if (!nextUrl.searchParams.has(key) && currentUrl.searchParams.has(key)) {
                nextUrl.searchParams.set(key, currentUrl.searchParams.get(key) ?? '');
            }
        });
        return `${ nextUrl.pathname || '/' }${ nextUrl.search || '' }${ nextUrl.hash || '' }`;
    }

    private isSafeSameOriginRedirectPath(value: string): boolean {
        return value.length > 0
            && value.startsWith('/')
            && !value.startsWith('//')
            && !value.includes('\\')
            && !/[\s\u0000-\u001F\u007F]/.test(value);
    }

    private async doInitialize(lang: string | undefined, initializeId: number): Promise<void> {
        let protectedRouteLoadingStarted = false;
        let keepPrivateRouteLoading = false;
        try {
            const context = await this.draftRuntime.resolveActiveDraftContext();
            if (initializeId !== this.initializeId) return;
            const publicRoute = context.route && !context.publicRedirect && !context.notFound
                && context.originRole !== 'protected-admin' && !this.isProtectedRoute(context.route)
                && context.route.pageId === context.pageId && context.route.path === normalizeDraftRoutePath(context.path);
            if (!publicRoute) this.disposeMeasurement();
            if (context.publicRedirect) {
                if (this.isBrowser) this.navigateWhenBrowserShellReady(context.publicRedirect, true);
                return;
            }
            if (!await this.articleDesk.prepareNavigation(context)) return;
            if (initializeId !== this.initializeId) return;
            if (!context.domain || !context.pageId) {
                this.clearPrivateRouteLoading();
                this.clearRenderedDraft(context.domain, context.pageId);
                this.loadingCurtain.hideWhenReady('missing-draft-context');
                if (this.runtimeConfig.isDebugMode()) {
                    console.warn('[Runtime] Skipping page bootstrap until a draft domain and page are selected.', {
                        domain: context.domain,
                        pageId: context.pageId,
                        path: context.path,
                    });
                }
                return;
            }

            protectedRouteLoadingStarted = this.isProtectedRoute(context.route);
            if (protectedRouteLoadingStarted) {
                this.setPrivateRouteLoading('session');
            } else {
                this.clearPrivateRouteLoading();
            }

            const remoteAuthResolved = await this.withProtectedRouteTimeout(
                this.runtimeConfig.resolveRemoteAuth(context.domain, context),
                protectedRouteLoadingStarted,
                false,
            );
            if (initializeId !== this.initializeId) return;
            if (!remoteAuthResolved && this.runtimeConfig.isDebugMode()) {
                console.warn('[Runtime] Remote auth runtime resolution failed closed.', {
                    reason: this.runtimeConfig.remoteAuthError(),
                });
            }

            this.auth.restoreSession();
            const callbackResult = await this.withProtectedRouteTimeout(
                this.authBrowserFlow.completeCallbackFromCurrentUrl(),
                protectedRouteLoadingStarted,
                { handled: false, redirectTo: null, reason: 'not-callback-route' },
            );
            if (initializeId !== this.initializeId) return;
            if (callbackResult.handled && callbackResult.redirectTo) {
                this.clearRenderedDraft(context.domain, context.pageId);
                this.loadingCurtain.hideWhenReady(`auth-callback-${ callbackResult.reason }`);
                if (this.isBrowser) {
                    this.navigateWhenBrowserShellReady(this.resolveAuthRedirectHref(callbackResult.redirectTo));
                }
                return;
            }

            const routeAccess = await this.withProtectedRouteTimeout(
                this.authRuntime.evaluateRouteAccessAsync(context.route),
                protectedRouteLoadingStarted,
                {
                    allowed: false,
                    reason: 'auth-required',
                    redirectTo: context.route?.auth?.redirectTo ?? '/acceso',
                    requiredGroups: context.route?.auth?.allowedGroups ?? [],
                },
            );
            if (initializeId !== this.initializeId) return;
            if (!routeAccess.allowed) {
                this.clearRenderedDraft(context.domain, context.pageId);
                this.auth.requestSignIn(this.authRuntime.profile()?.provider);
                this.loadingCurtain.hideWhenReady(`auth-route-${ routeAccess.reason }`);
                // SSR has no response redirect hook in this runtime; protected drafts render no private content.
                keepPrivateRouteLoading = !this.isBrowser && protectedRouteLoadingStarted;
                if (this.isBrowser && routeAccess.redirectTo) {
                    this.navigateWhenBrowserShellReady(this.resolveAuthRedirectHref(routeAccess.redirectTo));
                }
                return;
            }

            if (protectedRouteLoadingStarted) {
                this.setPrivateRouteLoading('content');
            }

            const pageId = context.pageId;
            const boot = await this.configBootstrap.load({
                domain: context.domain,
                pageId,
                lang,
                ...(context.route?.language ? { routeLanguage: context.route.language } : {}),
                routePath: context.path,
                routeParams: context.routeParams,
            });
            if (initializeId !== this.initializeId) return;

            const domain = boot.domain || context.domain;
            this.loadingCurtain.configureFromDraft();
            const pageConfig = boot.pageConfig;
            const componentsPayload = boot.components;
            const validationIssues = this.configStore.validationIssues();
            const hasRenderableComponents = !!componentsPayload && Object.keys(componentsPayload.components ?? {}).length > 0;
            const rootIds = pageConfig?.rootIds ?? [];
            const modalRootIds = this.resolveModalRootIds(pageConfig?.modalRootIds ?? []);

            if (validationIssues.length > 0 || !hasRenderableComponents || rootIds.length === 0) {
                this.clearRenderedDraft(domain, pageId);
                this.loadingCurtain.hideWhenReady('invalid-draft-payload');
                if (this.runtimeConfig.isDebugMode()) {
                    console.error('[Drafts] Draft render aborted because the active payload set is invalid.', {
                        domain,
                        pageId,
                        validationIssues,
                        hasRenderableComponents,
                        rootIds,
                    });
                }
                return;
            }

            const dataSources = this.configStore.siteConfig()?.runtime?.dataSources ?? [];
            const [comboCatalogLoaded] = await Promise.all([
                this.comboCatalogRuntime.load(domain, pageId),
                this.draftFonts.activate(domain, this.configStore.siteConfig()?.site?.fonts),
            ]);
            if (initializeId !== this.initializeId) return;
            if (!comboCatalogLoaded && this.runtimeConfig.isDebugMode()) {
                console.warn('[Runtime] Combo catalog runtime resolution failed; continuing with local draft combos.');
            }

            if (this.isBrowser) {
                this.installRenderedDraft(domain, pageId, componentsPayload, rootIds, modalRootIds);
                const site = this.configStore.siteConfig();
                if (publicRoute && site?.runtime?.consentMeasurement && pageId !== site.notFoundPageId) {
                    this.measurementRoute = {
                        path: normalizeDraftRoutePath(context.path), pageId, mounted: false,
                        language: boot.i18n?.lang || context.route?.language || lang || document.documentElement.lang,
                    };
                    this.mountMeasurement();
                } else {
                    this.disposeMeasurement();
                }
                await this.articleDesk.start(context);
                void this.startRuntimeDataSources(domain, pageId, dataSources, context.routeParams);
            } else {
                await this.startRuntimeDataSources(domain, pageId, dataSources, context.routeParams);
                if (initializeId !== this.initializeId) return;
                this.installRenderedDraft(domain, pageId, componentsPayload, rootIds, modalRootIds);
            }

            this.scheduleRenderedComponentsCssUpdate();
            const initialPageViewLabel = this.resolveCurrentBrowserUrlLabel();
            this.schedulePostBootstrapBrowserWork(() => {
                if (this.shouldSkipPostBootstrapBrowserWork()) {
                    return;
                }
                if (context.originRole === 'protected-admin') return;

                this.analytics.initializeRuntimeState();
                this.analytics.startPageEngagementTracking(this.configStore.analytics());
                this.prefetchSiblingRoutes(domain, pageId, lang, context.path);
                this.trackInitialPageView(initialPageViewLabel);
            });
        } finally {
            if (protectedRouteLoadingStarted && !keepPrivateRouteLoading) {
                this.clearPrivateRouteLoading();
            }
        }
    }

    private loadMeasurement() {
        return import('@/app/shared/services/consented-site');
    }

    private mountMeasurement(): void {
        const route = this.measurementRoute;
        if (!this.isBrowser || !route || route.mounted) return;
        const site = this.configStore.siteConfig();
        if (!site?.runtime?.consentMeasurement || route.path !== normalizeDraftRoutePath(window.location.pathname)
            || route.pageId === site.notFoundPageId || this.configStore.validationIssues().length
            || !site.routes.some(r => r.path === route.path && r.pageId === route.pageId && !r.auth?.required)) {
            this.disposeMeasurement();
            return;
        }
        // A shell can connect while the app initializer is still importing the optional bundle.
        route.mounted = true;
        if (this.measurement) {
            this.measurement.update(route.language);
            return;
        }
        const id = this.initializeId;
        const calendar = this.configStore.variables()?.variables.ctaTargets?.['calendlyUrl'] ?? '';
        void this.loadMeasurement().then(({ startSiteMeasurement }) => {
            if (this.initializeId !== id || this.measurementRoute !== route) return;
            if (normalizeDraftRoutePath(window.location.pathname) !== route.path || this.configStore.siteConfig() !== site) {
                this.disposeMeasurement();
                return;
            }
            this.measurement = startSiteMeasurement(document, site, calendar, window.location.origin);
            this.measurement.update(route.language);
        }).catch(() => {
            if (this.initializeId === id && this.measurementRoute === route) this.disposeMeasurement(true);
        });
    }

    private disposeMeasurement(keepRoute = false): void {
        if (!keepRoute) this.measurementRoute = undefined;
        else if (this.measurementRoute) this.measurementRoute.mounted = false;
        this.measurement?.dispose();
        this.measurement = undefined;
    }

    private isProtectedRoute(route: TDraftSiteRouteEntry | null | undefined): boolean {
        return route?.auth?.required === true;
    }

    private withProtectedRouteTimeout<T>(promise: Promise<T>, active: boolean, fallback: T): Promise<T> {
        if (!active || !this.isBrowser || this.protectedRouteAccessTimeoutMs <= 0) {
            return promise;
        }

        return new Promise<T>((resolve) => {
            const timeout = window.setTimeout(() => {
                resolve(fallback);
            }, this.protectedRouteAccessTimeoutMs);

            promise
                .then(resolve, () => resolve(fallback))
                .finally(() => window.clearTimeout(timeout));
        });
    }

    private isProtectedBrowserRoute(route: TDraftSiteRouteEntry | null | undefined): boolean {
        return this.isBrowser && this.isProtectedRoute(route);
    }

    private installRenderedDraft(
        domain: string,
        pageId: string,
        componentsPayload: TComponentsPayload,
        rootIds: readonly string[],
        modalRootIds: readonly string[],
    ): void {
        this.orchestrator.setExternalComponentsFromPayload(componentsPayload);
        this.prewarmAuthoredComponentsCss();
        this.rootComponentsIds.set(rootIds);
        this.modalRootIds.set(modalRootIds);
        this.orchestrator.setDraftExportContext({ domain, pageId, rootIds, modalRootIds });
    }

    private setPrivateRouteLoading(phase: 'session' | 'content'): void {
        this.privateRouteLoadingState.set({ active: true, phase });
        this.loadingCurtain.setStatus?.({
            title: this.i18n.tOr('ui.authRouteLoading.title', 'Validando acceso'),
            subtitle: phase === 'content'
                ? this.i18n.tOr('ui.authRouteLoading.content', 'Cargando la información protegida.')
                : this.i18n.tOr('ui.authRouteLoading.session', 'Revisando tu sesión segura.'),
        });
    }

    private clearPrivateRouteLoading(): void {
        this.privateRouteLoadingState.set({ active: false, phase: null });
    }

    private startRuntimeDataSources(
        domain: string,
        pageId: string,
        dataSources: readonly TRuntimeDataSourceConfig[] = this.configStore.siteConfig()?.runtime?.dataSources ?? [],
        routeParams?: Readonly<Record<string, string>>,
    ): Promise<void> {
        if (!dataSources.length) {
            this.runtimeDataSources.stop();
            return Promise.resolve();
        }

        try {
            return this.runtimeDataSources.start({
                domain,
                pageId,
                ...(routeParams && Object.keys(routeParams).length > 0 ? { routeParams } : {}),
                dataSources,
                mode: this.isBrowser ? 'all' : 'ssr',
            }).catch((error) => {
                if (this.runtimeConfig.isDebugMode()) {
                    console.error('[Runtime] Runtime data source bootstrap failed.', error);
                }
            });
        } catch (error) {
            if (this.runtimeConfig.isDebugMode()) {
                console.error('[Runtime] Runtime data source bootstrap failed.', error);
            }
            return Promise.resolve();
        }
    }

    private scheduleRenderedComponentsCssUpdate(): void {
        if (!this.isBrowser || typeof window === 'undefined') {
            return;
        }

        if (this.renderedCssUpdateScheduled) {
            return;
        }

        this.renderedCssUpdateScheduled = true;
        const updateId = ++this.renderedCssUpdateId;
        window.setTimeout(() => {
            this.renderedCssUpdateScheduled = false;
            if (updateId !== this.renderedCssUpdateId) {
                return;
            }

            this.requestRenderedComponentsCssUpdate();
        }, 0);
    }

    private prewarmAuthoredComponentsCss(): void {
        if (!this.isBrowser) {
            return;
        }

        const authoredClasses = this.orchestrator.getAllTheClassesFromComponents();
        if (authoredClasses.length === 0) {
            return;
        }

        this.combosService.updateClasses(authoredClasses);
        this.theme.applyTheme();
    }

    private hideLoadingCurtainAfterCssReady(
        reason: string,
        startedAt: number,
        requiredCssClasses: readonly string[],
        readyId: number,
        signature: string,
        signal: AbortSignal,
    ): void {
        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
            return;
        }

        try {
            this.runLoadingCurtainCssReadinessProbe(
                reason,
                startedAt,
                requiredCssClasses,
                readyId,
                signature,
                signal,
            );
        } catch (error) {
            this.failCssReadinessCycle(readyId, signature, signal);
            throw error;
        }
    }

    private runLoadingCurtainCssReadinessProbe(
        reason: string,
        startedAt: number,
        requiredCssClasses: readonly string[],
        readyId: number,
        signature: string,
        signal: AbortSignal,
    ): void {
        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
            return;
        }

        const cssClassesToVerify = this.collectCssClassesToVerify(requiredCssClasses);
        const latestSignature = this.cssReadinessSignature(cssClassesToVerify);
        if (latestSignature !== signature) {
            this.beginCssReadinessCycle(reason, cssClassesToVerify, latestSignature);
            return;
        }

        const hasRenderedCombo = this.combosService.containsRegisteredComboClass(cssClassesToVerify);

        const elapsedBeforeComboMs = Date.now() - startedAt;

        if (!hasRenderedCombo && elapsedBeforeComboMs < this.cssReadySoftFallbackMs) {
            window.setTimeout(() => {
                if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                    return;
                }

                this.hideLoadingCurtainAfterCssReady(
                    reason,
                    startedAt,
                    cssClassesToVerify,
                    readyId,
                    signature,
                    signal,
                );
            }, this.cssRenderedComboRetryDelayMs);
            return;
        }

        if (!hasRenderedCombo) {
            this.completeCssReadinessCycle(reason, readyId, signature, signal);
            return;
        }

        const elapsedMs = Date.now() - startedAt;
        const attemptWaitMs = Math.max(0, Math.min(this.cssReadyAttemptWaitMs, this.cssReadyMaxWaitMs - elapsedMs));

        void this.combosService.waitForCssReady(attemptWaitMs, cssClassesToVerify, signal)
            .then((ready) => {
                if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                    return;
                }

                const elapsedAfterAttemptMs = Date.now() - startedAt;
                const latestClasses = this.collectCssClassesToVerify(cssClassesToVerify);
                const signatureAfterAttempt = this.cssReadinessSignature(latestClasses);
                if (signatureAfterAttempt !== signature) {
                    this.beginCssReadinessCycle(reason, latestClasses, signatureAfterAttempt);
                    return;
                }

                if (!ready && elapsedAfterAttemptMs < this.cssReadyMaxWaitMs) {
                    window.setTimeout(() => {
                        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                            return;
                        }

                        this.hideLoadingCurtainAfterCssReady(
                            reason,
                            startedAt,
                            latestClasses,
                            readyId,
                            signature,
                            signal,
                        );
                    }, this.cssReadyRetryDelayMs);
                    return;
                }

                if (ready && !this.renderedCriticalTextColorsReady() && elapsedAfterAttemptMs < this.cssReadyMaxWaitMs) {
                    this.waitForCriticalTextCss(reason, startedAt, latestClasses, readyId, signature, signal);
                    return;
                }

                if (!ready && this.runtimeConfig.isDebugMode()) {
                    console.warn('[Runtime] Hiding loading curtain after CSS readiness timeout.', { reason });
                }

                this.completeCssReadinessCycle(reason, readyId, signature, signal);
            })
            .catch((error) => {
                if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                    return;
                }

                if (Date.now() - startedAt < this.cssReadyMaxWaitMs) {
                    window.setTimeout(() => {
                        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                            return;
                        }

                        this.hideLoadingCurtainAfterCssReady(
                            reason,
                            startedAt,
                            cssClassesToVerify,
                            readyId,
                            signature,
                            signal,
                        );
                    }, this.cssReadyRetryDelayMs);
                    return;
                }

                if (this.runtimeConfig.isDebugMode()) {
                    console.warn('[Runtime] Hiding loading curtain after CSS readiness error.', { reason, error });
                }

                this.completeCssReadinessCycle(reason, readyId, signature, signal);
            });
    }

    private waitForCriticalTextCss(
        reason: string,
        startedAt: number,
        requiredCssClasses: readonly string[],
        readyId: number,
        signature: string,
        signal: AbortSignal,
    ): void {
        window.setTimeout(() => {
            if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
                return;
            }

            const latestClasses = this.collectCssClassesToVerify(requiredCssClasses);
            const latestSignature = this.cssReadinessSignature(latestClasses);
            if (latestSignature !== signature) {
                this.beginCssReadinessCycle(reason, latestClasses, latestSignature);
                return;
            }

            if (!this.renderedCriticalTextColorsReady() && Date.now() - startedAt < this.cssReadyMaxWaitMs) {
                this.waitForCriticalTextCss(reason, startedAt, latestClasses, readyId, signature, signal);
                return;
            }

            this.completeCssReadinessCycle(reason, readyId, signature, signal);
        }, this.cssRenderedComboRetryDelayMs);
    }

    private completeCssReadinessCycle(
        reason: string,
        readyId: number,
        signature: string,
        signal: AbortSignal,
    ): void {
        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
            return;
        }

        this.loadingCurtain.hideWhenReady(reason);
        this.activeCssReadinessSignature = null;
        this.cssReadinessAbortController = null;
        this.completedCssReadinessSignature = signature;
    }

    private failCssReadinessCycle(readyId: number, signature: string, signal: AbortSignal): void {
        if (!this.isCurrentCssReadinessCycle(readyId, signature, signal)) {
            return;
        }

        this.loadingCurtainReadyId++;
        this.cancelActiveCssReadinessCycle();
    }

    private cancelActiveCssReadinessCycle(): void {
        this.cssReadinessAbortController?.abort();
        this.cssReadinessAbortController = null;
        this.activeCssReadinessSignature = null;
    }

    private isCurrentCssReadinessCycle(
        readyId: number,
        signature: string,
        signal?: AbortSignal,
    ): boolean {
        return this.isBrowser
            && readyId === this.loadingCurtainReadyId
            && signature === this.activeCssReadinessSignature
            && !signal?.aborted
            && (!signal || signal === this.cssReadinessAbortController?.signal);
    }

    private cssReadinessSignature(classes: readonly string[]): string {
        return `${ this.combosService.cssReadinessSignature(classes) }::theme=${ this.theme.cssReadinessRevision() }`;
    }

    private collectCssClassesToVerify(requiredCssClasses: readonly string[]): string[] {
        const latestRenderedClasses = this.combosService.collectRenderedDomClasses(this.renderedClassesRoot ?? undefined);
        return Array.from(new Set([...requiredCssClasses, ...latestRenderedClasses]));
    }

    private renderedCriticalTextColorsReady(): boolean {
        if (!this.isBrowser || typeof document === 'undefined') {
            return true;
        }

        return this.criticalRenderedTextCombos.every(({ className, tokenName }) => (
            this.renderedComboColorReady(className, tokenName)
        ));
    }

    private renderedComboColorReady(className: string, tokenName: string): boolean {
        const elements = Array.from(document.querySelectorAll<HTMLElement>(`.${ className }`));
        if (elements.length === 0) {
            return true;
        }

        const expectedColor = this.resolveCssColorToken(tokenName);
        if (!expectedColor) {
            return true;
        }

        return elements.every((element) => getComputedStyle(element).color === expectedColor);
    }

    private resolveCssColorToken(tokenName: string): string | null {
        if (typeof document === 'undefined' || !document.body) {
            return null;
        }

        const probe = document.createElement('span');
        probe.style.color = `var(--ank-${ tokenName })`;
        probe.style.position = 'absolute';
        probe.style.pointerEvents = 'none';
        probe.style.visibility = 'hidden';
        document.body.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color || null;
    }

    private schedulePostBootstrapBrowserWork(task: () => void): void {
        if (!this.isBrowser) {
            return;
        }

        const workId = ++this.postBootstrapBrowserWorkId;
        window.setTimeout(() => {
            if (workId !== this.postBootstrapBrowserWorkId) {
                return;
            }

            task();
        }, 0);
    }

    private trackInitialPageView(label?: string): void {
        if (!this.isBrowser || this.initialPageViewTracked) {
            return;
        }

        const currentUrl = label ?? this.resolveCurrentBrowserUrlLabel();
        this.initialPageViewTracked = true;
        void this.analytics.track(this.analytics.pageViewEventName(), {
            category: AnalyticsCategories.Navigation,
            label: currentUrl || '/',
        });
        this.trackConfiguredContentHubView(currentUrl);
    }

    private trackConfiguredContentHubView(currentUrl: string): void {
        const event = this.resolveContentHubViewEvent(currentUrl);
        if (!event) {
            return;
        }

        void this.analytics.track(event.name, event.payload);
    }

    private resolveContentHubViewEvent(currentUrl: string): { readonly name: string; readonly payload: Omit<AnalyticsEventPayload, 'name'> } | null {
        const hubs = this.configStore.siteConfig()?.runtime?.contentHubs ?? [];
        if (!hubs.length) {
            return null;
        }

        const path = normalizeDraftRoutePath(currentUrl);
        for (const hub of hubs) {
            const match = matchContentHubArticleRoute([hub], path);
            if (!match) {
                continue;
            }

            const eventPrefix = String(hub.analyticsContext?.eventPrefix ?? '').trim();
            const contentGroup = String(hub.analyticsContext?.contentGroup ?? '').trim();
            const hubId = String(hub.hubId ?? '').trim();
            if (!eventPrefix || !contentGroup || !hubId) {
                continue;
            }
            const article = findPublishedContentHubArticleForPath([hub], path);
            if (!article) {
                continue;
            }

            const articleId = this.cleanAnalyticsString(article?.articleId);
            const category = this.cleanAnalyticsString(article?.categorySlug);
            const tags = this.cleanAnalyticsTags(article?.tags);

            return {
                name: `${ eventPrefix }_view`,
                payload: {
                    category: AnalyticsCategories.Engagement,
                    label: path,
                    meta: {
                        hubId,
                        contentGroup,
                        ...(articleId ? { articleId } : {}),
                        ...(category ? { category } : {}),
                        ...(tags.length ? { tags } : {}),
                        path,
                        params: match.params,
                    },
                },
            };
        }

        return null;
    }

    private cleanAnalyticsString(value: unknown): string {
        return typeof value === 'string' ? value.trim() : '';
    }

    private cleanAnalyticsTags(value: unknown): readonly string[] {
        if (!Array.isArray(value)) {
            return [];
        }

        return value
            .map((entry) => this.cleanAnalyticsString(entry))
            .filter(Boolean)
            .slice(0, 20);
    }

    private resolveCurrentBrowserUrlLabel(): string {
        if (!this.isBrowser || typeof window === 'undefined') {
            return '/';
        }

        return window.location.pathname || '/';
    }

    private isAutomatedBrowser(): boolean {
        if (!this.isBrowser || typeof navigator === 'undefined') {
            return false;
        }

        if (navigator.webdriver) {
            return true;
        }

        const userAgent = navigator.userAgent || '';
        return /Chrome-Lighthouse|Lighthouse|PageSpeed|GTmetrix|Pingdom|WebPageTest|SpeedCurve|HeadlessChrome/i.test(userAgent);
    }

    private isLocalBrowserHost(): boolean {
        if (!this.isBrowser || typeof window === 'undefined') {
            return false;
        }

        const hostname = String(window.location?.hostname ?? '').trim();
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    }

    private shouldSkipPostBootstrapBrowserWork(): boolean {
        return this.isAutomatedBrowser() || (environment.production && this.isLocalBrowserHost());
    }

    clearRenderedDraft(domain: string, pageId: string): void {
        this.disposeMeasurement();
        this.draftFonts.clear();
        this.rootComponentsIds.set([]);
        this.modalRootIds.set(this.resolveModalRootIds([]));
        this.orchestrator.setExternalComponentsFromPayload(null);
        this.orchestrator.setDraftExportContext({
            domain,
            pageId,
            rootIds: [],
            modalRootIds: this.resolveModalRootIds([]),
        });
    }

    private resolveModalRootIds(modalRootIds: readonly string[]): readonly string[] {
        if (!this.debugWorkspaceEnabled) {
            return [...modalRootIds];
        }

        return Array.from(new Set([...modalRootIds, ...this.debugWorkspaceModalRootIds()]));
    }

    private bindNavigationRefresh(): void {
        if (!this.isBrowser || this.navigationUnlisten) {
            return;
        }

        const handleNavigation = () => {
            const currentPath = currentBrowserPath();
            void this.analytics.track(this.analytics.pageViewEventName(), {
                category: AnalyticsCategories.Navigation,
                label: this.resolveCurrentBrowserUrlLabel(),
            });
            this.trackConfiguredContentHubView(currentPath);

            this.markRuntimeDataSourcesLoadingForNavigation();
            const lang = this.currentUrlLanguage();
            void this.initialize(lang)
                .then(() => this.applyConfiguredNavigationScroll())
                .catch((error) => {
                    console.error('[Runtime] Runtime refresh failed after navigation.', error);
                })
                .finally(() => dispatchClientNavigationEnd());
        };

        window.addEventListener('popstate', handleNavigation);
        this.navigationUnlisten = () => window.removeEventListener('popstate', handleNavigation);
    }

    private navigateWhenBrowserShellReady(href: string, replace = false): void {
        if (!this.navigationUnlisten) {
            this.pendingBrowserNavigationHref = href;
            this.pendingBrowserNavigationReplace = replace;
            return;
        }

        navigateInCurrentWindow(href, {
            replace,
            scrollRestoration: this.runtimeConfig.siteRuntime()?.navigation?.scrollRestoration,
        });
    }

    private flushPendingBrowserNavigation(): void {
        const href = this.pendingBrowserNavigationHref;
        if (!href) {
            return;
        }

        this.pendingBrowserNavigationHref = null;
        navigateInCurrentWindow(href, {
            replace: this.pendingBrowserNavigationReplace,
            scrollRestoration: this.runtimeConfig.siteRuntime()?.navigation?.scrollRestoration,
        });
    }

    private markRuntimeDataSourcesLoadingForNavigation(): void {
        const dataSources = this.configStore.siteConfig()?.runtime?.dataSources ?? [];
        if (!dataSources.length) {
            return;
        }

        this.runtimeDataSources.markInitialSourcesLoading?.({
            pageId: this.configStore.pageConfig()?.pageId,
            dataSources,
        });
    }

    private applyConfiguredNavigationScroll(): void {
        if (!this.isBrowser) {
            return;
        }

        applyNavigationScroll(this.configStore.siteConfig()?.runtime?.navigation?.scrollRestoration);
    }

    private prefetchSiblingRoutes(domain: string, pageId: string, lang: string | undefined, currentPath: string): void {
        const siteConfig = this.configStore.siteConfig();
        const routes = siteConfig?.routes ?? [];
        if (!domain || routes.length === 0) {
            return;
        }

        const seen = new Set<string>();
        let prefetchCount = 0;
        for (const route of routes) {
            if (prefetchCount >= this.prefetchSiblingCap) {
                break;
            }

            const routePageId = String(route?.pageId ?? '').trim();
            const routePath = String(route?.path ?? '').trim();
            if (!routePageId || !routePath) {
                continue;
            }

            const routeKey = `${ routePageId }::${ routePath }`;
            if (seen.has(routeKey)) {
                continue;
            }

            seen.add(routeKey);
            if (routePageId === pageId && routePath === currentPath) {
                continue;
            }

            void this.configSource.prefetchRoute(domain, {
                pageId: routePageId,
                lang: route.language ?? lang,
                path: routePath,
            });
            prefetchCount++;
        }
    }

    private currentUrlLanguage(): string {
        if (!this.isBrowser || typeof window === 'undefined') {
            return '';
        }

        try {
            return String(new URL(window.location.href).searchParams.get('lang') ?? '').trim();
        } catch {
            return '';
        }
    }

    private bindCssMutationRefresh(root: HTMLElement): void {
        if (!this.isBrowser || this.cssMutationObserver) {
            return;
        }

        const observer = new MutationObserver((mutations) => {
            if (!this.hasRelevantCssMutation(mutations)) {
                return;
            }

            this.scheduleRenderedComponentsCssUpdate();
        });

        try {
            observer.observe(root, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class'],
            });
            this.cssMutationObserver = observer;
        } catch {
            observer.disconnect();
        }
    }

    private hasRelevantCssMutation(mutations: readonly MutationRecord[]): boolean {
        return mutations.some((mutation) => {
            if (mutation.type === 'attributes') {
                return mutation.target instanceof HTMLElement;
            }

            return mutation.addedNodes.length > 0 || mutation.removedNodes.length > 0;
        });
    }
}
