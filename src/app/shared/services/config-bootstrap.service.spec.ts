import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TContentHubRuntimeArticleSummary } from '../types/content-hub.types';
import type { TComponentPayloadEntry, TComponentsPayload, TDraftSiteConfigPayload } from '../types/config-payloads.types';
import { ConfigBootstrapService } from './config-bootstrap.service';
import { ConfigSourceService } from './config-source.service';
import { ConfigStoreService } from './config-store.service';
import { DomainResolverService } from './domain-resolver.service';
import { I18nService } from './i18n.service';
import { LanguageService } from './language.service';
import { StructuredDataService } from './structured-data.service';
import { VariableStoreService } from './variable-store.service';

const createSiteConfig = () => ({
    version: 1,
    domain: 'zoolandingpage.com.mx',
    routes: [{ path: '/', pageId: 'default' }],
    site: {
        appIdentity: {
            identifier: 'zoolandingpagecommx',
            name: 'Zoo Landing Page',
        },
        theme: {
            palettes: {
                light: {
                    bgColor: '#ffffff',
                    textColor: '#111111',
                    titleColor: '#222222',
                    linkColor: '#333333',
                    accentColor: '#444444',
                    secondaryBgColor: '#f5f5f5',
                    secondaryTextColor: '#555555',
                    secondaryTitleColor: '#666666',
                    secondaryLinkColor: '#777777',
                    secondaryAccentColor: '#888888',
                    successColor: '#198754',
                    onSuccessColor: '#052e1c',
                    errorColor: '#dc3545',
                    onErrorColor: '#3b0a10',
                    warningColor: '#f59e0b',
                    onWarningColor: '#3a2400',
                    infoColor: '#0d6efd',
                    onInfoColor: '#041b44',
                },
                dark: {
                    bgColor: '#000000',
                    textColor: '#fefefe',
                    titleColor: '#efefef',
                    linkColor: '#dddddd',
                    accentColor: '#cccccc',
                    secondaryBgColor: '#111111',
                    secondaryTextColor: '#bbbbbb',
                    secondaryTitleColor: '#aaaaaa',
                    secondaryLinkColor: '#999999',
                    secondaryAccentColor: '#888888',
                    successColor: '#32d583',
                    onSuccessColor: '#f3fff8',
                    errorColor: '#ff6b6b',
                    onErrorColor: '#fff5f5',
                    warningColor: '#f5b942',
                    onWarningColor: '#fff7e6',
                    infoColor: '#58a6ff',
                    onInfoColor: '#f5fbff',
                },
            },
        },
        i18n: {
            defaultLanguage: 'es',
            supportedLanguages: ['es', 'en'],
        },
    },
});

const createComponentsPayload = (components: Record<string, TComponentPayloadEntry>): TComponentsPayload => ({
    version: 1,
    pageId: 'default',
    domain: 'zoolandingpage.com.mx',
    components: Object.values(components) as TComponentPayloadEntry[],
});

