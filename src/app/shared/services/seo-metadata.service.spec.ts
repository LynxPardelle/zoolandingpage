import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { REQUEST } from '@angular/core';
import { resolveLoopCollectionViewItems } from '../utility/component-orchestrator.utility';
import { Meta, Title } from '@angular/platform-browser';
import { DomainResolverService } from './domain-resolver.service';
import { RuntimeConfigService } from './runtime-config.service';
import { ConfigStoreService } from './config-store.service';
import { SeoMetadataService } from './seo-metadata.service';
import { VariableStoreService } from './variable-store.service';
import { ProtectedOriginService } from './protected-origin.service';
import type { TDraftSiteConfigPayload, TSeoPayload } from '../types/config-payloads.types';

describe('SeoMetadataService page fonts', () => {
    let assetProjection:(value:string)=>string;
    const enUrl = 'https://fonts.googleapis.com/css2?family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=IBM+Plex+Sans:wght@400;600&display=swap';
    const zhUrl = 'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600&family=Noto+Sans+SC:wght@400;600&display=swap';
    let doc: Document;
    let store: ConfigStoreService;
    let service: SeoMetadataService;
    const fontLink = () => doc.head.querySelector('link[data-zlp-page-fonts]');
    const setPage = (googleFontsStylesheet?: string | Record<string, string>) => {
        const page = { version: 1, domain: 'example.test', pageId: 'campaign', rootIds: [], googleFontsStylesheet };
        store.setPageConfig(page);
        store.setStage('done');
    };

    beforeEach(() => {
        assetProjection=value=>value;
        // A detached document exercises the SSR-compatible head API without requesting external fonts.
        doc = document.implementation.createHTMLDocument('page-fonts');
        TestBed.configureTestingModule({ providers: [
            { provide: ProtectedOriginService, useValue: { assetUrl:(value:string)=>assetProjection(value) } },
            { provide: DOCUMENT, useValue: doc },
            { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain: 'example.test' }) } },
            { provide: RuntimeConfigService, useValue: { seoDefaults: () => null, appName: () => 'Example', appDescription: () => '' } },
        ] });
        store = TestBed.inject(ConfigStoreService);
        service = TestBed.inject(SeoMetadataService);
    });

    it('keeps the private favicon on the exact selected immutable asset path',()=>{
        const selected='/browser/thn-admin-assets/abcdef0123456789.zoolandingpage-default-favicon.svg';
        assetProjection=value=>value==='/assets/brand/zoolandingpage-default-favicon.svg'?selected:value;
        setPage();service.apply('en',null);
        expect(doc.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe(selected);
    });

    it('leaves unconfigured pages and their font styles untouched', () => {
        doc.body.style.fontFamily = 'sans-serif';
        setPage();
        service.apply('en', null);
        expect(fontLink()).toBeNull();
        expect(doc.head.querySelector('link[rel="preconnect"]')).toBeNull();
        expect(doc.body.style.fontFamily).toBe('sans-serif');
    });

    it('emits one idempotent stylesheet on an SSR-compatible document', () => {
        expect(doc.defaultView).toBeNull();
        setPage(enUrl);
        service.apply('en', null);
        const link = fontLink();
        expect(link?.getAttribute('href')).toBe(enUrl);
        expect(link?.getAttribute('rel')).toBe('stylesheet');
        service.apply('en', null);
        expect(fontLink()).toBe(link);
        expect(doc.head.querySelectorAll('link[data-zlp-page-fonts]').length).toBe(1);
    });

    it('loads only the active locale and changes it on a locale switch', () => {
        setPage({ en: enUrl, zh: zhUrl });
        service.apply('en', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        service.apply('zh-CN', null);
        expect(fontLink()?.getAttribute('href')).toBe(zhUrl);
        expect(doc.head.querySelectorAll('link[data-zlp-page-fonts]').length).toBe(1);
    });

    it('does not rewrite stylesheet attributes when the selected font is unchanged', () => {
        setPage(enUrl);
        service.apply('en', null);
        const observer = new MutationObserver(() => undefined);
        observer.observe(fontLink()!, { attributes: true });
        service.apply('en', null);
        const attributes = observer.takeRecords().map((record) => record.attributeName);
        observer.disconnect();
        expect(attributes).not.toContain('href');
        expect(attributes).not.toContain('rel');
    });

    it('normalizes accepted regional locale keys before falling back to the base language', () => {
        setPage({ 'en-us': enUrl, en: zhUrl, fallback: zhUrl });
        service.apply('en-US', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        setPage({ 'zh-hans': zhUrl, zh: enUrl, fallback: enUrl });
        service.apply('zh-Hans', null);
        expect(fontLink()?.getAttribute('href')).toBe(zhUrl);
    });

    it('keeps canonical keys authoritative when a differently cased duplicate exists', () => {
        setPage({ 'en-us': zhUrl, 'en-US': enUrl });
        service.apply('en-us', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        setPage({ 'zh-hans': enUrl, 'zh-Hans': zhUrl });
        service.apply('zh-hans', null);
        expect(fontLink()?.getAttribute('href')).toBe(zhUrl);
    });

    it('waits for the final language when a new page is still bootstrapping', () => {
        setPage(enUrl);
        service.apply('en', null);
        setPage({ en: enUrl, zh: zhUrl });
        store.setStage('i18n');
        service.apply('zh', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        store.setStage('done');
        service.apply('zh', null);
        expect(fontLink()?.getAttribute('href')).toBe(zhUrl);
    });

    it('does not borrow another locale font unless an explicit fallback exists', () => {
        setPage({ zh: zhUrl });
        service.apply('en', null);
        expect(fontLink()).toBeNull();
        setPage({ zh: zhUrl, fallback: enUrl });
        service.apply('en', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
    });

    it('preserves the server font during initial hydration and pending page bootstrap', () => {
        const serverLink = doc.createElement('link');
        serverLink.setAttribute('rel', 'stylesheet');
        serverLink.setAttribute('data-zlp-page-fonts', 'true');
        serverLink.setAttribute('href', enUrl);
        doc.head.appendChild(serverLink);
        service.apply('en', null);
        expect(fontLink()).toBe(serverLink);
        store.setStage('page-config');
        service.apply('en', null);
        expect(fontLink()).toBe(serverLink);
        setPage(enUrl);
        service.apply('en', null);
        expect(fontLink()).toBe(serverLink);
    });

    it('removes only the owned font link after navigation resolves to a page without fonts', () => {
        const unrelated = doc.createElement('link');
        unrelated.setAttribute('rel', 'stylesheet');
        unrelated.setAttribute('href', '/existing.css');
        doc.head.appendChild(unrelated);
        setPage(enUrl);
        service.apply('en', null);
        store.resetPagePayloads();
        store.setStage('page-config');
        service.apply('en', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        setPage();
        service.apply('en', null);
        expect(fontLink()).toBeNull();
        expect(unrelated.parentElement).toBe(doc.head);
    });

    it('clears managed fonts on an explicit reset or failed bootstrap', () => {
        setPage(enUrl);
        service.apply('en', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        store.resetPagePayloads();
        service.apply('en', null);
        expect(fontLink()).toBeNull();
        setPage(enUrl);
        service.apply('en', null);
        store.setStage('error');
        service.apply('en', null);
        expect(fontLink()).toBeNull();
    });

    it('fails closed if unsafe font configuration bypasses payload validation', () => {
        setPage(enUrl);
        service.apply('en', null);
        expect(fontLink()?.getAttribute('href')).toBe(enUrl);
        setPage('https://evil.example/style.css');
        service.apply('en', null);
        expect(fontLink()).toBeNull();
        expect(doc.head.querySelector('script')).toBeNull();
    });

    it('does not borrow another locale when an invalid empty entry bypasses validation', () => {
        setPage({ en: '', zh: zhUrl });
        service.apply('en', null);
        expect(fontLink()).toBeNull();
    });
});

describe('SeoMetadataService', () => {
    let service: SeoMetadataService;
    let title: jasmine.SpyObj<Title>;
    let meta: jasmine.SpyObj<Meta>;
    let variables: VariableStoreService;

    beforeEach(() => {
        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: document },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoolandingpage.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => null,
                        appName: () => 'Zoo Landing Page',
                        appDescription: () => 'Draft-driven landing pages.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        variables = TestBed.inject(VariableStoreService);
    });

    it('uses page identity as the fallback site metadata instead of shell defaults', () => {
        service.apply('es', null);

        expect(title.setTitle).toHaveBeenCalledWith('Zoo Landing Page');
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'description', content: 'Draft-driven landing pages.' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:site_name', content: 'Zoo Landing Page' });
    });

    it('keeps one owner canonical for a shared article and restores owned route metadata on navigation', () => {
        TestBed.resetTestingModule();
        const domain = 'zooberiahsystems.com';
        const owner = 'zoositioweb.com.mx';
        const path = '/blog/web/shared-copy';
        const ownerPath = '/blog/web/source-slug';
        const canonical = `https://${ owner }${ ownerPath }`;
        const location = { origin: 'https://test.zoolandingpage.com.mx', pathname: path, search: '' };
        const doc = document.implementation.createHTMLDocument('shared article');
        Object.defineProperty(doc, 'defaultView', { value: { location } });
        doc.head.insertAdjacentHTML('beforeend', `
            <link rel="canonical" href="${ canonical }">
            <link rel="canonical" href="https://${ domain }${ path }">
            <meta name="robots" content="noindex,follow">
        `);
        TestBed.configureTestingModule({ providers: [
            { provide: DOCUMENT, useValue: doc },
            { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain }) } },
            { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
            { provide: RuntimeConfigService, useValue: {
                seoDefaults: () => ({
                    canonicalOrigin: `https://${ domain }`, enforceCanonicalHost: true, robots: 'index,follow',
                }),
                appName: () => 'ZooBeriah Systems',
                appDescription: () => '',
            } },
        ] });
        TestBed.inject(ConfigStoreService).setSiteConfig({
            version: 1,
            domain,
            routes: [],
            site: {} as TDraftSiteConfigPayload['site'],
            runtime: { contentHubs: [{
                hubId: 'zoosite-main',
                routeBasePath: '/blog',
                listPath: '/blog',
                articlePathPattern: '/blog/:categorySlug/:articleSlug',
                ownerDraftDomain: owner,
                source: 'authorized',
                canonicalMode: 'noindex-shared',
                locales: ['es'],
                defaultLocale: 'es',
                publicArticles: [{
                    articleId: 'shared',
                    locale: 'es',
                    status: 'published',
                    title: 'Shared article',
                    publishedAt: '2026-11-13T12:00:00Z',
                    path,
                    canonicalPath: ownerPath,
                    robots: 'index,follow',
                }],
            }] },
        });
        service = TestBed.inject(SeoMetadataService);

        service.apply('es', { canonical, robots: 'index,follow' });

        const canonicals = () => Array.from(doc.head.querySelectorAll('link[rel="canonical"]'), link => link.getAttribute('href'));
        const robots = () => doc.head.querySelector('meta[name="robots"]')?.getAttribute('content');
        expect(canonicals()).toEqual([canonical]);
        expect(robots()).toBe('noindex,follow');

        const store = TestBed.inject(ConfigStoreService);
        const current = store.siteConfig()!;
        const hub = current.runtime!.contentHubs![0];
        const article = (hub.publicArticles as readonly { articleId: string }[])[0];
        store.setSiteConfig({
            ...current, runtime: { ...current.runtime, contentHubs: [{
                ...hub, publicArticles: [{ ...article, locale: 'es', status: 'published', title: 'Shared article',
                    path, publishedAt: '2026-11-13T12:00:00Z', primarySite: domain, robots: 'index,follow' }],
            }] },
        });
        const primaryCanonical = `https://${ domain }${ path }`;
        service.apply('es', { canonical, robots: 'index,follow' });
        expect(canonicals()).toEqual([primaryCanonical]);
        expect(robots()).toBe('index,follow');
        service.apply('es', { canonical, robots: 'noindex,nofollow' });
        expect(robots()).toBe('noindex,nofollow');

        location.pathname = '/blog/web/own-article';
        service.apply('es', { canonical: `https://${ domain }${ location.pathname }`, robots: 'index,follow' });

        expect(canonicals()).toEqual([`https://${ domain }${ location.pathname }`]);
        expect(robots()).toBe('index,follow');
    });

    it('removes the canonical link only while the page explicitly suppresses it', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);
        const baseDoc = document.implementation.createHTMLDocument('seo');
        const existingCanonical = baseDoc.createElement('link');
        existingCanonical.setAttribute('rel', 'canonical');
        existingCanonical.setAttribute('href', 'https://example.com/stale');
        baseDoc.head.appendChild(existingCanonical);
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://example.com',
                    pathname: '/the-journal/an-observed-form',
                    search: '',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain: 'example.com' }) } },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({ canonicalOrigin: 'https://example.com' }),
                        appName: () => 'Example',
                        appDescription: () => '',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('en', { canonicalMode: 'none' });
        expect(seoDoc.head.querySelector('link[rel="canonical"]')).toBeNull();

        service.apply('en', null);
        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://example.com/the-journal/an-observed-form');
    });

    it('uses site-config seo defaults for shared metadata fallbacks', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: document },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'example.com' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Example Site',
                            title: 'Example Site',
                            description: 'Shared site description.',
                            canonicalOrigin: 'https://example.com',
                            defaultImage: 'https://example.com/og-default.png',
                            openGraph: { type: 'website', site_name: 'Example Site' },
                            twitter: { card: 'summary' },
                        }),
                        appName: () => 'Ignored App Name',
                        appDescription: () => 'Ignored app description.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('en', null);

        expect(title.setTitle).toHaveBeenCalledWith('Example Site');
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'description', content: 'Shared site description.' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image', content: 'https://example.com/og-default.png' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:type', content: 'image/png' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:alt', content: 'Example Site' });
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'twitter:card', content: 'summary' });
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'twitter:image:alt', content: 'Example Site' });
    });

    it('emits absolute share image metadata with dimensions and alt text', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://zoositioweb.com.mx',
                    pathname: '/',
                    search: '',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoositioweb.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Zoo Sitio Web',
                            title: 'Zoo Sitio Web',
                            canonicalOrigin: 'https://zoositioweb.com.mx',
                            defaultImage: '/shared/default-card.jpg',
                            openGraph: {
                                'image:width': '1200',
                                'image:height': '630',
                                'image:alt': 'Zoo Sitio Web wordmark',
                            },
                        }),
                        appName: () => 'Zoo Sitio Web',
                        appDescription: () => 'Sitios web medibles.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', {
            title: 'Sitios web profesionales',
            openGraph: {
                image: '/share-card.jpg',
            },
        } as never);

        expect(meta.updateTag).toHaveBeenCalledWith({
            property: 'og:image',
            content: 'https://zoositioweb.com.mx/share-card.jpg',
        });
        expect(meta.updateTag).toHaveBeenCalledWith({
            property: 'og:image:secure_url',
            content: 'https://zoositioweb.com.mx/share-card.jpg',
        });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:type', content: 'image/jpeg' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:width', content: '1200' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:height', content: '630' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:alt', content: 'Zoo Sitio Web wordmark' });
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'twitter:image:alt', content: 'Zoo Sitio Web wordmark' });
    });

    it('syncs draft-configured browser icons into the document head', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const staleAngularIcon = baseDoc.createElement('link');
        staleAngularIcon.setAttribute('rel', 'alternate icon');
        staleAngularIcon.setAttribute('href', '/favicon.ico');
        baseDoc.head.appendChild(staleAngularIcon);
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://zoositioweb.com.mx',
                    pathname: '/',
                    search: '',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoositioweb.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'zoositioweb',
                            canonicalOrigin: 'https://zoositioweb.com.mx',
                        }),
                        browserIcons: () => ({
                            favicon: 'https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/favicon.svg',
                            appleTouchIcon: 'https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/apple-touch-icon.png',
                            maskIcon: 'https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/mask-icon.svg',
                            themeColor: '#128c7e',
                        }),
                        appName: () => 'zoositioweb',
                        appDescription: () => 'Sitios web medibles.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', null);

        expect(seoDoc.head.querySelector('link[rel="icon"]')?.getAttribute('href'))
            .toBe('https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/favicon.svg');
        expect(seoDoc.head.querySelector('link[rel="icon"]')?.getAttribute('type')).toBe('image/svg+xml');
        expect(seoDoc.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'))
            .toBe('https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/apple-touch-icon.png');
        expect(seoDoc.head.querySelector('link[rel="mask-icon"]')?.getAttribute('href'))
            .toBe('https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/mask-icon.svg');
        expect(seoDoc.head.querySelector('link[rel="mask-icon"]')?.getAttribute('color')).toBe('#128c7e');
        expect(seoDoc.head.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#128c7e');
        expect(seoDoc.head.querySelector('link[rel="alternate icon"]')).toBeNull();
        expect(Array.from(seoDoc.head.querySelectorAll('link[rel]')).filter(link => (
            (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes('icon')
        )).length).toBe(1);
    });

    it('falls back to the default Zoolandingpage browser icon when the draft omits icon config', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://example.com',
                    pathname: '/',
                    search: '',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'example.com' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Example',
                            canonicalOrigin: 'https://example.com',
                        }),
                        browserIcons: () => null,
                        appName: () => 'Example',
                        appDescription: () => 'Example draft.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', null);

        expect(seoDoc.head.querySelector('link[rel="icon"]')?.getAttribute('href'))
            .toBe('/assets/brand/zoolandingpage-default-favicon.svg');
    });

    it('uses the default logo social card when a draft omits share images', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://example.com',
                    pathname: '/',
                    search: '',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'example.com' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Example',
                            canonicalOrigin: 'https://example.com',
                        }),
                        browserIcons: () => ({
                            favicon: 'https://assets.zoolandingpage.com.mx/example.com/shared/brand/favicon.svg',
                        }),
                        appName: () => 'Example',
                        appDescription: () => 'Example draft.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', null);

        const defaultSocialCard = 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/seo-images/zoolandingpage-zoositioweb-default-logo-card.jpg';
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image', content: defaultSocialCard });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:secure_url', content: defaultSocialCard });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:type', content: 'image/jpeg' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:width', content: '1200' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:image:height', content: '630' });
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'twitter:image', content: defaultSocialCard });
    });

    it('resolves localized seo values using the active language', () => {
        service.apply('en', {
            title: { es: 'Titulo ES', en: 'Title EN' },
            description: { es: 'Descripcion ES', en: 'Description EN' },
            openGraph: {
                title: { es: 'OG ES', en: 'OG EN' },
                description: { es: 'OG Desc ES', en: 'OG Desc EN' },
            },
            twitter: {
                title: { es: 'TW ES', en: 'TW EN' },
            },
        });

        expect(title.setTitle).toHaveBeenCalledWith('Title EN');
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'description', content: 'Description EN' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:title', content: 'OG EN' });
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:description', content: 'OG Desc EN' });
        expect(meta.updateTag).toHaveBeenCalledWith({ name: 'twitter:title', content: 'TW EN' });
    });

    it('emits localized keywords and robots tags from page seo payload', () => {
        service.apply('en', {
            title: 'Title EN',
            description: 'Description EN',
            canonical: 'https://zoolandingpage.com.mx/',
            keywords: {
                es: ['landing page', 'seo tecnico'],
                en: ['landing page', 'technical seo', 'ai search'],
            },
            robots: {
                es: 'index,follow',
                en: 'index,follow,max-image-preview:large',
            },
        } as never);

        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'keywords',
            content: 'landing page, technical seo, ai search',
        });
        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'robots',
            content: 'index,follow,max-image-preview:large',
        });
    });

    it('keeps content hub tag filter routes noindex with their own clean canonical after hydration', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://zoositioweb.com.mx',
                    pathname: '/blog/tag/seo',
                    search: '?draftDomain=zoositioweb.com.mx&lang=es',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoositioweb.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'zoositioweb',
                            canonicalOrigin: 'https://zoositioweb.com.mx',
                            enforceCanonicalHost: true,
                            robots: 'index,follow,max-image-preview:large',
                        }),
                        appName: () => 'zoositioweb',
                        appDescription: () => 'Sitios web medibles.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', {
            title: 'Categoría web',
            description: 'Filtro de blog.',
            canonical: 'https://zoositioweb.com.mx/blog/web',
            robots: 'index,follow',
        } as never);

        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'robots',
            content: 'noindex,nofollow',
        });
        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/blog/tag/seo');
    });

    it('falls back to site-config keywords and robots when the page omits them', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag']);

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: document },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'example.com' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Example Site',
                            title: 'Example Site',
                            description: 'Shared site description.',
                            canonicalOrigin: 'https://example.com',
                            keywords: ['seo', 'chatgpt search', 'bing copilot'],
                            robots: 'index,follow,max-snippet:-1,max-image-preview:large',
                        }),
                        appName: () => 'Ignored App Name',
                        appDescription: () => 'Ignored app description.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('en', {
            title: 'Example Page',
            description: 'Example page description.',
            canonical: 'https://example.com/',
        } as never);

        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'keywords',
            content: 'seo, chatgpt search, bing copilot',
        });
        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'robots',
            content: 'index,follow,max-snippet:-1,max-image-preview:large',
        });
    });

    it('uses the canonical page url as the fallback og:url when no page openGraph url is provided', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'http://example.zoolandingpage.com.mx',
                    pathname: '/',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'example.zoolandingpage.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            canonicalOrigin: 'https://example.zoolandingpage.com.mx',
                        }),
                        appName: () => 'Example Site',
                        appDescription: () => 'Example site',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', {
            title: 'Example Site | Home',
            description: 'More strategy, less improvisation.',
            canonical: 'https://example.zoolandingpage.com.mx/home',
        } as never);

        expect(meta.updateTag).toHaveBeenCalledWith({
            property: 'og:url',
            content: 'https://example.zoolandingpage.com.mx/home',
        });
    });

    it('resolves draft metadata templates from runtime variables and query params', () => {
        variables.setRuntimeValue('remote.pokemon.selected', {
            items: [{
                name: 'charizard',
                image: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/6.png',
                primaryTypeLabel: 'Fire',
            }],
        });

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://pokeapi-demo.zoolandingpage.com.mx',
                    pathname: '/pokemon',
                    search: '?name=charizard',
                },
            },
        } as unknown as Document;

        TestBed.resetTestingModule();
        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                VariableStoreService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'pokeapi-demo.zoolandingpage.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'PokeAPI Runtime Demo',
                            canonicalOrigin: 'https://pokeapi-demo.zoolandingpage.com.mx',
                            defaultImage: 'https://pokeapi-demo.zoolandingpage.com.mx/default.png',
                        }),
                        appName: () => 'PokeAPI Runtime Demo',
                        appDescription: () => 'Runtime demo',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        variables = TestBed.inject(VariableStoreService);
        variables.setRuntimeValue('remote.pokemon.selected', {
            items: [{
                name: 'charizard',
                image: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/6.png',
                primaryTypeLabel: 'Fire',
            }],
        });

        service.apply('es', {
            title: '{{var:remote.pokemon.selected.items.0.name|titleCase}} | Zoolandingpage',
            description: 'Ficha de {{var:remote.pokemon.selected.items.0.name|titleCase}} tipo {{var:remote.pokemon.selected.items.0.primaryTypeLabel}}.',
            canonical: 'https://pokeapi-demo.zoolandingpage.com.mx/pokemon?name={{query:name|uriComponent}}',
            openGraph: {
                image: '{{var:remote.pokemon.selected.items.0.image}}',
            },
        } as never);

        expect(title.setTitle).toHaveBeenCalledWith('Charizard | Zoolandingpage');
        expect(meta.updateTag).toHaveBeenCalledWith({
            name: 'description',
            content: 'Ficha de Charizard tipo Fire.',
        });
        expect(meta.updateTag).toHaveBeenCalledWith({
            property: 'og:image',
            content: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/6.png',
        });
        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://pokeapi-demo.zoolandingpage.com.mx/pokemon?name=charizard');
    });

    it('reconciles SSR hreflang links idempotently for an ordinary three-language route', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        for (const [language, href] of [
            ['es', 'https://zoositioweb.com.mx/contacto?ref=keep&lang=es'],
            ['en', 'https://zoositioweb.com.mx/contacto?ref=keep&lang=en'],
            ['zh', 'https://zoositioweb.com.mx/contacto?ref=keep&lang=zh'],
            ['x-default', 'https://zoositioweb.com.mx/contacto?ref=keep&lang=es'],
        ] as const) {
            const link = baseDoc.createElement('link');
            link.setAttribute('rel', 'alternate');
            link.setAttribute('hreflang', language);
            link.setAttribute('href', href);
            baseDoc.head.appendChild(link);
        }
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://zoositioweb.com.mx',
                    pathname: '/contacto',
                    search: '?gclid=test&utm_source=google&utm_campaign=spring&ref=keep',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                VariableStoreService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'zoositioweb.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Zoosite',
                            canonicalOrigin: 'https://zoositioweb.com.mx',
                        }),
                        appName: () => 'Zoosite',
                        appDescription: () => 'Sitios web medibles.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        variables = TestBed.inject(VariableStoreService);
        variables.setPayload(null, {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                appIdentity: { identifier: 'zoosite', name: 'Zoosite' },
                theme: { palettes: {} },
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es', 'en', 'zh'],
                },
            },
        } as never);

        service.apply('es', {
            title: 'Contacto',
            description: 'Contacto por WhatsApp.',
            canonical: 'https://zoositioweb.com.mx/contacto?gclid=test&utm_source=google&ref=keep',
        } as never);
        service.apply('es', {
            title: 'Contacto',
            description: 'Contacto por WhatsApp.',
            canonical: 'https://zoositioweb.com.mx/contacto?gclid=test&utm_source=google&ref=keep',
        } as never);

        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/contacto?ref=keep');
        expect(seoDoc.head.querySelectorAll('link[rel="alternate"][hreflang]').length).toBe(4);
        for (const language of ['es', 'en', 'zh', 'x-default']) {
            expect(seoDoc.head.querySelectorAll(`link[rel="alternate"][hreflang="${language}"]`).length)
                .withContext(language)
                .toBe(1);
        }
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="es"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/contacto?ref=keep&lang=es');
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="en"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/contacto?ref=keep&lang=en');
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="zh"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/contacto?ref=keep&lang=zh');
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="x-default"]')?.getAttribute('href'))
            .toBe('https://zoositioweb.com.mx/contacto?ref=keep&lang=es');

        service.apply('en', { canonical: {
            es: 'https://zoositioweb.com.mx/contacto?utm_source=example',
            en: 'https://zoositioweb.com.mx/contacto?lang=en',
        } });
        expect(Array.from(seoDoc.head.querySelectorAll('link[hreflang]'), link => link.getAttribute('href'))).toEqual([
            'https://zoositioweb.com.mx/contacto', 'https://zoositioweb.com.mx/contacto?lang=en',
            'https://zoositioweb.com.mx/contacto?lang=zh', 'https://zoositioweb.com.mx/contacto',
        ]);
    });

    it('emits exact fixed-language sibling paths for a trailing-slash pathname despite a conflicting query language', () => {
        TestBed.resetTestingModule();
        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);
        const baseDoc = document.implementation.createHTMLDocument('fixed-route-seo');
        for (const [language, href] of [
            ['en', 'https://grupoastralegal.com/soft-landing-china/eng'],
            ['zh', 'https://grupoastralegal.com/soft-landing-china/zh'],
            ['x-default', 'https://grupoastralegal.com/soft-landing-china/eng'],
        ] as const) {
            const link = baseDoc.createElement('link');
            link.setAttribute('rel', 'alternate');
            link.setAttribute('hreflang', language);
            link.setAttribute('href', href);
            baseDoc.head.appendChild(link);
        }
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://grupoastralegal.com',
                    pathname: '/soft-landing-china/zh/',
                    search: '?lang=en',
                },
            },
        } as unknown as Document;
        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                VariableStoreService,
                ConfigStoreService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain: 'grupoastralegal.com' }) } },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({ canonicalOrigin: 'https://grupoastralegal.com', siteName: 'Astra Legal' }),
                        appName: () => 'Astra Legal',
                        appDescription: () => '',
                    },
                },
            ],
        });
        const siteConfig = {
            version: 1,
            domain: 'grupoastralegal.com',
            routes: [
                { path: '/soft-landing-china/eng', pageId: 'soft-landing-china', language: 'en' },
                { path: '/soft-landing-china/zh', pageId: 'soft-landing-china', language: 'zh' },
            ],
            site: {
                appIdentity: { identifier: 'astra', name: 'Astra Legal' },
                theme: { palettes: {} },
                i18n: { defaultLanguage: 'es', supportedLanguages: ['es', 'en', 'zh'] },
            },
        } as never;
        TestBed.inject(ConfigStoreService).setSiteConfig(siteConfig);
        TestBed.inject(VariableStoreService).setPayload(null, siteConfig);
        service = TestBed.inject(SeoMetadataService);

        service.apply('zh', {
            canonical: {
                es: 'https://grupoastralegal.com/soft-landing-china/eng',
                en: 'https://grupoastralegal.com/soft-landing-china/eng',
                zh: 'https://grupoastralegal.com/soft-landing-china/zh',
            },
        });
        service.apply('zh', {
            canonical: {
                es: 'https://grupoastralegal.com/soft-landing-china/eng',
                en: 'https://grupoastralegal.com/soft-landing-china/eng',
                zh: 'https://grupoastralegal.com/soft-landing-china/zh',
            },
        });

        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://grupoastralegal.com/soft-landing-china/zh');
        expect(seoDoc.head.querySelectorAll('link[rel="alternate"][hreflang]').length).toBe(3);
        for (const language of ['en', 'zh', 'x-default']) {
            expect(seoDoc.head.querySelectorAll(`link[rel="alternate"][hreflang="${language}"]`).length)
                .withContext(language)
                .toBe(1);
        }
        expect(meta.updateTag).toHaveBeenCalledWith({
            property: 'og:url',
            content: 'https://grupoastralegal.com/soft-landing-china/zh',
        });
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="en"]')?.getAttribute('href'))
            .toBe('https://grupoastralegal.com/soft-landing-china/eng');
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="zh"]')?.getAttribute('href'))
            .toBe('https://grupoastralegal.com/soft-landing-china/zh');
        expect(seoDoc.head.querySelector('link[rel="alternate"][hreflang="x-default"]')?.getAttribute('href'))
            .toBe('https://grupoastralegal.com/soft-landing-china/eng');

        const store = TestBed.inject(ConfigStoreService);
        const config = store.siteConfig()!;
        store.setSiteConfig({ ...config, routes: config.routes.slice(1) });
        service.apply('zh', { canonical: { zh: 'https://grupoastralegal.com/soft-landing-china/zh' } });
        expect(Array.from(seoDoc.head.querySelectorAll('link[hreflang]'), link => link.getAttribute('hreflang')))
            .toEqual(['zh', 'x-default']);
    });

    it('replaces unknown-path SSR alternates with one coherent canonical 404 set', () => {
        TestBed.resetTestingModule();
        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);
        const baseDoc = document.implementation.createHTMLDocument('unknown-route-seo');
        for (const language of ['es', 'en', 'zh', 'x-default']) {
            const link = baseDoc.createElement('link');
            link.setAttribute('rel', 'alternate');
            link.setAttribute('hreflang', language);
            link.setAttribute('href', `https://grupoastralegal.com/ruta-que-no-existe?lang=${language === 'x-default' ? 'es' : language}`);
            baseDoc.head.appendChild(link);
        }
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://grupoastralegal.com',
                    pathname: '/ruta-que-no-existe',
                    search: '?lang=zh',
                },
            },
        } as unknown as Document;
        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                VariableStoreService,
                ConfigStoreService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain: 'grupoastralegal.com' }) } },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({ canonicalOrigin: 'https://grupoastralegal.com', siteName: 'Astra Legal' }),
                        appName: () => 'Astra Legal',
                        appDescription: () => '',
                    },
                },
            ],
        });
        const siteConfig = {
            version: 1,
            domain: 'grupoastralegal.com',
            routes: [{ path: '/404', pageId: 'not-found' }],
            site: {
                appIdentity: { identifier: 'astra', name: 'Astra Legal' },
                theme: { palettes: {} },
                i18n: { defaultLanguage: 'es', supportedLanguages: ['es', 'en', 'zh'] },
            },
        } as never;
        TestBed.inject(ConfigStoreService).setSiteConfig(siteConfig);
        TestBed.inject(VariableStoreService).setPayload(null, siteConfig);
        service = TestBed.inject(SeoMetadataService);

        service.apply('es', { canonical: 'https://grupoastralegal.com/404' });
        service.apply('es', { canonical: 'https://grupoastralegal.com/404' });

        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://grupoastralegal.com/404');
        const alternates = Array.from(seoDoc.head.querySelectorAll('link[rel="alternate"][hreflang]'));
        expect(alternates.length).toBe(4);
        expect(alternates.map((link) => link.getAttribute('hreflang'))).toEqual(['es', 'en', 'zh', 'x-default']);
        expect(alternates.map((link) => link.getAttribute('href'))).toEqual([
            'https://grupoastralegal.com/404?lang=es',
            'https://grupoastralegal.com/404?lang=en',
            'https://grupoastralegal.com/404?lang=zh',
            'https://grupoastralegal.com/404?lang=es',
        ]);
    });

    it('rebases absolute page canonicals to the active canonical host when enforced', () => {
        TestBed.resetTestingModule();

        title = jasmine.createSpyObj<Title>('Title', ['setTitle']);
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);

        const baseDoc = document.implementation.createHTMLDocument('seo');
        const seoDoc = {
            documentElement: baseDoc.documentElement,
            head: baseDoc.head,
            createElement: baseDoc.createElement.bind(baseDoc),
            defaultView: {
                location: {
                    origin: 'https://sitiosweb.zoolandingpage.com.mx',
                    pathname: '/contacto',
                    search: '?gclid=test',
                },
            },
        } as unknown as Document;

        TestBed.configureTestingModule({
            providers: [
                SeoMetadataService,
                VariableStoreService,
                { provide: DOCUMENT, useValue: seoDoc },
                { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
                { provide: Title, useValue: title },
                { provide: Meta, useValue: meta },
                {
                    provide: DomainResolverService,
                    useValue: {
                        resolveDomain: () => ({ domain: 'sitiosweb.zoolandingpage.com.mx' }),
                    },
                },
                {
                    provide: RuntimeConfigService,
                    useValue: {
                        seoDefaults: () => ({
                            siteName: 'Zoosite alias',
                            canonicalOrigin: 'https://sitiosweb.zoolandingpage.com.mx',
                            enforceCanonicalHost: true,
                        }),
                        appName: () => 'Zoosite alias',
                        appDescription: () => 'Sitios web medibles.',
                    },
                },
            ],
        });

        service = TestBed.inject(SeoMetadataService);
        service.apply('es', {
            title: 'Contacto',
            description: 'Contacto por WhatsApp.',
            canonical: 'https://zoositioweb.com.mx/contacto?utm_source=google&ref=keep',
        } as never);

        expect(seoDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'))
            .toBe('https://sitiosweb.zoolandingpage.com.mx/contacto?ref=keep');
    });
});


