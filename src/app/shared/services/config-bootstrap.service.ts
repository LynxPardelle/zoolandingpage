import { formatLocaleLabel, getLocaleCandidates, normalizeLocaleCode, resolveLocaleMapValue } from '@/app/shared/i18n/locale.utils';
import type {
    TContentHubRuntimeCollection,
    TContentHubRuntimeArticleLocalization,
    TContentHubRuntimeArticleSummary,
    TContentHubRuntimeTaxonomySummary,
} from '@/app/shared/types/content-hub.types';
import type {
    TAnalyticsConfigPayload,
    TAngoraCombosPayload,
    TComponentsPayload,
    TDraftAnalyticsRuntimeConfig,
    TDraftI18nVariableConfig,
    TDraftLanguageDefinition,
    TDraftSiteConfigPayload,
    TI18nPayload,
    TPageConfigPayload,
    TResolvedAnalyticsConfig,
    TSeoPayload,
    TStructuredDataPayload,
    TGoogleTagConfig,
    TVariablesPayload,
} from '@/app/shared/types/config-payloads.types';
import {
    isAngoraCombosPayload,
    isComponentsPayload,
    isI18nPayload,
    isPageConfigPayload,
    isContentHubRuntimeArticleContent,
    isVariablesPayload,
} from '@/app/shared/utility/config-validation/config-payload.validators';
import { normalizeDraftRoutePath } from '@/app/shared/utility/route-matching/draft-route-matching';
import { resolveStructuredDataEntries } from '@/app/shared/utility/structured-data.utility';
import { resolveMetadataTemplates } from '@/app/shared/utility/metadata-template.utility';
import { isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID, REQUEST, signal } from '@angular/core';
import { ConfigSourceService } from './config-source.service';
import { ConfigStoreService, TConfigBootstrapStage } from './config-store.service';
import { DomainResolverService } from './domain-resolver.service';
import { I18nService } from './i18n.service';
import { LanguageService } from './language.service';
import { RuntimeConfigService } from './runtime-config.service';
import { StructuredDataService } from './structured-data.service';
import { VariableStoreService } from './variable-store.service';
import {isFixedJournal,journalArticles,journalView,journalSeries} from '../utility/content-hub/fixed-journal-public';
import { resolveSharedContentHubArticleSeo, type TSharedContentHubArticleSeo } from '../utility/content-hub/shared-blog-canonical';

export type TBootstrapResult = {
    readonly domain: string;
    readonly pageId: string;
    readonly pageConfig?: TPageConfigPayload | null;
    readonly components?: TComponentsPayload | null;
    readonly variables?: TVariablesPayload | null;
    readonly combos?: TAngoraCombosPayload | null;
    readonly i18n?: TI18nPayload | null;
    readonly seo?: TSeoPayload | null;
    readonly structuredData?: TStructuredDataPayload | null;
    readonly analytics?: TResolvedAnalyticsConfig | null;
    readonly structuredDataApplied: boolean;
};

export type TConfigBootstrapLoadOptions = {
    readonly domain?: string;
    readonly pageId?: string;
    readonly lang?: string;
    readonly routeLanguage?: string;
    readonly routePath?: string;
    readonly routeParams?: Readonly<Record<string, string>>;
};

const EXPECTED_CONFIG_VERSION = 1;
const LOOP_INDEX_TOKEN = '{{index}}';

@Injectable({ providedIn: 'root' })
export class ConfigBootstrapService {
    private readonly platformId = inject(PLATFORM_ID);
    private readonly request = inject(REQUEST, { optional: true });
    private readonly store = inject(ConfigStoreService);
    private readonly source = inject(ConfigSourceService);
    private readonly resolver = inject(DomainResolverService);
    private readonly i18n = inject(I18nService);
    private readonly language = inject(LanguageService);
    private readonly runtimeConfig = inject(RuntimeConfigService);
    private readonly structured = inject(StructuredDataService);
    private readonly variablesStore = inject(VariableStoreService);
    private readonly isBrowser = isPlatformBrowser(this.platformId);

    readonly error = signal<string | null>(null);

    private isRecord(value: unknown): value is Record<string, unknown> {
        return !!value && typeof value === 'object' && !Array.isArray(value);
    }

    private isNonEmptyString(value: unknown): value is string {
        return typeof value === 'string' && value.trim().length > 0;
    }

    private hasLocalizedTextValue(value: unknown): boolean {
        if (this.isNonEmptyString(value)) {
            return true;
        }

        if (!this.isRecord(value)) {
            return false;
        }

        const entries = Object.values(value);
        return entries.length > 0 && entries.some((entry) => this.isNonEmptyString(entry));
    }