describe('ConfigBootstrapService', () => {
    let service: ConfigBootstrapService;
    let source: jasmine.SpyObj<ConfigSourceService>;
    let i18n: jasmine.SpyObj<I18nService>;
    let language: jasmine.SpyObj<LanguageService>;
    let store: ConfigStoreService;
    let variableStore: VariableStoreService;

    beforeEach(() => {
        source = jasmine.createSpyObj<ConfigSourceService>('ConfigSourceService', [
            'loadPageConfig',
            'loadComponents',
            'loadVariables',
            'loadCombos',
            'loadI18n',
        ]);
        i18n = jasmine.createSpyObj<I18nService>('I18nService', [
            'disableAutoLoad',
            'setLoader',
            'prefetch',
            'setTranslations',
            'enableAutoLoad',
        ]);
        language = jasmine.createSpyObj<LanguageService>('LanguageService', [
            'currentLanguage',
            'configureLanguages',
        ]);
        language.currentLanguage.and.returnValue('es');

        TestBed.configureTestingModule({
            providers: [
                ConfigBootstrapService,
                ConfigStoreService,
                VariableStoreService,
                { provide: PLATFORM_ID, useValue: 'browser' },
                {
                    provide: ConfigSourceService,
                    useValue: source,
                },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoolandingpage.com.mx' }),
                    },
                },
                {
                    provide: I18nService,
                    useValue: i18n,
                },
                {
                    provide: LanguageService,
                    useValue: language,
                },
                {
                    provide: StructuredDataService,
                    useValue: {
                        applyEntries: () => false,
                    },
                },
            ],
        });

        service = TestBed.inject(ConfigBootstrapService);
        store = TestBed.inject(ConfigStoreService);
        variableStore = TestBed.inject(VariableStoreService);
    });

    const mockSuccessfulBootstrapPayloads = () => {
        source.loadPageConfig.and.resolveTo({
            version: 1,
            pageId: 'blog',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['blogRoot'],
            modalRootIds: [],
        });
        source.loadComponents.and.resolveTo(createComponentsPayload({
            blogRoot: {
                id: 'blogRoot',
                type: 'container',
                config: { tag: 'main', components: [] },
            },
        }));
        source.loadVariables.and.resolveTo({
            version: 1,
            pageId: 'blog',
            domain: 'zoolandingpage.com.mx',
            variables: {},
        });
        source.loadCombos.and.resolveTo(null);
        source.loadI18n.and.resolveTo({
            version: 1,
            pageId: 'blog',
            domain: 'zoolandingpage.com.mx',
            lang: 'es',
            dictionary: {},
        });
    };

    it('renders matching structured data at bootstrap while preserving defaults for language changes', async () => {
        mockSuccessfulBootstrapPayloads();
        const entries = [{ '@type': 'WebSite', name: 'Inicio' }];
        const english = [{ '@type': 'WebSite', name: 'Home' }];
        const structuredData = { entries, entriesByLanguage: { en: english, zh: [] } };
        source.loadPageConfig.and.resolveTo({
            version: 1, domain: 'zoolandingpage.com.mx', pageId: 'blog', rootIds: ['blogRoot'], structuredData,
        });
        const apply = spyOn(TestBed.inject(StructuredDataService), 'applyEntries').and.callThrough();
        for (const [lang, expected] of [['en-US', english], ['zh', []], ['es', entries]] as const) {
            language.currentLanguage.and.returnValue(lang);
            await service.load({ domain: 'zoolandingpage.com.mx', pageId: 'blog', lang });
            expect(apply).toHaveBeenCalledWith(expected, 'sd:bootstrap');
            expect(store.structuredData()).toEqual(structuredData);
            apply.calls.reset();
        }
    });

    const createContentHubSiteConfig = (): TDraftSiteConfigPayload => ({
        ...createSiteConfig(),
        site: {
            ...createSiteConfig().site,
            seo: {
                canonicalOrigin: 'https://zoositioweb.com.mx',
                siteName: 'zoositioweb',
                defaultImage: 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/seo-images/zoolandingpage-zoositioweb-default-logo-card.jpg',
            },
        },
        runtime: {
            contentHubs: [
                {
                    hubId: 'zoosite-main',
                    ownerDraftDomain: 'zoositioweb.com.mx',
                    source: 'primary',
                    routeBasePath: '/blog',
                    listPath: '/blog',
                    articlePathPattern: '/blog/:categorySlug/:articleSlug',
                    defaultLocale: 'es',
                    locales: ['es', 'en'],
                    canonicalMode: 'host-adaptive',
                    publicArticles: [
                        {
                            articleId: 'art_web',
                            locale: 'es',
                            status: 'published',
                            title: 'Web Article',
                            summary: 'Article summary for SEO',
                            path: '/blog/web/blog-builder-seo',
                            categorySlug: 'web',
                            tags: ['seo', 'builder'],
                            publishedAt: '2026-06-27T12:00:00.000Z',
                            updatedAt: '2026-06-28T12:00:00.000Z',
                            canonicalPath: '/blog/web/blog-builder-seo',
                            robots: 'index,follow',
                            authorLabel: 'Zoosite editorial',
                            articleContent: {
                                html: '<h2>Spanish article body</h2><p>Contenido propio.</p>',
                            },
                            localizations: {
                                en: {
                                    title: 'Localized Web Article',
                                    summary: 'Localized article summary',
                                    path: '/blog/web/localized-builder',
                                    canonicalPath: '/blog/web/localized-builder',
                                    categorySlug: 'web',
                                    tags: ['seo', 'builder'],
                                    articleContent: {
                                        html: '<h2>English article body</h2><p>Own localized content.</p>',
                                    },
                                },
                            },
                        },
                        {
                            articleId: 'art_news',
                            locale: 'es',
                            status: 'published',
                            title: 'News Article',
                            path: '/blog/noticias/release-note',
                            categorySlug: 'noticias',
                            tags: ['release'],
                            publishedAt: '2026-06-27T13:00:00.000Z',
                        },
                        {
                            articleId: 'art_web_en',
                            locale: 'en',
                            status: 'published',
                            title: 'English Web Article',
                            path: '/blog/web/english-builder',
                            categorySlug: 'web',
                            tags: ['seo'],
                            publishedAt: '2026-06-27T13:30:00.000Z',
                        },
                        {
                            articleId: 'art_private',
                            locale: 'es',
                            status: 'published',
                            visibility: 'private',
                            title: 'Private Article',
                            path: '/blog/web/private-note',
                            categorySlug: 'web',
                            tags: ['private'],
                            publishedAt: '2026-06-27T14:00:00.000Z',
                        } as TContentHubRuntimeArticleSummary & { readonly visibility: 'private' },
                    ],
                    publicTaxonomy: [
                        {
                            taxonomyId: 'cat_web',
                            kind: 'category',
                            slug: 'web',
                            label: 'Web',
                            locale: 'es',
                            visible: true,
                            path: '/blog/web',
                        },
                        {
                            taxonomyId: 'cat_web_en',
                            kind: 'category',
                            slug: 'web',
                            label: 'Web EN',
                            locale: 'en',
                            visible: true,
                            path: '/blog/web',
                        },
                        {
                            taxonomyId: 'tag_seo',
                            kind: 'tag',
                            slug: 'seo',
                            label: 'SEO',
                            locale: 'es',
                            visible: true,
                            path: '/blog/tag/seo',
                        },
                        {
                            taxonomyId: 'tag_seo_en',
                            kind: 'tag',
                            slug: 'seo',
                            label: 'SEO EN',
                            locale: 'en',
                            visible: true,
                            path: '/blog/tag/seo',
                        },
                    ],
                },
            ],
        },
    });

    it('preserves omitted engagement fields so runtime defaults remain available', () => {
        const analytics = (service as any).buildResolvedAnalyticsConfig({ enabled: true }, null);

        expect(analytics.sectionIds).toBeUndefined();
        expect(analytics.scrollMilestones).toBeUndefined();
    });

    it('enables URL language selection only for drafts that explicitly request it', async () => {
        mockSuccessfulBootstrapPayloads();
        store.setSiteConfig(createSiteConfig());
        source.loadVariables.and.resolveTo({
            version: 1, pageId: 'blog', domain: 'zoolandingpage.com.mx', variables: { urlLanguageOnly: true },
        });
        await service.load({ domain: 'zoolandingpage.com.mx', pageId: 'blog', lang: 'en' });
        expect(language.configureLanguages).toHaveBeenCalledWith(
            jasmine.any(Array), jasmine.objectContaining({ urlLanguageOnly: true }),
        );
    });

    it('passes an authoritative fixed route language separately from the requested language', async () => {
        mockSuccessfulBootstrapPayloads();
        const siteConfig = {
            ...createSiteConfig(),
            routes: [
                { path: '/soft-landing-china/eng', pageId: 'blog', language: 'en' },
                { path: '/soft-landing-china/zh', pageId: 'blog', language: 'zh' },
            ],
            site: {
                ...createSiteConfig().site,
                i18n: { defaultLanguage: 'es', supportedLanguages: ['es', 'en', 'zh'] },
            },
        } as TDraftSiteConfigPayload;
        store.setSiteConfig(siteConfig);

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog',
            lang: 'zh',
            routeLanguage: 'en',
            routePath: '/soft-landing-china/eng',
        } as never);

        expect(language.configureLanguages).toHaveBeenCalledWith(
            ['es', 'en', 'zh'],
            { defaultLanguage: 'es', requestedLanguage: 'zh', routeLanguage: 'en' },
        );
    });

    it('does not block bootstrap completion on the fallback language prefetch', async () => {
        let resolveFallback!: (payload: unknown) => void;
        let scheduledFallback!: () => void;
        spyOn<any>(service, 'isAutomatedBrowser').and.returnValue(false);
        const nativeSetTimeout = window.setTimeout.bind(window);
        const setTimeoutSpy = spyOn(window, 'setTimeout').and.callFake(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
            if (timeout !== 3000) {
                return nativeSetTimeout(handler, timeout, ...args);
            }

            scheduledFallback = typeof handler === 'function'
                ? handler as () => void
                : () => Function(handler)();
            return 1;
        }) as typeof window.setTimeout);

        store.setSiteConfig(createSiteConfig());
        source.loadPageConfig.and.resolveTo({
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['landingPage'],
            modalRootIds: [],
        });
        source.loadComponents.and.resolveTo(createComponentsPayload({
            landingPage: {
                id: 'landingPage',
                type: 'container',
                config: { tag: 'main', components: [] },
            },
        }));
        source.loadVariables.and.resolveTo({
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {},
        });
        source.loadCombos.and.resolveTo(null);
        source.loadI18n.and.callFake(async (_domain: string, _pageId: string, langCode: string) => {
            if (langCode === 'es') {
                return {
                    version: 1,
                    pageId: 'default',
                    domain: 'zoolandingpage.com.mx',
                    lang: 'es',
                    dictionary: {},
                };
            }

            return await new Promise((resolve) => {
                resolveFallback = resolve;
            }) as any;
        });

        await expectAsync(service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'default',
            lang: 'es',
        })).toBeResolvedTo(jasmine.objectContaining({
            domain: 'zoolandingpage.com.mx',
            pageId: 'default',
        }));

        expect(source.loadI18n.calls.allArgs().map((args) => args.slice(0, 3))).toEqual([
            ['zoolandingpage.com.mx', 'default', 'es'],
        ]);
        expect(setTimeoutSpy).toHaveBeenCalled();
        expect(i18n.setTranslations).toHaveBeenCalledWith('es', {}, {
            cache: true,
            applyIfCurrent: true,
        });

        scheduledFallback();
        expect(source.loadI18n.calls.allArgs().map((args) => args.slice(0, 3))).toEqual([
            ['zoolandingpage.com.mx', 'default', 'es'],
            ['zoolandingpage.com.mx', 'default', 'en'],
        ]);

        resolveFallback({
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            lang: 'en',
            dictionary: {},
        });
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(i18n.setTranslations).toHaveBeenCalledWith('en', {}, {
            cache: true,
            applyIfCurrent: false,
        });
    });

    it('projects the opt-in Journal with active-language cards, cover SEO and no stale-language body', async () => {
        const site=createContentHubSiteConfig();
        const path='/the-journal/formas-nupciales/carta';
        const fields={title:'Una carta',summary:'Un resumen',path,categorySlug:'formas-nupciales',publishedAt:'2026-09-01T00:00:00Z',
            imageSrc:'/features/content-hub-v2/public-media/a/es/r1/cover/w1200',imageAlt:'Cabello'};
        store.setSiteConfig({...site,runtime:{...site.runtime,contentHubs:[{hubId:'thehairnarrative-com-journal',ownerDraftDomain:'thehairnarrative.com',
            source:'primary',routeBasePath:'/the-journal',listPath:'/the-journal',articlePathPattern:'/the-journal/:categorySlug/:articleSlug',
            defaultLocale:'en',locales:['en','es'],localePolicy:'published-only',canonicalMode:'owner-canonical',
            publicArticles:[{articleId:'a',locale:'es',status:'published',...fields}]}]}});
        mockSuccessfulBootstrapPayloads();
        source.loadVariables.and.resolveTo({version:1,domain:site.domain,pageId:'journal-article',variables:{contentHub:{currentArticle:{articleId:'a',locale:'en',path:'/the-journal/bridal-forms/letter',articleContent:{html:'<p>Wrong language</p>'}}}}});
        await service.load({domain:site.domain,pageId:'journal-article',lang:'es',routePath:path,routeParams:{categorySlug:'formas-nupciales',articleSlug:'carta'}});
        expect(variableStore.get('journalDelivery.current.title')).toBe('Una carta');
        expect(variableStore.get('journalDelivery.bodyHtml')).toBe('');
        expect(String(store.seo()?.canonical)).toContain(path+'?lang=es');
        expect(store.seo()?.openGraph?.['image']).toContain(fields.imageSrc);
        expect(store.seo()?.twitter?.['title']).toBe('Una carta');
        expect(store.structuredData()?.entries?.filter(entry=>entry['@type']==='BlogPosting').length).toBe(1);
        // Actual Runtime Read merges the compiled bundle beside contentHub, not inside its index summary.
        source.loadVariables.and.resolveTo({version:1,domain:site.domain,pageId:'journal-article',variables:{
            contentHub:{currentArticle:{articleId:'a',locale:'es',...fields}},
            articleContent:{html:'<p>Texto publicado.</p>'},journalArticle:{path,coverFocalX:35,coverFocalY:45},
        }});
        await service.load({domain:site.domain,pageId:'journal-article',lang:'es',routePath:path,routeParams:{seriesSlug:'formas-nupciales',articleSlug:'carta'}});
        expect(variableStore.get('journalDelivery.bodyHtml')).toBe('<p>Texto publicado.</p>');
        await service.load({domain:site.domain,pageId:'journal-article',lang:'es',routePath:'/the-journal/serie-desconocida/carta',routeParams:{seriesSlug:'serie-desconocida',articleSlug:'carta'}});
        expect(variableStore.get('journalDelivery.bodyHtml')).toBe('');
    });

    it('hydrates content hub runtime variables and filters category routes', async () => {
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-category',
            lang: 'es',
            routePath: '/blog/web',
            routeParams: {
                categorySlug: 'web',
            },
        });

        expect(variableStore.get('contentHub.publicArticles.items')).toEqual([
            jasmine.objectContaining({
                articleId: 'art_web',
                title: 'Web Article',
            }),
        ]);
        expect(variableStore.get('contentHub.publicArticles.items')).not.toContain(jasmine.objectContaining({
            articleId: 'art_private',
        }));
        expect(variableStore.get('contentHub.categories.items')).toEqual([
            jasmine.objectContaining({
                taxonomyId: 'cat_web',
                slug: 'web',
            }),
        ]);
        expect(variableStore.get('contentHub.tags.items')).toEqual([
            jasmine.objectContaining({
                taxonomyId: 'tag_seo',
                slug: 'seo',
            }),
        ]);
    });

    it('sets the current content hub article from article routes', async () => {
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/blog-builder-seo',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'blog-builder-seo',
            },
        });

        expect(variableStore.get('contentHub.currentArticle')).toEqual(jasmine.objectContaining({
            articleId: 'art_web',
            title: 'Web Article',
            categorySlug: 'web',
        }));
        expect(variableStore.get('articleContent')).toEqual({
            html: '<h2>Spanish article body</h2><p>Contenido propio.</p>',
        });
    });

    it('preserves Runtime Read article content when the resolved article id matches', async () => {
        const runtimeReadDelta = {
            ops: [
                { insert: 'Runtime Read article body' },
                { insert: '\n', attributes: { header: 2 } },
            ],
        };
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();
        source.loadVariables.and.resolveTo({
            version: 1,
            pageId: 'blog-article',
            domain: 'zoolandingpage.com.mx',
            variables: {
                contentHub: {
                    currentArticle: {
                        articleId: 'art_web',
                        articleContent: runtimeReadDelta,
                    },
                },
                articleContent: runtimeReadDelta,
            },
        });

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/blog-builder-seo',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'blog-builder-seo',
            },
        });

        expect(variableStore.get('contentHub.currentArticle')).toEqual(jasmine.objectContaining({
            articleId: 'art_web',
            articleContent: runtimeReadDelta,
        }));
        expect(variableStore.get('articleContent')).toEqual(runtimeReadDelta);
    });

    it('keeps an indexed article body ahead of a draft page fallback', async () => {
        const path = '/blog/web/blog-builder-seo';
        const siteConfig = createContentHubSiteConfig();
        const articleBody = { html: '<h2>Spanish article body</h2><p>Contenido propio.</p>' };
        store.setSiteConfig(siteConfig);
        mockSuccessfulBootstrapPayloads();
        source.loadVariables.and.resolveTo({
            version: 1,
            pageId: 'blog-article',
            domain: siteConfig.domain,
            variables: {
                contentHub: { currentArticle: { articleId: 'art_web', locale: 'es', path, articleContent: articleBody } },
                articleContent: { html: '<p>Article not available</p>' },
            },
        });

        await service.load({ domain: siteConfig.domain, pageId: 'blog-article', lang: 'es', routePath: path });
        expect(variableStore.get('articleContent')).toEqual(articleBody);
    });

    it('reads the published bundle body only for the matching article path and locale', async () => {
        const path = '/blog/web/blog-builder-seo';
        const publishedBody = { ops: [{ insert: 'The published body from Content Hub\n' }] };
        const siteConfig = createContentHubSiteConfig();
        const resolvedArticle = (siteConfig.runtime?.contentHubs?.[0]?.publicArticles as any[])[0];
        delete resolvedArticle.articleContent;
        store.setSiteConfig(siteConfig);
        mockSuccessfulBootstrapPayloads();

        const loadArticle = async (locale: string, bundlePath: string) => {
            source.loadVariables.and.resolveTo({
                version: 1,
                pageId: 'blog-article',
                domain: siteConfig.domain,
                variables: {
                    contentHub: { currentArticle: { articleId: 'art_web', locale, path: bundlePath } },
                    articleContent: { html: '<p>Article not available</p>', ...publishedBody },
                },
            });
            await service.load({ domain: siteConfig.domain, pageId: 'blog-article', lang: 'es', routePath: path });
        };

        await loadArticle('es', path);
        expect(variableStore.get('articleContent')).toEqual(publishedBody);

        await loadArticle('en', path);
        expect(variableStore.get('articleContent')).toBeNull();

        await loadArticle('es', '/blog/web/another-article');
        expect(variableStore.get('articleContent')).toBeNull();
    });

    it('does not reuse Runtime Read article content for a different resolved article id', async () => {
        const siteConfig = createContentHubSiteConfig();
        const resolvedArticle = (siteConfig.runtime?.contentHubs?.[0]?.publicArticles as any[])[0];
        delete resolvedArticle.articleContent;
        store.setSiteConfig(siteConfig);
        mockSuccessfulBootstrapPayloads();
        source.loadVariables.and.resolveTo({
            version: 1,
            pageId: 'blog-article',
            domain: 'zoolandingpage.com.mx',
            variables: {
                contentHub: {
                    currentArticle: {
                        articleId: 'art_news',
                        articleContent: { ops: [{ insert: 'Body from another article' }] },
                    },
                },
                articleContent: { ops: [{ insert: 'Body from another article' }] },
            },
        });

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/blog-builder-seo',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'blog-builder-seo',
            },
        });

        expect(variableStore.get('contentHub.currentArticle')).toEqual(jasmine.objectContaining({
            articleId: 'art_web',
        }));
        expect(variableStore.get('articleContent')).toBeNull();
    });

    it('uses localized content hub article fields for multilingual public routes', async () => {
        language.currentLanguage.and.returnValue('en');
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'en',
            routePath: '/blog/web/localized-builder',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'localized-builder',
            },
        });

        expect(variableStore.get('contentHub.publicArticles.items')).toEqual([
            jasmine.objectContaining({
                articleId: 'art_web',
                locale: 'en',
                title: 'Localized Web Article',
                path: '/blog/web/localized-builder',
            }),
            jasmine.objectContaining({
                articleId: 'art_web_en',
                locale: 'en',
                title: 'English Web Article',
            }),
        ]);
        expect(variableStore.get('contentHub.currentArticle')).toEqual(jasmine.objectContaining({
            articleId: 'art_web',
            locale: 'en',
            title: 'Localized Web Article',
            summary: 'Localized article summary',
        }));
        expect(variableStore.get('articleContent')).toEqual({
            html: '<h2>English article body</h2><p>Own localized content.</p>',
        });
    });

    it('repairs mojibake in public content hub article metadata', async () => {
        const siteConfig = createContentHubSiteConfig();
        const hub = siteConfig.runtime?.contentHubs?.[0] as any;
        hub.publicArticles = [
            {
                articleId: 'art_mojibake',
                locale: 'es',
                status: 'published',
                title: 'CÃ³mo crear artÃ­culos visuales',
                summary: 'GuÃ­a prÃ¡ctica para publicar con mediciÃ³n.',
                path: '/blog/web/mojibake',
                categorySlug: 'web',
                tags: ['seo'],
                publishedAt: '2026-06-27T12:00:00.000Z',
                localizations: {
                    en: {
                        title: 'Visual articles',
                        summary: 'Clean localized summary',
                        path: '/blog/web/visual-articles',
                    },
                },
            },
        ];
        store.setSiteConfig(siteConfig);
        mockSuccessfulBootstrapPayloads();

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/mojibake',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'mojibake',
            },
        });

        expect(variableStore.get('contentHub.currentArticle')).toEqual(jasmine.objectContaining({
            articleId: 'art_mojibake',
            title: 'Cómo crear artículos visuales',
            summary: 'Guía práctica para publicar con medición.',
        }));
    });

    it('derives shared article SEO from the owner path and the reader policy', async () => {
        const domain = 'zooberiahsystems.com';
        const routePath = '/blog/web/shared-copy';
        const canonical = 'https://zoositioweb.com.mx/blog/web/blog-builder-seo';
        const ownerConfig = createContentHubSiteConfig();
        const hub = ownerConfig.runtime!.contentHubs![0];
        const [article] = hub.publicArticles as readonly TContentHubRuntimeArticleSummary[];
        store.setSiteConfig({
            ...ownerConfig,
            domain,
            site: { ...ownerConfig.site, seo: { canonicalOrigin: `https://${ domain }` } },
            runtime: { contentHubs: [{
                ...hub,
                source: 'authorized',
                canonicalMode: 'noindex-shared',
                publicArticles: { items: [{ ...article, path: routePath }] },
            }] },
        });
        mockSuccessfulBootstrapPayloads();

        await service.load({ domain, pageId: 'blog-article', lang: 'es', routePath });

        expect(store.seo()).toEqual(jasmine.objectContaining({
            canonical,
            robots: 'noindex,follow',
            openGraph: jasmine.objectContaining({ url: canonical }),
        }));
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({
            '@type': 'BlogPosting',
            url: canonical,
            mainEntityOfPage: canonical,
        }));
    });

    it('uses the current content hub article for client-side seo and structured data', async () => {
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();
        source.loadPageConfig.and.resolveTo({
            version: 1,
            pageId: 'blog-article',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['blogRoot'],
            modalRootIds: [],
            seo: {
                title: 'Generic blog article',
                description: 'Generic article description',
                canonical: '/blog',
            },
            structuredData: {
                entries: [{ '@context': 'https://schema.org', '@type': 'WebPage' }],
                entriesByLanguage: { es: [
                    { '@type': 'WebPage', name: 'Página' },
                    { '@type': 'BlogPosting', headline: 'Obsolete' },
                ] },
            },
        });

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/blog-builder-seo',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'blog-builder-seo',
            },
        });

        expect(store.seo()).toEqual(jasmine.objectContaining({
            title: 'Web Article',
            description: 'Article summary for SEO',
            canonical: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
            robots: 'index,follow',
            keywords: ['seo', 'builder'],
            openGraph: jasmine.objectContaining({
                type: 'article',
                title: 'Web Article',
                description: 'Article summary for SEO',
                url: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
                image: 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/seo-images/zoolandingpage-zoositioweb-default-logo-card.jpg',
            }),
        }));
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({ name: 'Página' }));
        expect(store.structuredData()?.entries.filter(entry => entry['@type'] === 'BlogPosting').length).toBe(1);
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({
            '@type': 'BlogPosting',
            headline: 'Web Article',
            description: 'Article summary for SEO',
            url: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
            mainEntityOfPage: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
            datePublished: '2026-06-27T12:00:00.000Z',
            dateModified: '2026-06-28T12:00:00.000Z',
            articleSection: 'web',
            keywords: 'seo, builder',
            image: 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/seo-images/zoolandingpage-zoositioweb-default-logo-card.jpg',
            publisher: jasmine.objectContaining({
                '@type': 'Organization',
                name: 'zoositioweb',
            }),
        }));
    });

    it('preserves published article SEO and uses its cover across social and structured metadata', async () => {
        const config = createContentHubSiteConfig();
        const hub = config.runtime!.contentHubs![0];
        const articles = hub.publicArticles as readonly TContentHubRuntimeArticleSummary[];
        const image = 'https://assets.example.com/article-cover.webp';
        store.setSiteConfig({ ...config, runtime: { contentHubs: [{ ...hub,
            publicArticles: articles.map(article => ({ ...article, imageSrc: image, imageAlt: 'A team reviewing a website' })),
        }] } });
        mockSuccessfulBootstrapPayloads();
        source.loadPageConfig.and.resolveTo({
            version: 1, pageId: 'blog-article', domain: config.domain, rootIds: ['blogRoot'],
            seo: {
                title: 'Published SEO title | ZooSitioWeb', description: 'Published SEO description',
                canonical: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
                openGraph: { image: 'https://assets.example.com/shell.webp', 'image:alt': 'Shell image' },
                twitter: { title: 'Shell title', image: 'https://assets.example.com/shell.webp' },
            },
            structuredData: { entries: [{ '@type': 'BlogPosting', headline: 'Stale article', image: 'stale.webp' }] },
        });

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: articles[0].path });

        expect(store.seo()).toEqual(jasmine.objectContaining({
            title: 'Published SEO title | ZooSitioWeb', description: 'Published SEO description',
            openGraph: jasmine.objectContaining({ title: 'Published SEO title | ZooSitioWeb',
                description: 'Published SEO description', image, 'image:alt': 'A team reviewing a website' }),
            twitter: jasmine.objectContaining({ card: 'summary_large_image', title: 'Published SEO title | ZooSitioWeb',
                description: 'Published SEO description', image, 'image:alt': 'A team reviewing a website' }),
        }));
        const posts = store.structuredData()!.entries.filter(entry => entry['@type'] === 'BlogPosting');
        expect(posts.length).toBe(1);
        expect(posts[0]).toEqual(jasmine.objectContaining({ headline: 'Web Article', image }));
        expect((variableStore.get('contentHub.currentArticle') as TContentHubRuntimeArticleSummary).title).toBe('Web Article');
    });

    it('changes article cover metadata on navigation and falls back safely for an invalid cover', async () => {
        const config = createContentHubSiteConfig();
        const hub = config.runtime!.contentHubs![0];
        const articles = hub.publicArticles as readonly TContentHubRuntimeArticleSummary[];
        store.setSiteConfig({ ...config, runtime: { contentHubs: [{ ...hub,
            publicArticles: articles.map((article, index) => ({ ...article,
                imageSrc: index === 0 ? '/covers/first.webp' : 'javascript:alert(1)',
                imageAlt: index === 0 ? 'First article cover' : 'Invalid cover',
            })),
        }] } });
        mockSuccessfulBootstrapPayloads();

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: articles[0].path });
        expect(store.seo()?.openGraph?.['image']).toBe('https://zoositioweb.com.mx/covers/first.webp');
        expect(store.seo()?.twitter?.['image']).toBe('https://zoositioweb.com.mx/covers/first.webp');

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: articles[1].path });
        const fallback = config.site?.seo?.defaultImage;
        expect(store.seo()?.title).toBe('News Article');
        expect(store.seo()?.openGraph?.['image']).toBe(fallback);
        expect(store.seo()?.twitter?.['image']).toBe(fallback);
        expect(store.seo()?.openGraph?.['image:alt']).not.toBe('First article cover');
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({ headline: 'News Article', image: fallback }));
    });

    it('uses the page social image in structured data when an article has no cover', async () => {
        const config = createContentHubSiteConfig();
        store.setSiteConfig(config);
        mockSuccessfulBootstrapPayloads();
        const image = 'https://assets.example.com/page-social.webp';
        source.loadPageConfig.and.resolveTo({ version: 1, pageId: 'blog-article', domain: config.domain, rootIds: ['blogRoot'],
            seo: { canonical: '/blog', openGraph: { image, 'image:alt': 'Page social image' } },
        });

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: '/blog/web/blog-builder-seo' });

        expect(store.seo()?.openGraph?.['image']).toBe(image);
        expect(store.seo()?.twitter?.['image']).toBe(image);
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({ image }));
    });

    for (const populated of [true, false]) {
        it(`resolves localized article SEO before applying precedence (${populated ? 'authored' : 'empty'})`, async () => {
            const config = createContentHubSiteConfig();
            store.setSiteConfig(config);
            mockSuccessfulBootstrapPayloads();
            source.loadPageConfig.and.resolveTo({ version: 1, pageId: 'blog-article', domain: config.domain, rootIds: ['blogRoot'],
                seo: {
                    canonical: { es: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo' },
                    title: { es: populated ? 'Título SEO publicado' : '', en: '' },
                    description: { es: populated ? 'Descripción SEO publicada' : '', en: '' },
                },
            });

            await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: '/blog/web/blog-builder-seo' });

            expect(store.seo()?.title).toBe(populated ? 'Título SEO publicado' : 'Web Article');
            expect(store.seo()?.description).toBe(populated ? 'Descripción SEO publicada' : 'Article summary for SEO');
        });
    }

    it('resolves a configured social image template before validating its URL', async () => {
        const config = createContentHubSiteConfig();
        store.setSiteConfig(config);
        mockSuccessfulBootstrapPayloads();
        const image = 'https://assets.example.com/resolved-social.webp';
        source.loadVariables.and.resolveTo({ version: 1, pageId: 'blog-article', domain: config.domain,
            variables: { socialImage: image },
        });
        source.loadPageConfig.and.resolveTo({ version: 1, pageId: 'blog-article', domain: config.domain, rootIds: ['blogRoot'],
            seo: { openGraph: { image: '{{var:socialImage}}' } },
        });

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: '/blog/web/blog-builder-seo' });

        expect(store.seo()?.openGraph?.['image']).toBe(image);
        expect(store.seo()?.twitter?.['image']).toBe(image);
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({ image }));
    });

    for (const localizedRecord of [false, true]) {
    it(`resolves a localized social image and alt before the site fallback (${localizedRecord ? 'record' : 'field'})`, async () => {
        const config = createContentHubSiteConfig();
        store.setSiteConfig(config);
        mockSuccessfulBootstrapPayloads();
        source.loadPageConfig.and.resolveTo({ version: 1, pageId: 'blog-article', domain: config.domain, rootIds: ['blogRoot'],
            seo: { openGraph: localizedRecord
                ? { es: { image: '/covers/spanish.webp', 'image:alt': 'Portada en español' }, en: { image: '/covers/english.webp' } }
                : { image: { es: '/covers/spanish.webp', en: '/covers/english.webp' }, 'image:alt': { es: 'Portada en español', en: 'English cover' } } },
        });

        await service.load({ domain: config.domain, pageId: 'blog-article', lang: 'es', routePath: '/blog/web/blog-builder-seo' });

        const image = 'https://zoositioweb.com.mx/covers/spanish.webp';
        expect(store.seo()?.openGraph?.['image']).toBe(image);
        expect(store.seo()?.twitter?.['image']).toBe(image);
        expect(store.seo()?.openGraph?.['image:alt']).toBe('Portada en español');
        expect(store.seo()?.twitter?.['image:alt']).toBe('Portada en español');
        expect(store.structuredData()?.entries).toContain(jasmine.objectContaining({ image }));
    });
    }

    it('retains authored SEO scoped to the rendered shared-copy path', async () => {
        const config = createContentHubSiteConfig();
        const hub = config.runtime!.contentHubs![0];
        const [article] = hub.publicArticles as readonly TContentHubRuntimeArticleSummary[];
        const path = '/blog/web/shared-copy';
        const domain = 'zooberiahsystems.com';
        store.setSiteConfig({ ...config, domain,
            site: { ...config.site, seo: { canonicalOrigin: `https://${ domain }` } },
            runtime: { contentHubs: [{ ...hub, source: 'authorized', canonicalMode: 'noindex-shared',
                publicArticles: [{ ...article, path }],
            }] },
        });
        mockSuccessfulBootstrapPayloads();
        source.loadPageConfig.and.resolveTo({ version: 1, pageId: 'blog-article', domain, rootIds: ['blogRoot'],
            seo: { canonical: `https://${ domain }${ path }`, title: 'Authored shared-copy title', description: 'Authored shared-copy description' },
        });

        await service.load({ domain, pageId: 'blog-article', lang: 'es', routePath: path });

        expect(store.seo()).toEqual(jasmine.objectContaining({ title: 'Authored shared-copy title',
            description: 'Authored shared-copy description', robots: 'noindex,follow',
            canonical: 'https://zoositioweb.com.mx/blog/web/blog-builder-seo',
        }));
    });

    it('preserves explicit canonical suppression while enriching article seo', async () => {
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();
        source.loadPageConfig.and.resolveTo({
            version: 1,
            pageId: 'blog-article',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['blogRoot'],
            seo: { canonicalMode: 'none' },
        });

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/blog-builder-seo',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'blog-builder-seo',
            },
        });

        expect(store.seo()).toEqual(jasmine.objectContaining({
            canonicalMode: 'none',
            title: 'Web Article',
        }));
    });

    it('does not set private content hub articles as current article', async () => {
        store.setSiteConfig(createContentHubSiteConfig());
        mockSuccessfulBootstrapPayloads();

        await service.load({
            domain: 'zoolandingpage.com.mx',
            pageId: 'blog-article',
            lang: 'es',
            routePath: '/blog/web/private-note',
            routeParams: {
                categorySlug: 'web',
                articleSlug: 'private-note',
            },
        });

        expect(variableStore.get('contentHub.currentArticle')).toBeNull();
    });

    it('reports missing modal config when a payload references a modal-owned dialog', () => {
        const issues = (service as any).buildValidationIssues({
            siteConfig: createSiteConfig(),
            pageConfig: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                rootIds: ['landingPage'],
                modalRootIds: ['modalTermsRoot'],
            },
            components: createComponentsPayload({
                landingPage: {
                    id: 'landingPage',
                    type: 'button',
                    eventInstructions: 'openModal:terms-of-service,footer:terms,open_terms_modal,footer',
                    config: { label: 'Open terms' },
                },
                modalTermsRoot: {
                    id: 'modalTermsRoot',
                    type: 'container',
                    condition: 'all:modalRefId,terms-of-service',
                    config: { tag: 'section', components: [] },
                },
            }),
            variables: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                variables: {
                    ui: {},
                },
            },
            combos: null,
            i18n: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                lang: 'es',
                dictionary: {},
            },
            seo: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                title: 'SEO title',
                description: 'SEO description',
                canonical: 'https://zoolandingpage.com.mx/',
            },
            structuredData: null,
            analytics: null,
        });

        expect(issues).toContain('config.ui.modals.terms-of-service is required when modal "terms-of-service" is referenced.');
    });

    it('reports missing modal aria labels when a referenced modal config is incomplete', () => {
        const issues = (service as any).buildValidationIssues({
            siteConfig: createSiteConfig(),
            pageConfig: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                rootIds: ['landingPage'],
                modalRootIds: ['modalTermsRoot'],
            },
            components: createComponentsPayload({
                landingPage: {
                    id: 'landingPage',
                    type: 'button',
                    eventInstructions: 'openModal:terms-of-service',
                    config: { label: 'Open terms' },
                },
                modalTermsRoot: {
                    id: 'modalTermsRoot',
                    type: 'container',
                    condition: 'all:modalRefId,terms-of-service',
                    config: { tag: 'section', components: [] },
                },
            }),
            variables: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                variables: {
                    ui: {
                        modals: {
                            'terms-of-service': {
                                size: 'lg',
                            },
                        },
                    },
                },
            },
            combos: null,
            i18n: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                lang: 'es',
                dictionary: {},
            },
            seo: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                title: 'SEO title',
                description: 'SEO description',
                canonical: 'https://zoolandingpage.com.mx/',
            },
            structuredData: null,
            analytics: null,
        });

        expect(issues).toContain('config.ui.modals.terms-of-service.ariaLabel or ariaLabelKey is required when modal "terms-of-service" is referenced.');
    });

    it('allows loop-generated child references that use the {{index}} placeholder', () => {
        const issues = (service as any).buildValidationIssues({
            siteConfig: createSiteConfig(),
            pageConfig: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                rootIds: ['badgesListContainer'],
            },
            components: createComponentsPayload({
                badgesListContainer: {
                    id: 'badgesListContainer',
                    type: 'container',
                    loopConfig: {
                        source: 'i18n',
                        path: 'hero.badges',
                        templateId: 'badgeContainerTemplate',
                        idPrefix: 'badgeContainer',
                    },
                    config: { tag: 'div', components: [] },
                },
                badgeContainerTemplate: {
                    id: 'badgeContainerTemplate',
                    type: 'container',
                    config: { tag: 'div', components: ['badgeText__{{index}}'] },
                },
                badgeTextTemplate: {
                    id: 'badgeTextTemplate',
                    type: 'text',
                    loopConfig: {
                        source: 'i18n',
                        path: 'hero.badges',
                        templateId: 'badgeTextTemplate',
                        idPrefix: 'badgeText',
                    },
                    config: { tag: 'span', text: '' },
                },
            }),
            variables: null,
            combos: null,
            i18n: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                lang: 'es',
                dictionary: {},
            },
            seo: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                title: 'SEO title',
                description: 'SEO description',
                canonical: 'https://zoolandingpage.com.mx/',
            },
            structuredData: null,
            analytics: null,
        });

        expect(issues.some((issue: string) => issue.includes('badgeText__{{index}}'))).toBeFalse();
    });

    it('derives canonical metadata for an empty localized Journal series', () => {
        const site=createSiteConfig();
        const hub={localePolicy:'published-only',routeBasePath:'/the-journal',publicArticles:[]};
        const seo=(service as any).buildContentHubSeo({title:'The Journal',description:'Notes'},null,{...site,domain:'thehairnarrative.com',site:{...site.site,seo:{canonicalOrigin:'https://thehairnarrative.com'}},runtime:{contentHubs:[hub]}},'/the-journal/formas-nupciales','es');
        expect(seo.canonical).toBe('https://thehairnarrative.com/the-journal/formas-nupciales?lang=es');
        expect(seo.title).toContain('Formas nupciales');
    });

    it('accepts localized seo values during bootstrap validation', () => {
        const issues = (service as any).buildValidationIssues({
            siteConfig: createSiteConfig(),
            pageConfig: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                rootIds: ['landingPage'],
            },
            components: createComponentsPayload({
                landingPage: {
                    id: 'landingPage',
                    type: 'container',
                    config: { tag: 'main', components: [] },
                },
            }),
            variables: null,
            combos: null,
            i18n: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                lang: 'es',
                dictionary: {},
            },
            seo: {
                version: 1,
                pageId: 'default',
                domain: 'zoolandingpage.com.mx',
                title: {
                    es: 'Titulo SEO',
                    en: 'SEO title',
                },
                description: {
                    es: 'Descripcion SEO',
                    en: 'SEO description',
                },
                canonical: {
                    es: 'https://zoolandingpage.com.mx/',
                    en: 'https://zoolandingpage.com.mx/en',
                },
            },
            structuredData: null,
            analytics: null,
        });

        expect(issues).not.toContain('seo.title is required.');
        expect(issues).not.toContain('seo.description is required.');
        expect(issues).not.toContain('seo.canonical is required.');
    });
});