describe('SeoMetadataService opt-in pagination canonical', () => {
    const origin = 'https://example.com';
    const paginationCanonical = {
        pageParam: 'pagina', pageSizeParam: 'porPagina', defaultPageSize: 6,
        collectionPath: 'contentHub.publicArticles.items',
    };
    let service: SeoMetadataService;
    let variables: VariableStoreService;
    let meta: jasmine.SpyObj<Meta>;
    let doc: Document;
    let location: { origin: string; pathname: string; search: string };

    function setup(search = '', options: { path?: string; count?: number; requestUrl?: string } = {}): void {
        location = { origin, pathname: options.path ?? '/blog', search };
        const base = document.implementation.createHTMLDocument('pagination SEO');
        doc = { documentElement: base.documentElement, head: base.head,
            createElement: base.createElement.bind(base), defaultView: { location } } as unknown as Document;
        meta = jasmine.createSpyObj<Meta>('Meta', ['updateTag', 'removeTag']);
        TestBed.configureTestingModule({ providers: [SeoMetadataService, VariableStoreService,
            { provide: DOCUMENT, useValue: doc },
            { provide: Meta, useValue: meta },
            { provide: Title, useValue: jasmine.createSpyObj<Title>('Title', ['setTitle']) },
            { provide: DomainResolverService, useValue: { resolveDomain: () => ({ domain: 'example.com' }) } },
            { provide: ProtectedOriginService, useValue: { assetUrl: (value: string) => value } },
            { provide: RuntimeConfigService, useValue: {
                seoDefaults: () => ({ canonicalOrigin: origin, enforceCanonicalHost: true }),
                appName: () => 'Example', appDescription: () => '',
            } },
            { provide: REQUEST, useValue: options.requestUrl ? new Request(options.requestUrl) : null },
        ] });
        variables = TestBed.inject(VariableStoreService);
        variables.setPayload({ version: 1, domain: 'example.com', pageId: 'blog',
            variables: { contentHub: { publicArticles: { items: Array.from({ length: options.count ?? 31 }, (_, id) => ({ id })) } } } });
        service = TestBed.inject(SeoMetadataService);
    }
    function apply(extra: Record<string, unknown> = {}): void {
        service.apply('es', { canonical: origin + location.pathname,
            paginationCanonical, ...extra } as unknown as TSeoPayload);
    }
    function expectUrls(expected: string): void {
        expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(expected);
        expect(meta.updateTag.calls.allArgs().filter(([tag]) => tag.property === 'og:url').at(-1)?.[0].content).toBe(expected);
    }

    for (const [query, expected] of [
        ['', ''], ['?pagina=1&porPagina=6', ''], ['?pagina=2', '?pagina=2'],
        ['?pagina=6', '?pagina=6'], ['?pagina=999', '?pagina=6'],
        ['?pagina=2&porPagina=12', '?pagina=2&porPagina=12'], ['?porPagina=12', '?porPagina=12'],
        ['?pagina=999&porPagina=12', '?pagina=3&porPagina=12'],
        ['?pagina=2&porPagina=100', '?porPagina=100'],
        ['?pagina=&porPagina=', ''], ['?pagina=-2&porPagina=-12', ''],
        ['?pagina=no&porPagina=no', ''], ['?pagina=Infinity&porPagina=0', ''],
        ['?pagina=2.9&porPagina=6.9', '?pagina=2'], ['?pagina=0.5&porPagina=0.5', ''],
    ]) {
        it(`normalizes and bounds ${query || 'the base page'} from the unfiltered collection`, () => {
            setup(query); apply(); expectUrls(origin + '/blog' + expected);
        });
    }
    it('allows only the two normalized pagination keys even with filters, campaign and private query data', () => {
        setup('?pagina=6&porPagina=6&q=unmatched&tema=absent&orden=titulo&utm_source=ads&email=private%40example.com&phone=123#articulos');
        apply({ openGraph: { url: origin + '/blog?utm_source=stale' } });
        expectUrls(origin + '/blog?pagina=6');
    });
    it('uses the supplied category collection and preserves its canonical path', () => {
        setup('?pagina=999', { path: '/blog/web' });
        variables.setRuntimeValue('category.publicItems', Array.from({ length: 7 }, (_, id) => ({ id })));
        apply({ paginationCanonical: { ...paginationCanonical, collectionPath: 'category.publicItems' } });
        expectUrls(origin + '/blog/web?pagina=2');
    });
    it('uses page one for an empty or missing collection and preserves a nondefault page size', () => {
        setup('?pagina=999&porPagina=12', { count: 0 }); apply(); expectUrls(origin + '/blog?porPagina=12');
        apply({ paginationCanonical: { ...paginationCanonical, collectionPath: 'missing.items' } });
        expectUrls(origin + '/blog?porPagina=12');
    });
    it('reads SSR REQUEST query before an unrelated browser location query', () => {
        setup('?pagina=1', { requestUrl: 'https://localhost/blog?pagina=3&porPagina=12&utm_campaign=ads' });
        apply(); expectUrls(origin + '/blog?pagina=3&porPagina=12');
    });
    it('updates both URLs when the browser query changes and then returns to the base page', () => {
        setup('?pagina=2'); apply(); expectUrls(origin + '/blog?pagina=2');
        location.search = '?pagina=1&porPagina=6'; apply(); expectUrls(origin + '/blog');
    });
    it('leaves pages without the opt-in unchanged, including their explicit Open Graph URL', () => {
        setup('?pagina=2&porPagina=12');
        service.apply('es', { canonical: origin + '/blog', openGraph: { url: origin + '/existing-social-url' } });
        expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(origin + '/blog');
        expect(meta.updateTag).toHaveBeenCalledWith({ property: 'og:url', content: origin + '/existing-social-url' });
    });

    it('honors the declared invalid-size fallback in the real loop and metadata together', () => {
        setup('?pagina=2&porPagina=abc');
        const items = variables.getArray('contentHub.publicArticles.items');
        for (const size of ['abc', '0.5', '-2', '0']) {
            location.search = '?pagina=2&porPagina=' + size;
            const rendered = resolveLoopCollectionViewItems(items, { pagination: {
                page: { source: 'queryParam', key: 'pagina' },
                pageSize: { source: 'queryParam', key: 'porPagina', fallback: 6 },
            } }, { sourceComponents: [], warnOnMissingSource: true, getVariable: () => undefined, getI18n: () => undefined,
                getCurrentLanguage: () => 'es', resolveI18nKey: () => undefined,
                getQueryParam: key => new URLSearchParams(location.search).get(key) ?? undefined });
            expect(rendered).withContext(size).toEqual(items.slice(6, 12));
            apply(); expectUrls(origin + '/blog?pagina=2');
        }
    });
    it('applies the existing sanitizer to configured campaign or private pagination keys', () => {
        setup('?phone=525512345678&utm_source=123');
        for (const pageSizeParam of ['phone', 'utm_source']) {
            apply({ paginationCanonical: { ...paginationCanonical, pageSizeParam } });
            expectUrls(origin + '/blog');
        }
    });

    it('continues to honor explicit canonical suppression', () => {
        setup('?pagina=2'); apply({ canonicalMode: 'none' });
        expect(doc.head.querySelector('link[rel="canonical"]')).toBeNull();
    });
});