    private collectChildComponentIds(component: unknown): readonly string[] {
        if (!this.isRecord(component)) return [];
        const config = this.isRecord(component['config']) ? component['config'] : null;
        if (!config || !Array.isArray(config['components'])) return [];
        return config['components'].filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0);
    }

    private collectReferencedModalIds(components: readonly Record<string, unknown>[]): readonly string[] {
        const modalIds = new Set<string>();

        components.forEach((component) => {
            if (!this.isRecord(component)) return;

            const eventInstructions = component['eventInstructions'];
            if (typeof eventInstructions === 'string') {
                eventInstructions
                    .split(';')
                    .map((segment) => segment.trim())
                    .filter(Boolean)
                    .forEach((segment) => {
                        const [action, ...rawArgs] = segment.split(':');
                        if (action.trim() !== 'openModal') return;

                        const modalId = rawArgs.join(':').split(',')[0]?.trim();
                        if (modalId) {
                            modalIds.add(modalId);
                        }
                    });
            }

            const condition = component['condition'];
            if (typeof condition === 'string') {
                const matches = condition.matchAll(/(?:^|;)\s*(?:all|any|not):modalRefId,([^,;]+)/g);
                for (const match of matches) {
                    const modalId = match[1]?.trim();
                    if (modalId) {
                        modalIds.add(modalId);
                    }
                }
            }
        });

        return [...modalIds];
    }

    private resolveLoopTemplateId(component: unknown): string | null {
        if (!this.isRecord(component)) return null;
        const loopConfig = this.isRecord(component['loopConfig']) ? component['loopConfig'] : null;
        const templateId = loopConfig?.['templateId'];
        return typeof templateId === 'string' && templateId.trim().length > 0 ? templateId.trim() : null;
    }

    private resolveLoopIdPrefix(component: unknown): string | null {
        if (!this.isRecord(component)) return null;
        const loopConfig = this.isRecord(component['loopConfig']) ? component['loopConfig'] : null;
        const explicitIdPrefix = loopConfig?.['idPrefix'];
        if (typeof explicitIdPrefix === 'string' && explicitIdPrefix.trim().length > 0) {
            return explicitIdPrefix.trim();
        }

        return this.resolveLoopTemplateId(component);
    }

    private collectGeneratedLoopPrefixes(components: readonly Record<string, unknown>[]): ReadonlySet<string> {
        const prefixes = new Set<string>();

        components.forEach((component) => {
            const prefix = this.resolveLoopIdPrefix(component);
            if (prefix) prefixes.add(prefix);
        });

        return prefixes;
    }

    private isGeneratedLoopReference(childId: string, generatedPrefixes: ReadonlySet<string>): boolean {
        if (!childId.includes(LOOP_INDEX_TOKEN)) return false;

        for (const prefix of generatedPrefixes) {
            if (childId === `${ prefix }__${ LOOP_INDEX_TOKEN }`) {
                return true;
            }
        }

        return false;
    }

    private normalizeDraftLanguageDefinition(entry: string | TDraftLanguageDefinition): TDraftLanguageDefinition | null {
        if (typeof entry === 'string') {
            const code = normalizeLocaleCode(entry);
            return code ? { code, label: formatLocaleLabel(code) } : null;
        }

        const code = normalizeLocaleCode(entry.code);
        if (!code) return null;

        return {
            code,
            label: typeof entry.label === 'string' && entry.label.trim().length > 0 ? entry.label.trim() : formatLocaleLabel(code),
            dir: entry.dir,
            ogLocale: typeof entry.ogLocale === 'string' && entry.ogLocale.trim().length > 0 ? entry.ogLocale.trim() : undefined,
            aliases: Array.isArray(entry.aliases)
                ? entry.aliases.map((alias) => normalizeLocaleCode(alias)).filter(Boolean)
                : undefined,
        };
    }

    private buildEffectiveVariables(siteConfig: TDraftSiteConfigPayload | null, variables: TVariablesPayload | null): Record<string, unknown> {
        return this.variablesStore.buildEffectiveVariables(variables, siteConfig);
    }

    private extractDraftI18nConfig(siteConfig: TDraftSiteConfigPayload | null, variables: TVariablesPayload | null): TDraftI18nVariableConfig | null {
        const config = this.buildEffectiveVariables(siteConfig, variables)['i18n'];
        return this.isRecord(config) ? (config as TDraftI18nVariableConfig) : null;
    }

    private buildDraftLanguageDefinitions(siteConfig: TDraftSiteConfigPayload | null, variables: TVariablesPayload | null): readonly TDraftLanguageDefinition[] {
        const i18nConfig = this.extractDraftI18nConfig(siteConfig, variables);
        return Array.isArray(i18nConfig?.supportedLanguages)
            ? i18nConfig.supportedLanguages
                .map((entry) => this.normalizeDraftLanguageDefinition(entry))
                .filter((entry): entry is TDraftLanguageDefinition => !!entry)
            : [];
    }

    private defaultDraftLanguage(siteConfig: TDraftSiteConfigPayload | null, variables: TVariablesPayload | null, languages: readonly TDraftLanguageDefinition[]): string {
        const configured = normalizeLocaleCode(this.extractDraftI18nConfig(siteConfig, variables)?.defaultLanguage);
        if (configured && languages.some((entry) => entry.code === configured)) return configured;
        return languages[0]?.code ?? 'es';
    }

    private secondaryLanguage(primary: string, languages: readonly TDraftLanguageDefinition[]): string | null {
        const secondary = languages.find((entry) => entry.code !== primary);
        return secondary?.code ?? null;
    }

    private buildResolvedAnalyticsConfig(
        siteAnalytics: TDraftAnalyticsRuntimeConfig | null | undefined,
        pageAnalytics: TAnalyticsConfigPayload | null,
    ): TResolvedAnalyticsConfig | null {
        const hostGoogleTag = this.resolveHostGoogleTagConfig();
        if (!siteAnalytics && !pageAnalytics && !hostGoogleTag) {
            return null;
        }
        const siteGoogleTag = this.mergeGoogleTagConfig(siteAnalytics?.googleTag, hostGoogleTag);

        return {
            sectionIds: pageAnalytics?.sectionIds,
            scrollMilestones: pageAnalytics?.scrollMilestones,
            enabled: siteAnalytics?.enabled ?? false,
            consentUI: siteAnalytics?.consentUI ?? 'none',
            consentSnoozeSeconds: siteAnalytics?.consentSnoozeSeconds ?? 86400,
            googleTag: siteGoogleTag,
            track: pageAnalytics?.track ?? siteAnalytics?.track,
            events: {
                ...(siteAnalytics?.events ?? {}),
                ...(pageAnalytics?.events ?? {}),
            },
            categories: {
                ...(siteAnalytics?.categories ?? {}),
                ...(pageAnalytics?.categories ?? {}),
            },
            quickStats: {
                ...(siteAnalytics?.quickStats ?? {}),
                ...(pageAnalytics?.quickStats ?? {}),
                events: pageAnalytics?.quickStats?.events ?? siteAnalytics?.quickStats?.events,
            },
        };
    }

    private resolveHostGoogleTagConfig(): TGoogleTagConfig | null {
        const host = this.normalizeHost(this.resolver.resolveDomain().domain);
        const overrides = this.store.siteConfig()?.site?.hostOverrides;
        if (!host || !overrides) {
            return null;
        }

        return Object.entries(overrides).find(([entryHost]) => this.normalizeHost(entryHost) === host)?.[1].googleTag ?? null;
    }

    private mergeGoogleTagConfig(
        base: TGoogleTagConfig | null | undefined,
        override: TGoogleTagConfig | null | undefined,
    ): TGoogleTagConfig | undefined {
        if (!base && !override) {
            return undefined;
        }

        return {
            ...(base ?? {}),
            ...(override ?? {}),
            environments: {
                ...(base?.environments ?? {}),
                ...(override?.environments ?? {}),
            },
            attribution: {
                ...(base?.attribution ?? {}),
                ...(override?.attribution ?? {}),
            },
            events: {
                ...(base?.events ?? {}),
                ...(override?.events ?? {}),
            },
            conversions: {
                ...(base?.conversions ?? {}),
                ...(override?.conversions ?? {}),
            },
        };
    }

    private normalizeHost(value: unknown): string {
        return String(value ?? '').trim().toLowerCase().replace(/:\d+$/, '');
    }

    async load(opts?: TConfigBootstrapLoadOptions): Promise<TBootstrapResult> {
        const resolved = this.resolver.resolveDomain();
        const siteConfig = this.store.siteConfig();
        const domain = String(opts?.domain ?? resolved.domain ?? '').trim();
        const pageId = String(opts?.pageId ?? '').trim();
        const requestedLang = String(
            opts?.lang
            ?? (this.isBrowser ? this.language.currentLanguage() : '')
            ?? 'es'
        );

        if (!domain || !pageId) {
            throw new Error(`[ConfigBootstrap] Missing active config identity. domain="${ domain }" pageId="${ pageId }".`);
        }

        this.i18n.disableAutoLoad();
        this.configureI18nLoader(domain, pageId);

        this.store.resetPagePayloads();
        this.store.setStage('page-config');
        this.error.set(null);
        const sourceOptions = opts?.routePath ? { path: opts.routePath } : undefined;

        const pageConfig = await this.loadPageConfig(domain, pageId, sourceOptions);
        this.store.setPageConfig(pageConfig);

        this.store.setStage('components');
        const components = await this.loadComponents(domain, pageId, sourceOptions);
        this.store.setComponents(components);

        this.store.setStage('variables');
        const loadedVariables = await this.loadVariables(domain, pageId, sourceOptions);
        const draftLanguages = this.buildDraftLanguageDefinitions(siteConfig, loadedVariables);
        const defaultLanguage = this.defaultDraftLanguage(siteConfig, loadedVariables, draftLanguages);
        this.language.configureLanguages(
            draftLanguages.map((entry) => entry.code),
            { defaultLanguage, requestedLanguage: requestedLang, routeLanguage: opts?.routeLanguage,
                ...(loadedVariables?.variables?.['urlLanguageOnly'] === true ? { urlLanguageOnly: true } : {}),
                ...(siteConfig?.runtime?.contentHubs ? {contentHubs: siteConfig.runtime.contentHubs} : {}) }
        );
        const lang = this.language.currentLanguage();
        const fallbackLang = this.secondaryLanguage(lang, draftLanguages);

        const variables = loadedVariables;
        this.store.setStage('angora-combos');
        const combos = await this.loadCombos(domain, pageId, sourceOptions);
        this.store.setVariables(variables);
        this.store.setCombos(combos);
        this.variablesStore.setPayload(variables, siteConfig);
        const contentHubRuntime = this.buildContentHubRuntimeProjection(siteConfig, {
            routePath: opts?.routePath,
            routeParams: opts?.routeParams,
            lang,
        }, variables);
        this.variablesStore.patchRuntimeValues(contentHubRuntime.values);

        this.store.setStage('i18n');
        const i18nPayload = await this.loadI18n(domain, pageId, lang, sourceOptions);
        this.store.setI18n(i18nPayload);

        const sharedSeo = resolveSharedContentHubArticleSeo(siteConfig, opts?.routePath ?? '', lang, contentHubRuntime.currentArticle?.articleId);
        const seo = this.buildContentHubSeo(pageConfig?.seo ?? null, contentHubRuntime.currentArticle, siteConfig, opts?.routePath, lang, sharedSeo);
        const structuredData = this.buildContentHubStructuredData(pageConfig?.structuredData ?? null, contentHubRuntime.currentArticle, siteConfig, lang, sharedSeo?.canonical, pageConfig?.seo);
        const loadedAnalytics = pageConfig?.analytics ?? null;
        const analytics = this.buildResolvedAnalyticsConfig(
            this.store.siteConfig()?.runtime?.analytics,
            loadedAnalytics,
        );
        this.store.setSeo(seo);
        this.store.setStructuredData(structuredData);
        this.store.setAnalytics(analytics);

        const structuredDataApplied = this.structured.applyEntries(resolveStructuredDataEntries(structuredData, lang), 'sd:bootstrap');

        this.i18n.setTranslations(
            i18nPayload?.lang ?? lang,
            i18nPayload?.dictionary ?? {},
            { cache: true, applyIfCurrent: true }
        );

        this.scheduleFallbackLanguagePrefetch(domain, pageId, fallbackLang);

        this.i18n.enableAutoLoad();

        this.store.setStage('done');
        this.store.setValidationIssues(this.buildValidationIssues({
            siteConfig,
            pageConfig,
            components,
            variables,
            combos,
            i18n: i18nPayload,
            seo,
            structuredData,
            analytics,
        }));

        return {
            domain,
            pageId,
            pageConfig,
            components,
            variables,
            combos,
            i18n: i18nPayload,
            seo,
            structuredData,
            analytics,
            structuredDataApplied,
        };
    }

    private buildContentHubRuntimeProjection(
        siteConfig: TDraftSiteConfigPayload | null,
        context: Pick<TConfigBootstrapLoadOptions, 'routePath' | 'routeParams'> & { readonly lang?: string | null },
        loadedVariables: TVariablesPayload | null,
    ): { readonly values: Record<string, unknown>; readonly currentArticle: TContentHubRuntimeArticleSummary | null } {
        const hubs = siteConfig?.runtime?.contentHubs;
        if (!Array.isArray(hubs) || hubs.length === 0) {
            return { values: {}, currentArticle: null };
        }

        const lang = this.normalizeContentHubLanguage(context.lang);
        const journalHub=hubs.find(isFixedJournal);
        const articles = hubs
            .flatMap((hub) => isFixedJournal(hub)?journalArticles(hub,lang):this.readContentHubRuntimeCollection<TContentHubRuntimeArticleSummary>(hub.publicArticles))
            .filter((article): article is TContentHubRuntimeArticleSummary => article.status === 'published'
                && ((article as { readonly visibility?: unknown }).visibility === undefined
                    || (article as { readonly visibility?: unknown }).visibility === 'public'))
            .map((article) => this.localizeContentHubArticle(article, lang))
            .filter((article): article is TContentHubRuntimeArticleSummary => article !== null);
        const taxonomy = hubs
            .flatMap((hub) => this.readContentHubRuntimeCollection<TContentHubRuntimeTaxonomySummary>(hub.publicTaxonomy))
            .filter((entry): entry is TContentHubRuntimeTaxonomySummary => entry.visible !== false)
            .filter((entry) => !lang || this.normalizeContentHubLanguage(entry.locale) === lang);

        const matchedHub=hubs.find(hub=>normalizeDraftRoutePath(context.routePath).startsWith(hub.routeBasePath+'/'));
        const taxonomyParam=matchedHub?.articlePathPattern.split('/').at(-2)?.replace(/^:/,'');
        const routeContext=taxonomyParam?{...context,routeParams:{...context.routeParams,categorySlug:context.routeParams?.[taxonomyParam]??''}}:context;
        const journal=journalHub?journalView(journalHub,normalizeDraftRoutePath(context.routePath),lang):null;
        const currentArticle = this.preserveRuntimeReadArticleContent(
            journalHub && normalizeDraftRoutePath(context.routePath).startsWith('/the-journal/')
                ? journal?.current ?? null : this.findContentHubCurrentArticle(articles, routeContext),
            loadedVariables,
            !!journalHub,
        );
        const filteredArticles = this.filterContentHubArticlesForRoute(articles, routeContext);
        const body=this.isRecord(currentArticle?.articleContent)?currentArticle.articleContent:null;
        const display=this.isRecord(loadedVariables?.variables?.['journalArticle'])?loadedVariables.variables['journalArticle']:{};
        const focal=(key:string)=>typeof display[key]==='number'&&display[key]>=0&&display[key]<=100?display[key]:50;

        return {
            currentArticle,
            values: {
                ...(journal?{'journalDelivery':{...journal,current:currentArticle,bodyHtml:typeof body?.['html']==='string'?body['html']:'',
                    coverStyle:{width:'100%','aspect-ratio':'4 / 3','object-fit':'cover','object-position':`${focal('coverFocalX')}% ${focal('coverFocalY')}%`}}}:{}),
                'contentHub.publicArticles': {
                    items: filteredArticles,
                },
                'contentHub.categories': {
                    items: taxonomy.filter((entry) => entry.kind === 'category'),
                },
                'contentHub.tags': {
                    items: taxonomy.filter((entry) => entry.kind === 'tag'),
                },
                'contentHub.currentArticle': currentArticle,
                'articleContent': currentArticle?.articleContent ?? null,
            },
        };
    }

    private preserveRuntimeReadArticleContent(
        currentArticle: TContentHubRuntimeArticleSummary | null,
        loadedVariables: TVariablesPayload | null,
        strict=false,
    ): TContentHubRuntimeArticleSummary | null {
        if (!currentArticle) return null;

        const contentHub = this.isRecord(loadedVariables?.variables?.['contentHub'])
            ? loadedVariables.variables['contentHub']
            : null;
        const loadedArticle = contentHub && this.isRecord(contentHub['currentArticle'])
            ? contentHub['currentArticle']
            : null;
        if (!loadedArticle || this.cleanString(loadedArticle['articleId']) !== currentArticle.articleId) {
            return currentArticle;
        }
        const matchesArticleRoute = loadedArticle['locale'] === currentArticle.locale
            && loadedArticle['path'] === currentArticle.path;
        if (strict && !matchesArticleRoute) return currentArticle;

        const display = loadedVariables?.variables?.['journalArticle'];
        const bundledBody = loadedVariables?.variables?.['articleContent'];
        const indexedBody = loadedArticle['articleContent'];
        const canUseBundledBody = matchesArticleRoute
            && (strict
                ? this.isRecord(display) && display['path'] === currentArticle.path
                : !isContentHubRuntimeArticleContent(indexedBody));
        // Runtime Read can merge the draft's fallback HTML with an editorial Delta.
        const publishedBody = !strict && this.isRecord(bundledBody) && Array.isArray(bundledBody['ops'])
            ? { ops: bundledBody['ops'] }
            : bundledBody;
        const articleContent = canUseBundledBody && isContentHubRuntimeArticleContent(publishedBody)
            ? publishedBody
            : indexedBody;
        if (!isContentHubRuntimeArticleContent(articleContent)) {
            return currentArticle;
        }

        return {
            ...currentArticle,
            articleContent,
        };
    }

    private localizeContentHubArticle(
        article: TContentHubRuntimeArticleSummary,
        lang: string,
    ): TContentHubRuntimeArticleSummary | null {
        if (!lang) {
            return article;
        }

        const articleLocale = this.normalizeContentHubLanguage(article.locale);
        const localization = this.findContentHubArticleLocalization(article.localizations, lang);
        if (articleLocale !== lang && !localization) {
            return null;
        }

        if (!localization) {
            return this.normalizeContentHubArticleText(article);
        }

        return this.normalizeContentHubArticleText({
            ...article,
            ...localization,
            locale: lang,
        });
    }

    private findContentHubArticleLocalization(
        localizations: TContentHubRuntimeArticleSummary['localizations'] | undefined,
        lang: string,
    ): TContentHubRuntimeArticleLocalization | null {
        if (!localizations) {
            return null;
        }

        for (const [locale, localization] of Object.entries(localizations)) {
            if (this.normalizeContentHubLanguage(locale) === lang) {
                return localization;
            }
        }

        return null;
    }

    private normalizeContentHubArticleText(article: TContentHubRuntimeArticleSummary): TContentHubRuntimeArticleSummary {
        return {
            ...article,
            title: this.repairMojibakeText(article.title),
            summary: article.summary ? this.repairMojibakeText(article.summary) : article.summary,
            authorLabel: article.authorLabel ? this.repairMojibakeText(article.authorLabel) : article.authorLabel,
            localizations: article.localizations ? Object.fromEntries(Object.entries(article.localizations).map(([locale, localization]) => [
                locale,
                {
                    ...localization,
                    title: localization.title ? this.repairMojibakeText(localization.title) : localization.title,
                    summary: localization.summary ? this.repairMojibakeText(localization.summary) : localization.summary,
                    authorLabel: localization.authorLabel ? this.repairMojibakeText(localization.authorLabel) : localization.authorLabel,
                },
            ])) : article.localizations,
        };
    }

    private repairMojibakeText(text: string): string {
        if (!/[ÃÂâ]/u.test(text)) {
            return text;
        }
        try {
            const bytes = new Uint8Array(Array.from(text, (character) => character.charCodeAt(0) & 0xff));
            const repaired = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            return this.mojibakeScore(repaired) < this.mojibakeScore(text) ? repaired : text;
        } catch {
            return text;
        }
    }

    private mojibakeScore(text: string): number {
        return (text.match(/[ÃÂâ]/gu) ?? []).length;
    }

    private buildContentHubSeo(
        pageSeo: TSeoPayload | null,
        article: TContentHubRuntimeArticleSummary | null,
        siteConfig: TDraftSiteConfigPayload | null,
        routePath?: string,
        language?: string,
        sharedSeo?: TSharedContentHubArticleSeo | null,
    ): TSeoPayload | null {
        const parts=normalizeDraftRoutePath(routePath).split('/').filter(Boolean);
        const series=!article && siteConfig?.runtime?.contentHubs?.some(isFixedJournal) && parts.length===2 && parts[0]==='the-journal'
            ?journalSeries(parts[1],language??'en'):null;
        if(series) {
            const canonical=new URL('/the-journal/'+series.slug,siteConfig?.site?.seo?.canonicalOrigin||'https://thehairnarrative.com');
            canonical.searchParams.set('lang',language??'en');
            return {...pageSeo,title:series.title+' | The Journal',canonical:canonical.href};
        }
        if (!article) return sharedSeo ? { ...pageSeo, ...sharedSeo } : pageSeo;
        const articleCanonical = this.resolveContentHubCanonicalUrl(article, siteConfig);
        const canonical = sharedSeo?.canonical || articleCanonical || pageSeo?.canonical;
        const activeLanguage = language || article.locale;
        const articlePageSeo = this.isContentHubArticlePageSeo(pageSeo, [this.cleanString(canonical), articleCanonical, article.path], siteConfig, activeLanguage);
        const title = (articlePageSeo ? this.resolveContentHubSeoText(pageSeo?.title, activeLanguage) : '')
            || this.cleanString(article.title) || this.resolveContentHubSeoText(siteConfig?.site?.seo?.title, activeLanguage)
            || this.resolveContentHubSeoText(pageSeo?.title, activeLanguage);
        const description = (articlePageSeo ? this.resolveContentHubSeoText(pageSeo?.description, activeLanguage) : '')
            || this.cleanString(article.summary) || this.resolveContentHubSeoText(siteConfig?.site?.seo?.description, activeLanguage)
            || this.resolveContentHubSeoText(pageSeo?.description, activeLanguage);
        const coverImage = this.resolveContentHubImageUrl(article.imageSrc, siteConfig, activeLanguage);
        const image = this.resolveContentHubSocialImage(siteConfig, pageSeo, article);
        const pageOpenGraph = { ...this.resolveContentHubSocialRecord(pageSeo?.openGraph, activeLanguage) };
        const pageTwitter = this.resolveContentHubSocialRecord(pageSeo?.twitter, activeLanguage);
        const siteOpenGraph = this.resolveContentHubSocialRecord(siteConfig?.site?.seo?.openGraph, activeLanguage);
        const imageAlt = coverImage
            ? this.cleanString(article.imageAlt) || this.cleanString(article.title)
            : this.resolveContentHubSeoText(pageOpenGraph['image:alt'] || pageOpenGraph['imageAlt'], activeLanguage)
                || this.resolveContentHubSeoText(siteOpenGraph['image:alt'] || siteOpenGraph['imageAlt'], activeLanguage) || title;
        if (coverImage) {
            for (const key of ['image:secure_url', 'imageSecureUrl', 'image:type', 'imageType', 'image:width', 'imageWidth', 'image:height', 'imageHeight']) {
                pageOpenGraph[key] = '';
            }
        }

        return {
            ...(pageSeo ?? {}),
            title,
            description,
            canonical,
            keywords: Array.isArray(article.tags) && article.tags.length > 0 ? article.tags : pageSeo?.keywords,
            robots: sharedSeo?.robots || this.cleanString(article.robots) || pageSeo?.robots,
            twitter: {
                ...pageTwitter,
                card: 'summary_large_image', title, description,
                image, 'image:alt': image ? imageAlt : '',
            },
            openGraph: {
                ...pageOpenGraph,
                ...(title ? { title } : {}),
                ...(description ? { description } : {}),
                ...(canonical ? { url: canonical } : {}),
                image, 'image:alt': image ? imageAlt : '',
                type: 'article',
            },
        };
    }

    private buildContentHubStructuredData(
        pageStructuredData: TStructuredDataPayload | null,
        article: TContentHubRuntimeArticleSummary | null,
        siteConfig: TDraftSiteConfigPayload | null,
        lang: string,
        sharedCanonical?: string,
        pageSeo?: TSeoPayload | null,
    ): TStructuredDataPayload | null {
        if (!article) return pageStructuredData;
        const canonical = sharedCanonical || this.resolveContentHubCanonicalUrl(article, siteConfig);
        const image = this.resolveContentHubSocialImage(siteConfig, pageSeo, article);
        const publisherName = this.cleanString(siteConfig?.site?.seo?.siteName) || this.cleanString(siteConfig?.domain);
        const title = this.cleanString(article.title);
        const description = this.cleanString(article.summary);
        const authorName = this.cleanString(article.authorLabel);
        const categorySlug = this.cleanString(article.categorySlug);
        const keywords = Array.isArray(article.tags) ? article.tags.map((tag) => this.cleanString(tag)).filter(Boolean).join(', ') : '';

        return {
            entries: [
                ...(resolveStructuredDataEntries(pageStructuredData, lang) ?? []).filter(entry => entry['@type'] !== 'BlogPosting'),
                {
                    '@context': 'https://schema.org',
                    '@type': 'BlogPosting',
                    headline: title,
                    description,
                    url: canonical,
                    mainEntityOfPage: canonical,
                    datePublished: this.cleanString(article.publishedAt),
                    dateModified: this.cleanString(article.updatedAt) || this.cleanString(article.publishedAt),
                    ...(authorName ? { author: { '@type': 'Organization', name: authorName } } : {}),
                    ...(publisherName ? { publisher: { '@type': 'Organization', name: publisherName } } : {}),
                    ...(image ? { image } : {}),
                    ...(categorySlug ? { articleSection: categorySlug } : {}),
                    ...(keywords ? { keywords } : {}),
                },
            ],
        };
    }

    private resolveContentHubCanonicalUrl(
        article: TContentHubRuntimeArticleSummary,
        siteConfig: TDraftSiteConfigPayload | null,
    ): string {
        const path = this.cleanString(article.canonicalPath) || this.cleanString(article.path);
        if (!path) return '';
        const origin = this.cleanString(siteConfig?.site?.seo?.canonicalOrigin).replace(/\/+$/, '');
        if (!origin) return path;

        try {
            const url=new URL(path, `${ origin }/`);
            if(siteConfig?.runtime?.contentHubs?.some(isFixedJournal)&&path.startsWith('/the-journal/')) url.searchParams.set('lang',article.locale);
            return url.toString();
        } catch {
            return path;
        }
    }

    private resolveContentHubSocialImage(
        siteConfig: TDraftSiteConfigPayload | null,
        pageSeo: TSeoPayload | null = null,
        article: TContentHubRuntimeArticleSummary | null = null,
    ): string {
        const language = article?.locale || this.language.currentLanguage();
        const pageOpenGraph = this.resolveContentHubSocialRecord(pageSeo?.openGraph, language);
        const siteOpenGraph = this.resolveContentHubSocialRecord(siteConfig?.site?.seo?.openGraph, language);
        for (const image of [article?.imageSrc, pageOpenGraph['image'], siteOpenGraph['image'], siteConfig?.site?.seo?.defaultImage]) {
            const resolved = this.resolveContentHubImageUrl(image, siteConfig, article?.locale);
            if (resolved) return resolved;
        }
        return '';
    }

    private resolveContentHubImageUrl(value: unknown, siteConfig: TDraftSiteConfigPayload | null, language = this.language.currentLanguage()): string {
        const image = this.resolveContentHubSeoText(value, language);
        if (!image) return '';
        const origin = this.cleanString(siteConfig?.site?.seo?.canonicalOrigin)
            || (siteConfig?.domain ? `https://${ siteConfig.domain }` : undefined);
        try {
            const url = new URL(image, origin);
            return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
        } catch {
            return '';
        }
    }

    private isContentHubArticlePageSeo(pageSeo: TSeoPayload | null, canonicals: readonly string[], siteConfig: TDraftSiteConfigPayload | null, language: string): boolean {
        const pageCanonical = this.resolveContentHubSeoText(pageSeo?.canonical, language);
        if (!pageCanonical) return false;
        const origin = this.cleanString(siteConfig?.site?.seo?.canonicalOrigin)
            || (siteConfig?.domain ? `https://${ siteConfig.domain }` : undefined);
        try {
            const pageUrl = new URL(pageCanonical, origin);
            return canonicals.filter(Boolean).some(canonical => {
                const articleUrl = new URL(canonical, origin);
                return pageUrl.origin === articleUrl.origin
                    && normalizeDraftRoutePath(pageUrl.pathname) === normalizeDraftRoutePath(articleUrl.pathname);
            });
        } catch {
            return false;
        }
    }

    private resolveContentHubSeoText(value: unknown, language: string): string {
        return this.cleanString(this.resolveContentHubMetadata(typeof value === 'string' ? value : resolveLocaleMapValue(value, language)));
    }

    private resolveContentHubSocialRecord(value: unknown, language: string): Record<string, unknown> {
        if (!this.isRecord(value)) return {};
        for (const candidate of [...getLocaleCandidates(language), 'default', 'es', 'en']) {
            if (this.isRecord(value[candidate])) return value[candidate];
        }
        return value;
    }

    private resolveContentHubMetadata(value: unknown): unknown {
        return resolveMetadataTemplates(value, {
            getVariable: path => this.variablesStore.get(path),
            getQueryParam: key => {
                const url = this.request?.url || (typeof window !== 'undefined' ? window.location.href : '');
                try { return new URL(url, 'https://localhost').searchParams.get(key); } catch { return undefined; }
            },
        });
    }

    private cleanString(value: unknown): string {
        return typeof value === 'string' ? value.trim() : '';
    }

    private readContentHubRuntimeCollection<T>(collection: TContentHubRuntimeCollection<T> | null | undefined): readonly T[] {
        if (Array.isArray(collection)) {
            return collection;
        }

        const indexedCollection = collection as { readonly items?: unknown };
        return !!collection && typeof collection === 'object' && Array.isArray(indexedCollection.items)
            ? indexedCollection.items as readonly T[]
            : [];
    }

    private findContentHubCurrentArticle(
        articles: readonly TContentHubRuntimeArticleSummary[],
        context: Pick<TConfigBootstrapLoadOptions, 'routePath' | 'routeParams'>,
    ): TContentHubRuntimeArticleSummary | null {
        const normalizedRoutePath = normalizeDraftRoutePath(context.routePath);
        const exactMatch = articles.find((article) => normalizeDraftRoutePath(article.path) === normalizedRoutePath);
        if (exactMatch) {
            return exactMatch;
        }

        const articleSlug = this.normalizeContentHubSlug(context.routeParams?.['articleSlug']);
        if (!articleSlug) {
            return null;
        }

        const categorySlug = this.normalizeContentHubSlug(context.routeParams?.['categorySlug']);
        return articles.find((article) => {
            const articlePathSlug = this.normalizeContentHubSlug(this.lastContentHubPathSegment(article.path));
            if (articlePathSlug !== articleSlug) {
                return false;
            }

            return !categorySlug || this.normalizeContentHubSlug(article.categorySlug) === categorySlug;
        }) ?? null;
    }

    private filterContentHubArticlesForRoute(
        articles: readonly TContentHubRuntimeArticleSummary[],
        context: Pick<TConfigBootstrapLoadOptions, 'routePath' | 'routeParams'>,
    ): readonly TContentHubRuntimeArticleSummary[] {
        const tagSlug = this.normalizeContentHubSlug(context.routeParams?.['tagSlug']);
        if (tagSlug) {
            return articles.filter((article) => (article.tags ?? []).some((tag) => this.normalizeContentHubSlug(tag) === tagSlug));
        }

        if (this.isContentHubArticleRoute(context)) {
            return articles;
        }

        const categorySlug = this.normalizeContentHubSlug(context.routeParams?.['categorySlug']);
        if (categorySlug) {
            return articles.filter((article) => this.normalizeContentHubSlug(article.categorySlug) === categorySlug);
        }

        return articles;
    }

    private isContentHubArticleRoute(context: Pick<TConfigBootstrapLoadOptions, 'routePath' | 'routeParams'>): boolean {
        if (this.isNonEmptyString(context.routeParams?.['articleSlug'])) {
            return true;
        }

        const normalizedPath = normalizeDraftRoutePath(context.routePath);
        return normalizedPath.split('/').filter(Boolean).length >= 3;
    }

    private normalizeContentHubSlug(value: unknown): string {
        return typeof value === 'string' ? value.trim().toLocaleLowerCase() : '';
    }

    private normalizeContentHubLanguage(value: unknown): string {
        const raw = this.cleanString(value).replace(/_/g, '-');
        if (!raw) return '';
        const [base, ...rest] = raw.split('-').filter(Boolean);
        if (!base) return '';
        return [base.toLowerCase(), ...rest.map((part) => part.length === 2 ? part.toUpperCase() : part)].join('-');
    }

    private lastContentHubPathSegment(path: unknown): string {
        const segments = normalizeDraftRoutePath(path).split('/').filter(Boolean);
        return segments.at(-1) ?? '';
    }

    private async loadPageConfig(domain: string, pageId: string, opts?: { readonly path?: string }): Promise<TPageConfigPayload | null> {
        try {
            const payload = await this.source.loadPageConfig(domain, pageId, opts);
            return payload && isPageConfigPayload(payload) ? payload : null;
        } catch (error) {
            this.captureError('page-config', error);
            return null;
        }
    }

    private async loadComponents(domain: string, pageId: string, opts?: { readonly path?: string }): Promise<TComponentsPayload | null> {
        try {
            const payload = await this.source.loadComponents(domain, pageId, opts);
            return payload && isComponentsPayload(payload) ? payload : null;
        } catch (error) {
            this.captureError('components', error);
            return null;
        }
    }

    private async loadVariables(domain: string, pageId: string, opts?: { readonly path?: string }): Promise<TVariablesPayload | null> {
        try {
            const payload = await this.source.loadVariables(domain, pageId, opts);
            return payload && isVariablesPayload(payload) ? payload : null;
        } catch (error) {
            this.captureError('variables', error);
            return null;
        }
    }

    private async loadCombos(domain: string, pageId: string, opts?: { readonly path?: string }): Promise<TAngoraCombosPayload | null> {
        try {
            const payload = await this.source.loadCombos(domain, pageId, opts);
            return payload && isAngoraCombosPayload(payload) ? payload : null;
        } catch (error) {
            this.captureError('angora-combos', error);
            return null;
        }
    }

    private async loadI18n(domain: string, pageId: string, lang: string, opts?: { readonly path?: string }): Promise<TI18nPayload | null> {
        try {
            const payload = await this.source.loadI18n(domain, pageId, lang, opts);
            return payload && isI18nPayload(payload) ? payload : null;
        } catch (error) {
            this.captureError('i18n', error);
            return null;
        }
    }

    private captureError(stage: TConfigBootstrapStage, error: unknown): void {
        this.store.setStage('error');
        this.error.set(`Failed to load ${ stage }`);
        if (this.runtimeConfig.isDebugMode()) {
            console.error('[ConfigBootstrap]', stage, error);
        }
    }

    private buildValidationIssues(payloads: {
        siteConfig: TDraftSiteConfigPayload | null;
        pageConfig: TPageConfigPayload | null;
        components: TComponentsPayload | null;
        variables: TVariablesPayload | null;
        combos: TAngoraCombosPayload | null;
        i18n: TI18nPayload | null;
        seo: TSeoPayload | null;
        structuredData: TStructuredDataPayload | null;
        analytics: TAnalyticsConfigPayload | null;
    }): readonly string[] {
        const issues: string[] = [];
        const addMissing = (label: string, value: unknown) => {
            if (!value) issues.push(`Missing or invalid ${ label } payload.`);
        };
        const addIssue = (condition: boolean, message: string) => {
            if (condition) issues.push(message);
        };
        const addVersionMismatch = (label: string, value: { version?: number } | null) => {
            if (!value || typeof value.version !== 'number') return;
            if (value.version !== EXPECTED_CONFIG_VERSION) {
                issues.push(`Version mismatch for ${ label }: expected ${ EXPECTED_CONFIG_VERSION }, got ${ value.version }.`);
            }
        };

        addMissing('site-config', payloads.siteConfig);
        addMissing('page-config', payloads.pageConfig);
        addMissing('components', payloads.components);
        addMissing('i18n', payloads.i18n);

        addVersionMismatch('site-config', payloads.siteConfig);
        addVersionMismatch('page-config', payloads.pageConfig);
        addVersionMismatch('components', payloads.components as any);
        addVersionMismatch('variables', payloads.variables as any);
        addVersionMismatch('i18n', payloads.i18n as any);

        const pageConfig = payloads.pageConfig;
        addIssue(!pageConfig || pageConfig.rootIds.length === 0, 'page-config.rootIds must include at least one render root.');

        const components = payloads.components?.components ?? [];
        addIssue(components.length === 0, 'components.json must include at least one component entry.');

        const componentEntries: readonly Record<string, unknown>[] = components;
        const componentIds = new Set(
            componentEntries
                .map((component) => component['id'])
                .filter((id): id is string => this.isNonEmptyString(id))
                .map((id) => id.trim())
        );
        const generatedLoopPrefixes = this.collectGeneratedLoopPrefixes(components);
        const addMissingReferenceIssue = (message: string) => {
            if (!issues.includes(message)) {
                issues.push(message);
            }
        };

        for (const rootId of pageConfig?.rootIds ?? []) {
            addIssue(!componentIds.has(rootId), `page-config.rootIds references missing component "${ rootId }".`);
        }

        for (const modalRootId of pageConfig?.modalRootIds ?? []) {
            addIssue(!componentIds.has(modalRootId), `page-config.modalRootIds references missing component "${ modalRootId }".`);
        }

        for (const component of componentEntries) {
            const componentId = String(component['id']).trim();
            for (const childId of this.collectChildComponentIds(component)) {
                if (this.isGeneratedLoopReference(childId, generatedLoopPrefixes)) {
                    continue;
                }

                if (!componentIds.has(childId)) {
                    addMissingReferenceIssue(`Component "${ componentId }" references missing child component "${ childId }".`);
                }
            }

            const templateId = this.resolveLoopTemplateId(component);
            if (templateId && !componentIds.has(templateId)) {
                addMissingReferenceIssue(`Component "${ componentId }" references missing loop template "${ templateId }".`);
            }
        }

        const variables = this.buildEffectiveVariables(payloads.siteConfig, payloads.variables);
        const site = this.isRecord(payloads.siteConfig?.site) ? payloads.siteConfig.site : null;
        const appIdentity = this.isRecord(variables['appIdentity']) ? variables['appIdentity'] : null;
        const theme = this.isRecord(variables['theme']) ? variables['theme'] : null;
        const i18n = this.isRecord(variables['i18n']) ? variables['i18n'] : null;
        const ui = this.isRecord(variables['ui']) ? variables['ui'] : null;
        const contact = this.isRecord(ui?.['contact']) ? ui['contact'] : null;
        const modalConfigs = this.isRecord(ui?.['modals']) ? ui['modals'] as Record<string, unknown> : null;
        const referencedModalIds = this.collectReferencedModalIds(componentEntries);

        addIssue(!site, 'site-config.site is required.');
        addIssue(!appIdentity, 'site-config.site.appIdentity is required.');
        addIssue(
            !!appIdentity
            && !this.isNonEmptyString(appIdentity['identifier'])
            && !this.isNonEmptyString(appIdentity['name']),
            'site-config.site.appIdentity.identifier or site-config.site.appIdentity.name is required.'
        );
        addIssue(!theme, 'site-config.site.theme is required.');
        addIssue(!i18n, 'site-config.site.i18n is required.');
        addIssue(!this.isNonEmptyString(i18n?.['defaultLanguage']), 'site-config.site.i18n.defaultLanguage is required.');
        addIssue(!Array.isArray(i18n?.['supportedLanguages']) || i18n['supportedLanguages'].length === 0, 'site-config.site.i18n.supportedLanguages must include at least one language.');

        referencedModalIds.forEach((modalId) => {
            const modalConfig = modalConfigs && this.isRecord(modalConfigs[modalId]) ? modalConfigs[modalId] as Record<string, unknown> : null;

            addIssue(!modalConfig, `config.ui.modals.${ modalId } is required when modal "${ modalId }" is referenced.`);
            addIssue(
                !!modalConfig
                && !this.isNonEmptyString(modalConfig['ariaLabel'])
                && !this.isNonEmptyString(modalConfig['ariaLabelKey']),
                `config.ui.modals.${ modalId }.ariaLabel or ariaLabelKey is required when modal "${ modalId }" is referenced.`
            );
        });

        const requiresWhatsAppContact = componentEntries.some((component) => {
            if (!this.isRecord(component)) return false;
            const instructions = component['eventInstructions'];
            if (typeof instructions !== 'string') return false;
            return /(^|;)(openWhatsApp|openFaqCtaWhatsApp|openFinalCtaWhatsApp)(:|;|$)/.test(instructions);
        });

        const requiresFaqWhatsAppMessage = componentEntries.some((component) => {
            if (!this.isRecord(component)) return false;
            const instructions = component['eventInstructions'];
            return typeof instructions === 'string' && /(^|;)openFaqCtaWhatsApp(:|;|$)/.test(instructions);
        });

        const requiresFinalCtaWhatsAppMessage = componentEntries.some((component) => {
            if (!this.isRecord(component)) return false;
            const instructions = component['eventInstructions'];
            return typeof instructions === 'string' && /(^|;)openFinalCtaWhatsApp(:|;|$)/.test(instructions);
        });

        const requiresGeneralWhatsAppMessage = componentEntries.some((component) => {
            if (!this.isRecord(component)) return false;
            const instructions = component['eventInstructions'];
            return typeof instructions === 'string' && /(^|;)openWhatsApp(:|;|$)/.test(instructions);
        });

        addIssue(requiresWhatsAppContact && !contact, 'config.ui.contact is required when WhatsApp handlers are used.');
        addIssue(requiresWhatsAppContact && !this.isNonEmptyString(contact?.['whatsappPhone']), 'config.ui.contact.whatsappPhone is required when WhatsApp handlers are used.');
        addIssue(requiresGeneralWhatsAppMessage && !this.isNonEmptyString(contact?.['whatsappMessageKey']), 'config.ui.contact.whatsappMessageKey is required when openWhatsApp handlers are used.');
        addIssue(requiresFaqWhatsAppMessage && !this.isNonEmptyString(contact?.['faqMessageKey']), 'config.ui.contact.faqMessageKey is required when FAQ WhatsApp handlers are used.');
        addIssue(requiresFinalCtaWhatsAppMessage && !this.isNonEmptyString(contact?.['finalCtaMessageKey']), 'config.ui.contact.finalCtaMessageKey is required when final CTA WhatsApp handlers are used.');

        addIssue(!this.hasLocalizedTextValue(payloads.seo?.title), 'seo.title is required.');
        addIssue(!this.hasLocalizedTextValue(payloads.seo?.description), 'seo.description is required.');
        addIssue(!this.hasLocalizedTextValue(payloads.seo?.canonical), 'seo.canonical is required.');

        return issues;
    }

    private configureI18nLoader(domain: string, pageId: string): void {
        this.i18n.setLoader(
            async (lang) => {
                try {
                    const payload = await this.source.loadI18n(domain, pageId, lang);
                    const dict = payload?.dictionary as Record<string, unknown> | undefined;
                    if (dict && Object.keys(dict).length > 0) {
                        return dict;
                    }
                } catch {
                    // Fall through to an empty dictionary when the draft/API payload is unavailable.
                }

                return {};
            },
            { clearCache: true, reload: false }
        );
    }

    private async prefetchFallbackLanguage(domain: string, pageId: string, lang: string): Promise<void> {
        const payload = await this.loadI18n(domain, pageId, lang);
        if (!payload) {
            return;
        }

        this.i18n.setTranslations(
            payload.lang ?? lang,
            payload.dictionary ?? {},
            { cache: true, applyIfCurrent: false }
        );
    }

    private scheduleFallbackLanguagePrefetch(domain: string, pageId: string, lang: string | null): void {
        if (!lang || !this.isBrowser || this.isAutomatedBrowser()) {
            return;
        }

        window.setTimeout(() => {
            void this.prefetchFallbackLanguage(domain, pageId, lang);
        }, 3000);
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
}
