import type { TComponentPayloadEntry, TComponentsPayload } from '../../types/config-payloads.types';
import {
    isAnalyticsConfigPayload,
    isAngoraCombosPayload,
    isAuthoringDraftPackage,
    isComponentsPayload,
    isDraftSiteConfigPayload,
    isI18nPayload,
    isPageConfigPayload,
    isRuntimeBundlePayload,
    isSeoPayload,
    isStructuredDataPayload,
    isVariablesPayload,
} from './config-payload.validators';

const TEST_DOMAIN = 'preview.example.test';

const createComponentsPayload = (
    components: Record<string, TComponentPayloadEntry>,
    domain = 'zoolandingpage.com.mx',
    pageId = 'default',
): TComponentsPayload => ({
    version: 1,
    pageId,
    domain,
    components: Object.values(components) as TComponentPayloadEntry[],
});

const minimalSiteConfig = () => ({
    appIdentity: {
        identifier: 'pokeapi-demo',
        name: 'PokeAPI Demo',
    },
    theme: {
        palettes: {
            light: {
                bgColor: '#ffffff',
                textColor: '#111111',
                titleColor: '#111111',
                linkColor: '#0d6efd',
                accentColor: '#f4c430',
                secondaryBgColor: '#f7f7f7',
                secondaryTextColor: '#222222',
                secondaryTitleColor: '#111111',
                secondaryLinkColor: '#0d6efd',
                secondaryAccentColor: '#2e8b57',
                successColor: '#2e8b57',
                onSuccessColor: '#ffffff',
                errorColor: '#d7462f',
                onErrorColor: '#ffffff',
                warningColor: '#f4c430',
                onWarningColor: '#111111',
                infoColor: '#2864a8',
                onInfoColor: '#ffffff',
            },
            dark: {
                bgColor: '#10131a',
                textColor: '#f7f7f7',
                titleColor: '#ffffff',
                linkColor: '#9fd3ff',
                accentColor: '#f4c430',
                secondaryBgColor: '#171b24',
                secondaryTextColor: '#e7e7e7',
                secondaryTitleColor: '#ffffff',
                secondaryLinkColor: '#9fd3ff',
                secondaryAccentColor: '#8ee6a8',
                successColor: '#8ee6a8',
                onSuccessColor: '#10131a',
                errorColor: '#ff8a7a',
                onErrorColor: '#10131a',
                warningColor: '#f4c430',
                onWarningColor: '#10131a',
                infoColor: '#9fd3ff',
                onInfoColor: '#10131a',
            },
        },
    },
    i18n: {
        defaultLanguage: 'es',
        supportedLanguages: ['es'],
    },
});

describe('config-payload.validators', () => {
    it('rejects unsafe, chained, duplicate and unregistered opt-in public route redirects', () => {
        const config = (redirects: unknown) => ({
            version: 1, domain: TEST_DOMAIN, defaultPageId: 'home',
            routes: [{ path: '/', pageId: 'home' }, { path: '/sitios-web', pageId: 'web' }],
            site: { ...minimalSiteConfig(), seo: { redirects } },
        });
        expect(isDraftSiteConfigPayload(config([{ from: '/landingpages', to: '/sitios-web', preserveQueryParams: ['q', 'categoria', 'lang'] }]))).toBeTrue();
        for (const invalid of [
            [{ from: '/old', to: 'https://outside.example/' }],
            [{ from: '/old', to: '//outside.example' }],
            [{ from: '/old', to: '/old/' }],
            [{ from: '/old', to: '/missing' }],
            [{ from: '/old', to: '/sitios-web', statusCode: 302 }],
            [{ from: '/old', to: '/sitios-web', preserveQueryParams: ['draftPageId'] }],
            [{ from: '/old', to: '/sitios-web', preserveQueryParams: ['q', 'q'] }],
            [{ from: '/old', to: '/sitios-web' }, { from: '/old/', to: '/sitios-web' }],
            [{ from: '/old', to: '/other' }, { from: '/other', to: '/sitios-web' }],
        ]) expect(isDraftSiteConfigPayload(config(invalid))).withContext(JSON.stringify(invalid)).toBeFalse();
    });
    it('validates optional container language without changing the existing focus and semantic contracts', () => {
        const payload = (config: Record<string, unknown>) => createComponentsPayload({
            main: { id: 'main', type: 'container', config: { tag: 'main', components: [], ...config } },
        });
        for (const config of [
            {}, { lang: 'en', tabindex: -1 }, { lang: 'es-MX', tabindex: 0 }, { lang: '' },
            { lang: 'en', tabindex: 1 }, { lang: 'en', tabindex: -0.5 },
            { lang: 'en', tag: 'figure', ariaLive: 'polite' },
        ]) {
            expect(isComponentsPayload(payload(config))).withContext(JSON.stringify(config)).toBeTrue();
        }
        for (const config of [{ lang: {} }, { lang: 12 }, { tabindex: '0' }, { tabindex: Infinity }]) {
            expect(isComponentsPayload(payload(config))).withContext(JSON.stringify(config)).toBeFalse();
        }
    });

    describe('draft-owned font faces', () => {
        const withFonts = (fonts: unknown) => ({
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'home',
            routes: [{ path: '/', pageId: 'home' }],
            site: { ...minimalSiteConfig(), fonts },
        });
        const face = (overrides: Record<string, unknown> = {}) => ({
            family: 'Editorial Serif',
            src: '/drafts/preview.example.test/assets/fonts/editorial.woff2',
            weight: '400 600',
            style: 'normal',
            ...overrides,
        });

        it('accepts optional, bounded local or public HTTPS WOFF2 descriptors', () => {
            expect(isDraftSiteConfigPayload(withFonts(undefined))).toBeTrue();
            expect(isDraftSiteConfigPayload(withFonts([]))).toBeTrue();
            expect(isDraftSiteConfigPayload(withFonts([
                face(),
                face({ family: 'Editorial Sans', src: 'https://assets.example.test/fonts/sans.woff2', weight: '400' }),
            ]))).toBeTrue();
        });

        it('rejects font URLs that could contain CSS, credentials or non-public transport', () => {
            for (const src of [
                'https://assets.example.test/fonts.css', 'http://assets.example.test/font.woff2',
                '//assets.example.test/font.woff2', 'javascript:font.woff2', 'data:font/woff2;base64,AAAA',
                'https://user:password@assets.example.test/font.woff2',
                '/fonts/font.woff2?token=private', '/fonts/font.woff2#fragment',
                '/fonts/../private/font.woff2', '/fonts/%2e%2e/font.woff2',
                '/fonts/font\\name.woff2', '/fonts/font name.woff2', '/fonts/font.woff2\n',
                '/fonts/font.woff2\");url(\"https://example.test/other.woff2',
            ]) {
                expect(isDraftSiteConfigPayload(withFonts([face({ src })]))).withContext(src).toBeFalse();
            }
        });

        it('rejects malformed faces, CSS descriptors and unbounded or overlapping collections', () => {
            for (const fonts of [
                null, {}, 'Editorial Serif', [null],
                [face({ family: '' })], [face({ family: 'Serif; color: red' })],
                [face({ weight: 'bold' })], [face({ weight: '600 400' })],
                [face({ weight: '0' })], [face({ weight: '1001' })], [face({ weight: 400 })],
                [face({ style: 'url(font)' })], [face({ css: '@import url(other)' })],
                [face(), face()], [face(), face({ weight: '500' })],
                Array.from({ length: 9 }, (_, index) => face({ family: `Family ${index}` })),
            ]) {
                expect(isDraftSiteConfigPayload(withFonts(fonts))).withContext(JSON.stringify(fonts)).toBeFalse();
            }
        });
    });

    const fontUrl = 'https://fonts.googleapis.com/css2?family=Playfair+Display:opsz,wght@5..1200,500;5..1200,600&family=Inter:wght@400;600&display=swap';
    const fontPage = (googleFontsStylesheet: unknown) => ({
        version: 1, domain: TEST_DOMAIN, pageId: 'campaign', rootIds: [], googleFontsStylesheet,
    });

    it('accepts optional Google Fonts CSS2 links and locale-specific links', () => {
        expect(isPageConfigPayload(fontPage(undefined))).toBeTrue();
        expect(isPageConfigPayload(fontPage(fontUrl))).toBeTrue();
        expect(isPageConfigPayload(fontPage({ en: fontUrl, zh: fontUrl, default: fontUrl }))).toBeTrue();
    });

    it('bounds page font locale maps to sixteen entries', () => {
        const entries = Array.from({ length: 17 }, (_, index) => [`a${String.fromCharCode(97 + index)}`, fontUrl]);
        expect(isPageConfigPayload(fontPage(Object.fromEntries(entries.slice(0, 16))))).toBeTrue();
        expect(isPageConfigPayload(fontPage(Object.fromEntries(entries)))).toBeFalse();
    });

    for (const invalid of [
        null, false, 1, [], {}, { en: 1 }, { arbitraryKey: fontUrl },
        fontUrl.replace('https:', 'http:'), fontUrl.replace('fonts.googleapis.com', 'evil.example'),
        fontUrl.replace('fonts.googleapis.com', 'fonts.googleapis.com.evil.example'),
        fontUrl.replace('fonts.googleapis.com', 'user@fonts.googleapis.com'),
        fontUrl.replace('fonts.googleapis.com', 'fonts.googleapis.com:443'),
        fontUrl.replace('/css2?', '/css?'), fontUrl.replace('/css2?', '/other/../css2?'),
        fontUrl.replace('display=swap', 'display=block'), `${fontUrl}&display=swap`,
        fontUrl.replace('display=swap', '%64isplay=swap'), `${fontUrl}&`,
        `${fontUrl}&text=private`, `${fontUrl}#fragment`, `${fontUrl}\n`,
        'https://fonts.googleapis.com/css2?family=&display=swap',
        'https://fonts.googleapis.com/css2?family=+++&display=swap',
        'https://fonts.googleapis.com/css2?family=Inter%0A&display=swap',
        'https://fonts.googleapis.com/css2?display=swap',
        'javascript:alert(1)', 'data:text/css,body{}',
        `https://fonts.googleapis.com/css2?family=${'a'.repeat(4096)}&display=swap`,
    ]) {
        it(`rejects unsafe or malformed page font configuration: ${JSON.stringify(invalid).slice(0, 100)}`, () => {
            expect(isPageConfigPayload(fontPage(invalid))).toBeFalse();
        });
    }

    it('validates page-config payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['landingPage'],
        };
        const invalid = { pageId: 'default' };

        expect(isPageConfigPayload(valid)).toBeTrue();
        expect(isPageConfigPayload(invalid)).toBeFalse();
    });

    it('validates site-config payloads with required site metadata', () => {
        const valid = {
            version: 1,
            domain: 'zoolandingpage.com.mx',
            defaultPageId: 'default',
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
                icons: {
                    favicon: '/assets/brand/zoolandingpage-default-favicon.svg',
                    appleTouchIcon: 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/brand/apple-touch-icon.png',
                    maskIcon: 'https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/brand/mask-icon.svg',
                    themeColor: '#128c7e',
                },
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es', 'en'],
                },
            },
            defaults: {
                ui: {
                    toast: {
                        hostClasses: 'toast-host',
                    },
                },
            },
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
    });

    it('rejects invalid site browser icon configuration', () => {
        const invalid = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                ...minimalSiteConfig(),
                icons: {
                    favicon: 123,
                },
            },
        };

        expect(isDraftSiteConfigPayload(invalid)).toBeFalse();
    });

    it('requires one isolated consent destination and a local privacy path', () => {
        const site = { version: 1, domain: TEST_DOMAIN, site: minimalSiteConfig(),
            routes: [{ path: '/', pageId: 'default' }, { path: '/privacy', pageId: 'privacy' }] };
        const consentMeasurement = { measurementId: 'G-TEST000001', privacyPath: '/privacy' };
        const analytics = { enabled: false };
        const check = (runtime: unknown) => isDraftSiteConfigPayload({ ...site, runtime });
        expect(check({ analytics, consentMeasurement })).toBeTrue();
        expect(check({ consentMeasurement })).toBeFalse();
        expect(check({ consentMeasurement, analytics: { enabled: true } })).toBeFalse();
        expect(check({ consentMeasurement, analytics: { enabled: false, googleTag: {} } })).toBeFalse();
        for (const extra of [{ measurementId: 'AW-12345' }, { privacyPath: '//external.test' }, { arbitrary: true }]) {
            expect(check({ analytics, consentMeasurement: { ...consentMeasurement, ...extra } })).toBeFalse();
        }
    });

    it('accepts configurable draft not-found page ids in site-config payloads', () => {
        const valid = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            notFoundPageId: 'not-found',
            routes: [
                { path: '/', pageId: 'default' },
                { path: '/404', pageId: 'not-found' },
            ],
            site: minimalSiteConfig(),
        };
        const invalid = {
            ...valid,
            notFoundPageId: 404,
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
        expect(isDraftSiteConfigPayload(invalid)).toBeFalse();
    });

    it('accepts draft Google tag and Search Console runtime configuration', () => {
        const valid = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                ...minimalSiteConfig(),
                searchConsole: {
                    googleSiteVerification: 'verification-token',
                    htmlFile: {
                        path: '/googleabc123.html',
                        content: 'google-site-verification: googleabc123.html',
                    },
                    environments: { local: true, test: true, production: false },
                },
                hostOverrides: {
                    'alias.example.test': {
                        seo: {
                            canonicalOrigin: 'https://alias.example.test',
                            enforceCanonicalHost: true,
                            forceHttps: true,
                        },
                        googleTag: {
                            enabled: true,
                            environments: { local: false, test: true, production: true },
                            measurementIds: ['G-ALIAS123'],
                            adsIds: ['AW-ALIAS123'],
                            sendPageView: false,
                        },
                        searchConsole: {
                            googleSiteVerification: 'alias-verification-token',
                            htmlFile: {
                                path: '/googlealias123.html',
                                content: 'google-site-verification: googlealias123.html',
                            },
                            environments: { test: true, production: true },
                        },
                    },
                },
            },
            environments: {
                test: {
                    aliases: ['test.alias.example.test'],
                },
            },
            runtime: {
                analytics: {
                    enabled: true,
                    consentUI: 'none',
                    googleTag: {
                        enabled: true,
                        environments: { local: true, test: true, production: true },
                        measurementIds: ['G-TEST123'],
                        adsIds: ['AW-TEST123'],
                        gtmId: 'GTM-TEST123',
                        attribution: { storage: 'session', ttlDays: 7 },
                        events: {
                            whatsapp_click: {
                                name: 'lead_conversion_whatsapp',
                                params: { pyme_id: 'fixture-pyme' },
                            },
                        },
                        conversions: {
                            whatsapp_click: {
                                sendTo: 'AW-TEST123/whatsappLabel',
                                value: 1,
                                currency: 'MXN',
                            },
                        },
                    },
                },
            },
        };

        const invalid = {
            ...valid,
            runtime: {
                analytics: {
                    googleTag: {
                        enabled: true,
                        measurementIds: ['UA-OLD'],
                    },
                },
            },
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
        expect(isDraftSiteConfigPayload(invalid)).toBeFalse();
    });

    it('rejects invalid draft host override and environment alias configuration', () => {
        const valid = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload({
            ...valid,
            site: {
                ...minimalSiteConfig(),
                hostOverrides: {
                    'bad:host.example.test': {
                        seo: { canonicalOrigin: 'https://alias.example.test' },
                    },
                },
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...valid,
            environments: {
                qa: { aliases: ['qa.example.test'] },
            },
        })).toBeFalse();
    });

    it('accepts runtime data sources and api actions in site-config payloads', () => {
        const valid = {
            version: 1,
            domain: 'music.lynxpardelle.com',
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                appIdentity: {
                    identifier: 'musiclynxpardellecom',
                    name: 'Lynx Pardelle',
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
            runtime: {
                navigation: {
                    scrollRestoration: {
                        mode: 'top',
                        behavior: 'auto',
                    },
                },
                dataSources: [
                    {
                        id: 'pokemon-list',
                        proxySourceId: 'pokemonList',
                        target: 'remote.music.apiDemo.pokemon',
                        statusTarget: 'remoteStatus.music.apiDemo.pokemon',
                        input: { limit: 6 },
                        mapper: {
                            itemsPath: 'results',
                            fields: {
                                title: 'name',
                                href: 'url',
                                description: {
                                    path: 'url',
                                    fallback: 'PokeAPI resource',
                                },
                            },
                        },
                        refresh: {
                            mode: 'interval',
                            intervalMs: 300000,
                        },
                    },
                ],
                apiActions: [
                    {
                        id: 'newsletter-signup',
                        proxyActionId: 'mailingListSubscribe',
                        method: 'POST',
                        statusTarget: 'remoteStatus.newsletterSignup',
                        inputFields: ['email', 'language'],
                        requiresUserGesture: true,
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
    });

    it('rejects server-only access policy in public runtime data sources and api actions', () => {
        const base = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                dataSources: [
                    {
                        id: 'protected-posts',
                        proxySourceId: 'protectedBlogPosts',
                        target: 'remote.blog.posts',
                        access: {
                            required: true,
                            authProfileId: 'staff',
                        },
                    },
                ],
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                apiActions: [
                    {
                        id: 'create-post',
                        proxyActionId: 'createPost',
                        method: 'POST',
                        inputFields: ['title'],
                        auth: {
                            type: 'bearer',
                            token: 'raw-token',
                        },
                    },
                ],
            },
        })).toBeFalse();
    });

    it('accepts optional public remote auth runtime references', () => {
        const payload = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            runtime: {
                authRemote: {
                    enabled: true,
                    authProfileId: 'staff',
                    endpoint: '/auth/runtime-config',
                },
            },
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('accepts optional public combo catalog runtime references', () => {
        const payload = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            runtime: {
                comboCatalog: {
                    enabled: true,
                    endpoint: '/features/combo-catalog/read',
                    authProfileId: 'staff',
                    draftDomain: TEST_DOMAIN,
                },
            },
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();

        for (const unsafeField of ['credentialRef', 'clientSecret', 'accessToken', 'tableName', 'serverPolicy']) {
            expect(isDraftSiteConfigPayload({
                ...payload,
                runtime: {
                    comboCatalog: {
                        ...payload.runtime.comboCatalog,
                        [unsafeField]: 'must-not-travel',
                    },
                },
            })).withContext(`runtime.comboCatalog.${ unsafeField }`).toBeFalse();
        }

        for (const endpoint of ['http://example.com/read', '//evil.example/read', 'javascript:alert(1)', '/safe\\bad']) {
            expect(isDraftSiteConfigPayload({
                ...payload,
                runtime: {
                    comboCatalog: {
                        ...payload.runtime.comboCatalog,
                        endpoint,
                    },
                },
            })).withContext(`runtime.comboCatalog.endpoint ${ endpoint }`).toBeFalse();
        }
    });

    it('accepts safe auth session and admin endpoint paths in public runtime auth', () => {
        const payload = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            runtime: {
                auth: {
                    enabled: true,
                    authProfileId: 'staff',
                    provider: 'cognito',
                    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_EXAMPLE',
                    hostedUiDomain: 'https://example.auth.us-east-1.amazoncognito.com',
                    clientId: 'public-client-id',
                    scopes: ['openid', 'email'],
                    redirectPath: '/auth/callback',
                    logoutPath: '/acceso',
                    session: {
                        mode: 'server-cookie',
                        signinPath: '/auth/session/signin',
                        mePath: '/auth/session/me',
                        logoutPath: '/auth/session/logout',
                        challengeRespondPath: '/auth/session/challenge/respond',
                        mfaSetupPath: '/auth/session/mfa/setup',
                        mfaVerifyPath: '/auth/session/mfa/verify',
                        mfaEnrollStartPath: '/auth/session/mfa/enroll/start',
                        mfaEnrollVerifyPath: '/auth/session/mfa/enroll/verify',
                        mfaDisablePath: '/auth/session/mfa/disable',
                        csrfCookieName: 'zlp_csrf',
                        challengeCsrfCookieName: 'zlp_challenge_csrf',
                        mfaEnrollCsrfCookieName: 'zlp_mfa_enroll_csrf',
                        csrfHeaderName: 'X-ZLP-CSRF',
                        routeAccessCacheMs: 15000,
                    },
                    admin: {
                        usersPath: '/auth/admin/users',
                        approveUserPathTemplate: '/auth/admin/users/{subject}/approve',
                        groupsPathTemplate: '/auth/admin/users/{subject}/groups',
                        suspendUserPathTemplate: '/auth/admin/users/{subject}/suspend',
                        reactivateUserPathTemplate: '/auth/admin/users/{subject}/reactivate',
                        resetUserMfaPathTemplate: '/auth/admin/users/{subject}/mfa/reset',
                    },
                },
            },
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('rejects unsafe auth session and admin endpoint paths', () => {
        const baseAuth = {
            enabled: true,
            authProfileId: 'staff',
            provider: 'cognito',
            issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_EXAMPLE',
            hostedUiDomain: 'https://example.auth.us-east-1.amazoncognito.com',
            clientId: 'public-client-id',
            scopes: ['openid', 'email'],
            redirectPath: '/auth/callback',
            logoutPath: '/acceso',
        };
        const base = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...baseAuth,
                    session: {
                        mode: 'server-cookie',
                        signinPath: 'https://evil.example/auth/session/signin',
                    },
                },
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...baseAuth,
                    session: {
                        mode: 'server-cookie',
                        routeAccessCacheMs: 120000,
                    },
                },
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...baseAuth,
                    session: {
                        mode: 'server-cookie',
                        challengeRespondPath: 'javascript:alert(1)',
                    },
                },
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...baseAuth,
                    admin: {
                        usersPath: '/auth/admin/users',
                        approveUserPathTemplate: '//evil.example/approve',
                    },
                },
            },
        })).toBeFalse();
    });

    it('rejects ambiguous static and remote auth runtime configuration', () => {
        const payload = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            runtime: {
                auth: {
                    enabled: true,
                    authProfileId: 'staff',
                    provider: 'cognito',
                    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PREVIEW',
                    clientId: 'public-web-client',
                    hostedUiDomain: 'https://preview.auth.us-east-1.amazoncognito.com',
                    scopes: ['openid', 'email', 'profile'],
                    redirectPath: '/auth/callback',
                    logoutPath: '/logout',
                },
                authRemote: {
                    enabled: true,
                    authProfileId: 'staff',
                    endpoint: '/auth/runtime-config',
                },
            },
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload(payload)).toBeFalse();
    });

    it('rejects server-only policy or credential fields in public auth runtime config', () => {
        const base = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };
        const publicAuth = {
            enabled: true,
            authProfileId: 'staff',
            provider: 'cognito',
            issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_PREVIEW',
            clientId: 'public-web-client',
            hostedUiDomain: 'https://preview.auth.us-east-1.amazoncognito.com',
            scopes: ['openid', 'email', 'profile'],
            redirectPath: '/auth/callback',
            logoutPath: '/logout',
        };

        for (const unsafeAuthField of ['access', 'auth', 'credentialRef', 'clientSecret', 'accessToken', 'refreshToken']) {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: {
                    auth: {
                        ...publicAuth,
                        [unsafeAuthField]: unsafeAuthField,
                    },
                },
            })).withContext(`runtime.auth.${ unsafeAuthField }`).toBeFalse();
        }

        for (const unsafeRemoteField of ['access', 'auth', 'credentialRef', 'clientSecret', 'accessToken', 'refreshToken']) {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: {
                    authRemote: {
                        enabled: true,
                        authProfileId: 'staff',
                        endpoint: '/auth/runtime-config',
                        [unsafeRemoteField]: unsafeRemoteField,
                    },
                },
            })).withContext(`runtime.authRemote.${ unsafeRemoteField }`).toBeFalse();
        }
    });

    it('accepts every supported server-only kind in authoring draft packages', () => {
        const draftPackage = {
            version: 1,
            domain: TEST_DOMAIN,
            stage: 'draft',
            files: [
                {
                    path: `${ TEST_DOMAIN }/site-config.json`,
                    kind: 'site-config',
                    content: {
                        version: 1,
                        domain: TEST_DOMAIN,
                        routes: [{ path: '/', pageId: 'default' }],
                        site: minimalSiteConfig(),
                    },
                },
                {
                    path: `${ TEST_DOMAIN }/server/auth-profile-registry.json`,
                    kind: 'server-auth-profile-registry',
                    content: {
                        version: 1,
                        profiles: [],
                    },
                },
                {
                    path: `${ TEST_DOMAIN }/server/integrations.json`,
                    kind: 'server-integrations',
                    content: {
                        version: 1,
                        sources: [],
                        actions: [],
                    },
                },
                ...[
                    ['data-spaces.json', 'server-data-spaces'],
                    ['commerce.json', 'server-commerce'],
                    ['integration-bindings.json', 'server-integration-bindings'],
                    ['notification-policies.json', 'server-notification-policies'],
                ].map(([fileName, kind]) => ({
                    path: `${ TEST_DOMAIN }/server/${ fileName }`,
                    kind,
                    content: { version: 1 },
                })),
            ],
        };

        expect(isAuthoringDraftPackage(draftPackage)).toBeTrue();
    });

    it('accepts optional public Cognito auth runtime configuration', () => {
        const valid = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [
                { path: '/', pageId: 'default' },
                {
                    path: '/mi-cuenta',
                    pageId: 'account',
                    auth: {
                        required: true,
                        allowedGroups: ['client-admin'],
                        redirectTo: '/acceso',
                    },
                },
            ],
            site: minimalSiteConfig(),
            runtime: {
                auth: {
                    enabled: true,
                    authProfileId: 'test-client-cognito',
                    provider: 'cognito',
                    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_TEST',
                    userPoolId: 'us-east-1_TEST',
                    clientId: 'public-web-client',
                    hostedUiDomain: 'https://test-client.auth.us-east-1.amazoncognito.com',
                    scopes: ['openid', 'email', 'profile'],
                    redirectPath: '/auth/callback',
                    logoutPath: '/acceso',
                    loginPath: '/acceso',
                    loginPageId: 'acceso',
                    callbackPageId: 'auth-callback',
                    accountPageId: 'mi-cuenta',
                    groupsClaim: 'cognito:groups',
                },
            },
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
    });

    it('rejects secret or token material in public auth runtime configuration', () => {
        const base = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                auth: {
                    enabled: true,
                    authProfileId: 'test-client-cognito',
                    provider: 'cognito',
                    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_TEST',
                    clientId: 'public-web-client',
                    hostedUiDomain: 'https://test-client.auth.us-east-1.amazoncognito.com',
                    scopes: ['openid'],
                    redirectPath: '/auth/callback',
                    logoutPath: '/acceso',
                    loginPath: '/acceso',
                },
            },
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...base.runtime.auth,
                    clientSecret: 'do-not-store-this',
                },
            },
        })).toBeFalse();
        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                auth: {
                    ...base.runtime.auth,
                    refreshToken: 'do-not-store-this',
                },
            },
        })).toBeFalse();
    });

    it('rejects unsafe public auth URLs and same-origin path fields', () => {
        const base = {
            version: 1,
            domain: TEST_DOMAIN,
            defaultPageId: 'default',
            routes: [
                { path: '/', pageId: 'default' },
                {
                    path: '/mi-cuenta',
                    pageId: 'account',
                    auth: {
                        required: true,
                        redirectTo: '/acceso',
                    },
                },
            ],
            site: minimalSiteConfig(),
            runtime: {
                auth: {
                    enabled: true,
                    authProfileId: 'test-client-cognito',
                    provider: 'cognito',
                    issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_TEST',
                    clientId: 'public-web-client',
                    hostedUiDomain: 'https://test-client.auth.us-east-1.amazoncognito.com',
                    scopes: ['openid'],
                    redirectPath: '/auth/callback',
                    logoutPath: '/acceso',
                    loginPath: '/acceso',
                    postLoginPath: '/mi-cuenta',
                    postLogoutPath: '/acceso',
                },
            },
        };
        const badUrls = [
            'http://test-client.auth.us-east-1.amazoncognito.com',
            '//evil.example',
            'javascript:alert(1)',
            'data:text/html,hello',
            ' https://test-client.auth.us-east-1.amazoncognito.com',
            'https://test-client.auth.us-east-1.amazoncognito.com/path with spaces',
            'https://user:pass@example.com/path',
            'https://user:pass@example.com',
            'https://example.com\\x',
            'https://example.com/path\\x',
        ];
        const badPaths = [
            'https://evil.example/acceso',
            '//evil.example',
            'javascript:alert(1)',
            'data:text/html,hello',
            'acceso',
            '/bad path',
            '/bad\tpath',
            ' /acceso',
        ];

        badUrls.forEach((issuer) => {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: { auth: { ...base.runtime.auth, issuer } },
            })).withContext(`issuer ${ issuer }`).toBeFalse();
        });
        badUrls.forEach((hostedUiDomain) => {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: { auth: { ...base.runtime.auth, hostedUiDomain } },
            })).withContext(`hostedUiDomain ${ hostedUiDomain }`).toBeFalse();
        });
        (['redirectPath', 'logoutPath', 'loginPath', 'postLoginPath', 'postLogoutPath'] as const).forEach((field) => {
            badPaths.forEach((pathValue) => {
                expect(isDraftSiteConfigPayload({
                    ...base,
                    runtime: {
                        auth: {
                            ...base.runtime.auth,
                            [field]: pathValue,
                        },
                    },
                })).withContext(`${ field } ${ pathValue }`).toBeFalse();
            });
        });
        badPaths.forEach((redirectTo) => {
            expect(isDraftSiteConfigPayload({
                ...base,
                routes: [
                    { path: '/', pageId: 'default' },
                    {
                        path: '/mi-cuenta',
                        pageId: 'account',
                        auth: {
                            required: true,
                            redirectTo,
                        },
                    },
                ],
            })).withContext(`route redirectTo ${ redirectTo }`).toBeFalse();
        });
    });

    it('accepts parameterized runtime data sources with page scoping', () => {
        const valid = {
            version: 1,
            domain: 'pokeapi-demo.zoolandingpage.com.mx',
            defaultPageId: 'default',
            routes: [
                { path: '/', pageId: 'default' },
                { path: '/pokemon', pageId: 'pokemon-detail' },
            ],
            sitemap: {
                excludePaths: ['/pokemon'],
                urls: [
                    '/',
                    '/pokemon?name=charizard',
                ],
            },
            site: {
                appIdentity: {
                    identifier: 'pokeapi-demo',
                    name: 'PokeAPI Demo',
                },
                theme: {
                    palettes: {
                        light: {
                            bgColor: '#ffffff',
                            textColor: '#111111',
                            titleColor: '#111111',
                            linkColor: '#0d6efd',
                            accentColor: '#f4c430',
                            secondaryBgColor: '#f7f7f7',
                            secondaryTextColor: '#222222',
                            secondaryTitleColor: '#111111',
                            secondaryLinkColor: '#0d6efd',
                            secondaryAccentColor: '#2e8b57',
                            successColor: '#2e8b57',
                            onSuccessColor: '#ffffff',
                            errorColor: '#d7462f',
                            onErrorColor: '#ffffff',
                            warningColor: '#f4c430',
                            onWarningColor: '#111111',
                            infoColor: '#2864a8',
                            onInfoColor: '#ffffff',
                        },
                        dark: {
                            bgColor: '#10131a',
                            textColor: '#f7f7f7',
                            titleColor: '#ffffff',
                            linkColor: '#9fd3ff',
                            accentColor: '#f4c430',
                            secondaryBgColor: '#171b24',
                            secondaryTextColor: '#e7e7e7',
                            secondaryTitleColor: '#ffffff',
                            secondaryLinkColor: '#9fd3ff',
                            secondaryAccentColor: '#8ee6a8',
                            successColor: '#8ee6a8',
                            onSuccessColor: '#10131a',
                            errorColor: '#ff8a7a',
                            onErrorColor: '#10131a',
                            warningColor: '#f4c430',
                            onWarningColor: '#10131a',
                            infoColor: '#9fd3ff',
                            onInfoColor: '#10131a',
                        },
                    },
                },
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es'],
                },
            },
            runtime: {
                dataSources: [
                    {
                        id: 'pokeapi-selected-pokemon',
                        proxySourceId: 'pokeapiPokemonDetail',
                        target: 'remote.pokemon.selected',
                        pageIds: ['pokemon-detail'],
                        ssr: true,
                        requiredInputKeys: ['pokemonName'],
                        skipWhenQueryParams: ['move'],
                        input: {
                            pokemonName: {
                                source: 'queryParam',
                                key: 'name',
                                fallback: 'pikachu',
                                transforms: ['trim', 'lowercase'],
                            },
                            articleId: {
                                source: 'routeParam',
                                key: 'id',
                                transforms: ['trim'],
                            },
                            offset: {
                                source: 'queryParamPageOffset',
                                pageKey: 'page',
                                pageSizeKey: 'pageSize',
                                pageFallback: 1,
                                pageSizeFallback: 4,
                            },
                        },
                        mapper: {
                            itemsPath: 'items',
                            fields: {
                                name: 'name',
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(valid)).toBeTrue();
    });

    it('accepts runtime data source mapper transforms', () => {
        const payload = {
            version: 1,
            domain: 'pokeapi-demo.zoolandingpage.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                dataSources: [
                    {
                        id: 'pokemon-index',
                        proxySourceId: 'pokeapiPokemonIndex',
                        target: 'remote.pokemon.catalog',
                        mapper: {
                            itemsPath: 'results',
                            prependItems: [
                                {
                                    value: 'all',
                                    label: 'Todos',
                                },
                            ],
                            fields: {
                                id: {
                                    path: 'url',
                                    transform: 'lastPathSegmentNumber',
                                },
                                label: {
                                    path: 'name',
                                    transform: 'titleCase',
                                },
                                href: {
                                    path: 'name',
                                    transform: 'uriComponent',
                                    prefix: '/pokemon?name=',
                                },
                                tagsText: {
                                    path: 'tags',
                                    transform: 'joinList',
                                },
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('accepts published-only locale policy only when explicitly selected by a hub', () => {
        const hub = {
            hubId: 'thehairnarrative-com-journal', ownerDraftDomain: 'thehairnarrative.com',
            source: 'primary', routeBasePath: '/the-journal', listPath: '/the-journal',
            articlePathPattern: '/the-journal/:seriesSlug/:articleSlug', defaultLocale: 'en',
            locales: ['en', 'es'], canonicalMode: 'owner-canonical',
        };
        const payload = (config: Record<string, unknown>) => ({
            version: 1, domain: 'thehairnarrative.com', routes: [{ path: '/', pageId: 'home' }],
            site: minimalSiteConfig(), runtime: { contentHubs: [config] },
        });
        expect(isDraftSiteConfigPayload(payload(hub))).withContext('legacy option remains absent').toBeTrue();
        expect(isDraftSiteConfigPayload(payload({ ...hub, localePolicy: 'published-only' }))).toBeTrue();
        for (const value of [null, true, false, [], {}, '', 'published', ' published-only ']) {
            expect(isDraftSiteConfigPayload(payload({ ...hub, localePolicy: value })))
                .withContext(`invalid locale policy: ${JSON.stringify(value)}`).toBeFalse();
        }
    });

    it('accepts content hub runtime data sources and actions with public identifiers only', () => {
        const payload = {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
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
                                articleId: 'art_20260620_blog_builder',
                                locale: 'es',
                                status: 'published',
                                title: 'Cómo crear blogs visuales',
                                summary: 'Guía pública para el hub.',
                                path: '/blog/web/blog-builder-seo',
                                categorySlug: 'web',
                                tags: ['seo', 'builder'],
                                visibility: 'public',
                                publishedAt: '2026-06-21T15:00:00.000Z',
                                updatedAt: '2026-06-21T15:00:00.000Z',
                                authorLabel: 'Equipo zoositioweb',
                                canonicalPath: '/blog/web/blog-builder-seo',
                                robots: 'index,follow',
                                imageSrc: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3',
                                imageAlt: 'Equipo revisando contenido visual',
                                commentPolicy: 'authenticated',
                                contentSafety: {
                                    rating: 'general',
                                    warnings: [],
                                },
                                interactions: {
                                    reactions: { enabled: true, moderation: 'spam-check' },
                                    ctas: { enabled: true, moderation: 'spam-check' },
                                    shares: { enabled: true, moderation: 'spam-check' },
                                    readProgress: { enabled: true, moderation: 'spam-check' },
                                    assetDownloads: { enabled: true, moderation: 'spam-check' },
                                    forms: { enabled: true, moderation: 'queue' },
                                },
                            },
                        ],
                        publicTaxonomy: [
                            {
                                taxonomyId: 'web',
                                kind: 'category',
                                slug: 'web',
                                label: 'Web',
                                locale: 'es',
                                visible: true,
                                path: '/blog/web',
                            },
                        ],
                    },
                ],
                dataSources: [
                    {
                        id: 'content-hub-articles',
                        kind: 'content-hub',
                        proxySourceId: 'contentHubArticleList',
                        target: 'remote.contentHub.articles',
                        contentHub: {
                            read: 'articleList',
                            hubId: 'zoosite-main',
                            language: 'es',
                        },
                        input: {
                            limit: 20,
                            status: 'draft',
                        },
                    },
                ],
                apiActions: [
                    {
                        id: 'publish-article',
                        kind: 'content-hub',
                        proxyActionId: 'contentHubPublish',
                        method: 'POST',
                        statusTarget: 'remoteStatus.contentHub.publish',
                        inputFields: ['articleId', 'language', 'revisionId', 'publishMessage'],
                        requiresUserGesture: true,
                        contentHub: {
                            action: 'publish',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('accepts safe Delta and published JSON article content with index,nofollow robots', () => {
        const payload = {
            version: 1,
            domain: 'thehairnarrative.com',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                contentHubs: [{
                    hubId: 'the-hair-narrative',
                    ownerDraftDomain: 'thehairnarrative.com',
                    source: 'primary',
                    routeBasePath: '/the-journal',
                    listPath: '/the-journal',
                    articlePathPattern: '/the-journal/:articleSlug',
                    defaultLocale: 'en',
                    locales: ['en', 'es'],
                    canonicalMode: 'owner-canonical',
                    publicArticles: [{
                        articleId: 'art_observing_form',
                        locale: 'en',
                        status: 'published',
                        title: 'Observing form',
                        path: '/the-journal/observing-form',
                        publishedAt: '2026-08-30T12:00:00.000Z',
                        robots: 'index,nofollow',
                        articleContent: {
                            ops: [
                                { insert: 'An editorial paragraph.' },
                                { insert: '\n', attributes: { header: 2 } },
                            ],
                        },
                        localizations: {
                            es: {
                                title: 'Observar la forma',
                                path: '/the-journal/observar-la-forma',
                                robots: 'index,nofollow',
                                articleContent: {
                                    version: 1,
                                    blocks: [
                                        { type: 'paragraph', text: 'Un párrafo editorial.' },
                                        { type: 'image', assetId: 'asset_cover', decorative: false },
                                    ],
                                },
                            },
                        },
                    }],
                }],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('rejects unsafe or non-finite values in content hub article content', () => {
        const payloadFor = (articleContent: unknown) => ({
            version: 1,
            domain: 'thehairnarrative.com',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                contentHubs: [{
                    hubId: 'the-hair-narrative',
                    ownerDraftDomain: 'thehairnarrative.com',
                    source: 'primary',
                    routeBasePath: '/the-journal',
                    listPath: '/the-journal',
                    articlePathPattern: '/the-journal/:articleSlug',
                    defaultLocale: 'en',
                    locales: ['en'],
                    canonicalMode: 'owner-canonical',
                    publicArticles: [{
                        articleId: 'art_observing_form',
                        locale: 'en',
                        status: 'published',
                        title: 'Observing form',
                        path: '/the-journal/observing-form',
                        publishedAt: '2026-08-30T12:00:00.000Z',
                        articleContent,
                    }],
                }],
            },
        });

        for (const articleContent of [
            null,
            true,
            42,
            { ops: [{ insert: Number.NaN }] },
            { ops: [{ insert: Number.POSITIVE_INFINITY }] },
            { ops: [{ insert: undefined }] },
            { ops: [{ insert: 'https://example.test/private?X-Amz-Signature=unsafe' }] },
            { ops: [{ insert: 'https://example.test/private?%58-Amz-Signature=unsafe' }] },
            { ops: [{ insert: 'https://example.test/private?%2558-Amz-Signature=unsafe' }] },
            { token: 'must-not-cross-the-public-contract' },
            JSON.parse('{"__proto__":{"polluted":true}}'),
        ]) {
            expect(isDraftSiteConfigPayload(payloadFor(articleContent)))
                .withContext(JSON.stringify(articleContent))
                .toBeFalse();
        }
    });

    it('rejects executable keys recursively while allowing prose metadata keys', () => {
        const payloadFor = (articleContent: unknown) => ({
            version: 1,
            domain: 'thehairnarrative.com',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                contentHubs: [{
                    hubId: 'the-hair-narrative',
                    ownerDraftDomain: 'thehairnarrative.com',
                    source: 'primary',
                    routeBasePath: '/the-journal',
                    listPath: '/the-journal',
                    articlePathPattern: '/the-journal/:articleSlug',
                    defaultLocale: 'en',
                    locales: ['en'],
                    canonicalMode: 'owner-canonical',
                    publicArticles: [{
                        articleId: 'art_observing_form',
                        locale: 'en',
                        status: 'published',
                        title: 'Observing form',
                        path: '/the-journal/observing-form',
                        publishedAt: '2026-08-30T12:00:00.000Z',
                        articleContent,
                    }],
                }],
            },
        });

        expect(isDraftSiteConfigPayload(payloadFor({
            variables: { description: 'Editorial description', seoDescription: 'SEO copy' },
            i18n: { en: { transcription: 'Interview transcription' } },
        }))).toBeTrue();

        for (const key of ['onclick', 'onLoad', 'script', 'scriptUrl']) {
            expect(isDraftSiteConfigPayload(payloadFor({ variables: { nested: { [key]: 'unsafe' } } })))
                .withContext(key)
                .toBeFalse();
        }
    });

    it('rejects the complete signed-query key set after zero, one or two decoding passes', () => {
        const payloadFor = (url: string) => ({
            version: 1,
            domain: 'thehairnarrative.com',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                contentHubs: [{
                    hubId: 'the-hair-narrative', ownerDraftDomain: 'thehairnarrative.com', source: 'primary',
                    routeBasePath: '/the-journal', listPath: '/the-journal', articlePathPattern: '/the-journal/:articleSlug',
                    defaultLocale: 'en', locales: ['en'], canonicalMode: 'owner-canonical',
                    publicArticles: [{
                        articleId: 'art_observing_form', locale: 'en', status: 'published', title: 'Observing form',
                        path: '/the-journal/observing-form', publishedAt: '2026-08-30T12:00:00.000Z',
                        articleContent: { href: url },
                    }],
                }],
            },
        });
        const signedKeys = [
            'X-Amz-Algorithm', 'X-Amz-Credential', 'X-Amz-Date', 'X-Amz-Expires',
            'X-Amz-SignedHeaders', 'X-Amz-Signature', 'X-Amz-Token', 'X-Amz-Security-Token',
            'X-Goog-Algorithm', 'X-Goog-Credential', 'X-Goog-Date', 'X-Goog-Expires',
            'X-Goog-SignedHeaders', 'X-Goog-Signature', 'X-Goog-Token', 'X-Goog-Security-Token',
            'AwsAccessKeyId', 'GoogleAccessId', 'Signature', 'Policy', 'Key-Pair-Id', 'sig',
        ];

        for (const key of signedKeys) {
            const raw = `https://assets.example.test/file.webp?${key}=unsafe`;
            const encoded = `https://assets.example.test/file.webp?${encodeURIComponent(key)}%3Dunsafe`;
            const doubleEncoded = `https://assets.example.test/file.webp?${encodeURIComponent(encodeURIComponent(key))}%253Dunsafe`;
            for (const url of [raw, encoded, doubleEncoded]) {
                expect(isDraftSiteConfigPayload(payloadFor(url))).withContext(url).toBeFalse();
            }
        }

        for (const url of [
            'https://assets.example.test/file.webp?utm_source=journal',
            'https://assets.example.test/file.webp?redirect=%2Fnotes%2Fone',
            'https://assets.example.test/file.webp?description=Signature%20style',
        ]) {
            expect(isDraftSiteConfigPayload(payloadFor(url))).withContext(url).toBeTrue();
        }
    });

    it('accepts benign encoded URL values in content hub article content', () => {
        const payload = {
            version: 1,
            domain: 'thehairnarrative.com',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                contentHubs: [{
                    hubId: 'the-hair-narrative',
                    ownerDraftDomain: 'thehairnarrative.com',
                    source: 'primary',
                    routeBasePath: '/the-journal',
                    listPath: '/the-journal',
                    articlePathPattern: '/the-journal/:articleSlug',
                    defaultLocale: 'en',
                    locales: ['en'],
                    canonicalMode: 'owner-canonical',
                    publicArticles: [{
                        articleId: 'art_observing_form',
                        locale: 'en',
                        status: 'published',
                        title: 'Observing form',
                        path: '/the-journal/observing-form',
                        publishedAt: '2026-08-30T12:00:00.000Z',
                        articleContent: {
                            href: 'https://example.test/read?redirect=%2Fnotes%2Fone&utm_source=journal',
                        },
                    }],
                }],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('accepts content hub public indexes as runtime collection objects', () => {
        const payload = {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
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
                        locales: ['es'],
                        canonicalMode: 'host-adaptive',
                        publicArticles: {
                            items: [{
                                articleId: 'art_20260620_blog_builder',
                                locale: 'es',
                                status: 'published',
                                title: 'Cómo crear blogs visuales',
                                path: '/blog/web/blog-builder-seo',
                                visibility: 'public',
                                publishedAt: '2026-06-21T15:00:00.000Z',
                            }],
                        },
                        publicTaxonomy: {
                            items: [{
                                taxonomyId: 'web',
                                kind: 'category',
                                slug: 'web',
                                label: 'Web',
                                locale: 'es',
                                visible: true,
                                path: '/blog/web',
                            }],
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('accepts a shared article primary site in a runtime bundle for the draft homepage', () => {
        const article = {
            articleId: 'art_shared',
            locale: 'es',
            status: 'published',
            title: 'Shared article',
            path: '/blog/web/shared-article',
            publishedAt: '2026-11-13T12:00:00.000Z',
        };
        const identity = { version: 1, domain: 'zooberiahsystems.com', pageId: 'default' };
        const bundle = (publicArticle: Record<string, unknown>) => ({
            ...identity,
            sourceStage: 'published',
            route: { path: '/', pageId: 'default' },
            pageConfig: { ...identity, rootIds: ['root'] },
            components: { ...identity, components: [] },
            siteConfig: {
                version: 1,
                domain: identity.domain,
                routes: [{ path: '/', pageId: 'default' }],
                site: minimalSiteConfig(),
                runtime: { contentHubs: [{
                    hubId: 'zoosite-main',
                    ownerDraftDomain: 'zoositioweb.com.mx',
                    source: 'authorized',
                    routeBasePath: '/blog',
                    listPath: '/blog',
                    articlePathPattern: '/blog/:categorySlug/:articleSlug',
                    defaultLocale: 'es',
                    locales: ['es'],
                    canonicalMode: 'noindex-shared',
                    publicArticles: { items: [publicArticle] },
                }] },
            },
        });

        expect(isRuntimeBundlePayload(bundle(article))).toBeTrue();
        for (const primarySite of ['zoositioweb.com.mx', 'zooberiahsystems.com']) {
            expect(isRuntimeBundlePayload(bundle({ ...article, primarySite }))).withContext(primarySite).toBeTrue();
        }
        for (const primarySite of ['other.example', 'https://zoositioweb.com.mx', '', null, 1]) {
            expect(isRuntimeBundlePayload(bundle({ ...article, primarySite }))).withContext(String(primarySite)).toBeFalse();
        }
    });

    it('accepts content hub schedule list reads and cancel schedule actions', () => {
        const payload = {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                dataSources: [
                    {
                        id: 'content-hub-schedules',
                        kind: 'content-hub',
                        proxySourceId: 'contentHubScheduleList',
                        target: 'remote.contentHub.schedules',
                        contentHub: {
                            read: 'scheduleList',
                            hubId: 'zoosite-main',
                        },
                    },
                    {
                        id: 'content-hub-analytics',
                        kind: 'content-hub',
                        proxySourceId: 'contentHubAnalyticsSummary',
                        target: 'remote.contentHub.analytics',
                        contentHub: {
                            read: 'analyticsSummary',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
                apiActions: [
                    {
                        id: 'cancel-schedule',
                        kind: 'content-hub',
                        proxyActionId: 'contentHubCancelSchedule',
                        inputFields: ['scheduleId'],
                        requiresUserGesture: true,
                        contentHub: {
                            action: 'cancelSchedule',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('rejects unsafe public content hub SEO indexes', () => {
        const baseHub = {
            hubId: 'zoosite-main',
            ownerDraftDomain: 'zoositioweb.com.mx',
            source: 'primary',
            routeBasePath: '/blog',
            listPath: '/blog',
            articlePathPattern: '/blog/:categorySlug/:articleSlug',
            defaultLocale: 'es',
            locales: ['es'],
            canonicalMode: 'host-adaptive',
        };
        const base = {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: 'https://evil.example/blog',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                    }],
                }],
            },
        })).withContext('external article path').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: '/blog/web/blog-builder-seo',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                        credentialRef: 'ssm:/must-not-travel',
                    }],
                }],
            },
        })).withContext('server-only article key').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: '/blog/web/blog-builder-seo',
                        visibility: 'private',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                    }],
                }],
            },
        })).withContext('non-public article visibility in publicArticles').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: '/blog/web/blog-builder-seo',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                        commentPolicy: 'raw-comments',
                    }],
                }],
            },
        })).withContext('unsafe public comment policy').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: '/blog/web/blog-builder-seo',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                        interactions: {
                            reactions: { enabled: true, moderation: 'off' },
                        },
                    }],
                }],
            },
        })).withContext('unsafe public interaction moderation').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                contentHubs: [{
                    ...baseHub,
                    publicArticles: [{
                        articleId: 'art_20260620_blog_builder',
                        locale: 'es',
                        status: 'published',
                        title: 'Artículo',
                        path: '/blog/web/blog-builder-seo',
                        publishedAt: '2026-06-21T15:00:00.000Z',
                        imageSrc: 'javascript:alert(1)',
                        imageAlt: 'Portada',
                    }],
                }],
            },
        })).withContext('unsafe public article image source').toBeFalse();
    });

    it('rejects server-only content hub runtime data source and action fields', () => {
        const base = {
            version: 1,
            domain: 'zoositioweb.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                credentialRef: 'ssm:/must-not-travel',
            },
        })).withContext('runtime.credentialRef').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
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
                        locales: ['es'],
                        canonicalMode: 'host-adaptive',
                        serverPolicy: { allow: true },
                    },
                ],
            },
        })).withContext('runtime.contentHubs[].serverPolicy').toBeFalse();

        const forbiddenDataSourceInputKeys = [
            'accessToken',
            'access_token',
            'credentialRef',
            'id_token',
            'upstreamUrl',
            'tableName',
            'bucketName',
            'authorizerPolicy',
            'groupsToRoles',
            'serverPolicy',
            'tenantId',
            'X-Amz-Signature',
        ];

        for (const field of forbiddenDataSourceInputKeys) {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: {
                    dataSources: [
                        {
                            id: 'content-hub-articles',
                            kind: 'content-hub',
                            proxySourceId: 'contentHubArticleList',
                            target: 'remote.contentHub.articles',
                            contentHub: {
                                read: 'articleList',
                                hubId: 'zoosite-main',
                            },
                            input: {
                                [field]: 'must-not-travel',
                            },
                        },
                    ],
                },
            })).withContext(`runtime.dataSources[].input.${ field }`).toBeFalse();
        }

        const forbiddenActionInputFields = [
            'accessToken',
            'access_token',
            'credentialRef',
            'id_token',
            'upstreamUrl',
            'tableName',
            'bucketName',
            'authorizerPolicy',
            'groupsToRoles',
            'serverPolicy',
            'tenantId',
            'X-Amz-Signature',
        ];

        for (const field of forbiddenActionInputFields) {
            expect(isDraftSiteConfigPayload({
                ...base,
                runtime: {
                    apiActions: [
                        {
                            id: 'publish-article',
                            kind: 'content-hub',
                            proxyActionId: 'contentHubPublish',
                            inputFields: ['articleId', field],
                            contentHub: {
                                action: 'publish',
                                hubId: 'zoosite-main',
                            },
                        },
                    ],
                },
            })).withContext(`runtime.apiActions[].inputFields includes ${ field }`).toBeFalse();
        }

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                dataSources: [
                    {
                        id: 'content-hub-articles',
                        kind: 'content-hub',
                        proxySourceId: 'contentHubArticleList',
                        target: 'remote.contentHub.articles',
                        contentHub: {
                            read: 'articleList',
                            action: 'publish',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        })).withContext('runtime.dataSources[].contentHub cannot mix read/action').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                dataSources: [
                    {
                        id: 'content-hub-articles',
                        kind: 'content-hub',
                        proxySourceId: 'contentHubArticleList',
                        target: 'remote.contentHub.articles',
                        contentHub: {
                            read: 'articleList',
                            hubId: 'zoosite-main',
                        },
                        input: {
                            package: {
                                assetUrl: 'https://assets.example.test/file.png?X-Amz-Signature=must-not-travel',
                            },
                        },
                    },
                ],
            },
        })).withContext('runtime.dataSources[].input signed URL value').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                dataSources: [
                    {
                        id: 'content-hub-articles',
                        kind: 'content-hub',
                        proxySourceId: '../unsafe',
                        target: 'remote.contentHub.articles',
                        contentHub: {
                            read: 'articleList',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        })).withContext('runtime.dataSources[].proxySourceId unsafe for content-hub').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                apiActions: [
                    {
                        id: 'publish-article',
                        kind: 'content-hub',
                        proxyActionId: 'contentHubPublish',
                        contentHub: {
                            read: 'articleList',
                            action: 'publish',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        })).withContext('runtime.apiActions[].contentHub cannot mix action/read').toBeFalse();

        expect(isDraftSiteConfigPayload({
            ...base,
            runtime: {
                apiActions: [
                    {
                        id: 'publish-article',
                        kind: 'content-hub',
                        proxyActionId: '../unsafe',
                        contentHub: {
                            action: 'publish',
                            hubId: 'zoosite-main',
                        },
                    },
                ],
            },
        })).withContext('runtime.apiActions[].proxyActionId unsafe for content-hub').toBeFalse();
    });

    it('accepts runtime data source mapper lookups', () => {
        const payload = {
            version: 1,
            domain: 'preview.example.test',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                dataSources: [
                    {
                        id: 'content-feed',
                        target: 'remote.content.feed',
                        mapper: {
                            itemsPath: 'items',
                            fields: {
                                visualTokens: {
                                    path: 'category',
                                    lookup: {
                                        featured: {
                                            '--card-accent': '#f7b731',
                                        },
                                    },
                                    fallback: {
                                        '--card-accent': '#6c7a89',
                                    },
                                },
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeTrue();
    });

    it('rejects malformed runtime data source mapper lookups', () => {
        const payload = {
            version: 1,
            domain: 'preview.example.test',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                dataSources: [
                    {
                        id: 'content-feed',
                        target: 'remote.content.feed',
                        mapper: {
                            fields: {
                                visualTokens: {
                                    path: 'category',
                                    lookup: [
                                        ['featured', { '--card-accent': '#f7b731' }],
                                    ],
                                },
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeFalse();
    });

    it('rejects unknown runtime data source mapper transforms', () => {
        const payload = {
            version: 1,
            domain: 'pokeapi-demo.zoolandingpage.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: minimalSiteConfig(),
            runtime: {
                dataSources: [
                    {
                        id: 'pokemon-index',
                        target: 'remote.pokemon.catalog',
                        mapper: {
                            fields: {
                                id: {
                                    path: 'url',
                                    transform: 'unknown',
                                },
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(payload)).toBeFalse();
    });

    it('rejects malformed parameterized runtime data source input config', () => {
        const invalid = {
            version: 1,
            domain: 'pokeapi-demo.zoolandingpage.com.mx',
            defaultPageId: 'default',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                appIdentity: {
                    identifier: 'pokeapi-demo',
                    name: 'PokeAPI Demo',
                },
                theme: {
                    palettes: {
                        light: {
                            bgColor: '#ffffff',
                            textColor: '#111111',
                            titleColor: '#111111',
                            linkColor: '#0d6efd',
                            accentColor: '#f4c430',
                            secondaryBgColor: '#f7f7f7',
                            secondaryTextColor: '#222222',
                            secondaryTitleColor: '#111111',
                            secondaryLinkColor: '#0d6efd',
                            secondaryAccentColor: '#2e8b57',
                            successColor: '#2e8b57',
                            onSuccessColor: '#ffffff',
                            errorColor: '#d7462f',
                            onErrorColor: '#ffffff',
                            warningColor: '#f4c430',
                            onWarningColor: '#111111',
                            infoColor: '#2864a8',
                            onInfoColor: '#ffffff',
                        },
                        dark: {
                            bgColor: '#10131a',
                            textColor: '#f7f7f7',
                            titleColor: '#ffffff',
                            linkColor: '#9fd3ff',
                            accentColor: '#f4c430',
                            secondaryBgColor: '#171b24',
                            secondaryTextColor: '#e7e7e7',
                            secondaryTitleColor: '#ffffff',
                            secondaryLinkColor: '#9fd3ff',
                            secondaryAccentColor: '#8ee6a8',
                            successColor: '#8ee6a8',
                            onSuccessColor: '#10131a',
                            errorColor: '#ff8a7a',
                            onErrorColor: '#10131a',
                            warningColor: '#f4c430',
                            onWarningColor: '#10131a',
                            infoColor: '#9fd3ff',
                            onInfoColor: '#10131a',
                        },
                    },
                },
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es'],
                },
            },
            runtime: {
                dataSources: [
                    {
                        id: 'pokeapi-selected-pokemon',
                        proxySourceId: 'pokeapiPokemonDetail',
                        target: 'remote.pokemon.selected',
                        pageIds: ['pokemon-detail', 25],
                        input: {
                            pokemonName: {
                                source: 'queryParam',
                                fallback: 'pikachu',
                            },
                        },
                    },
                ],
            },
        };

        expect(isDraftSiteConfigPayload(invalid)).toBeFalse();
    });

    it('rejects site-config payloads without required site metadata', () => {
        const invalid = {
            version: 1,
            domain: 'zoolandingpage.com.mx',
            routes: [{ path: '/', pageId: 'default' }],
            site: {
                appIdentity: {
                    identifier: 'zoolandingpagecommx',
                },
            },
        };

        expect(isDraftSiteConfigPayload(invalid)).toBeFalse();
    });

    it('accepts optional supported normalized route languages', () => {
        const base = {
            version: 1,
            domain: 'zoolandingpage.com.mx',
            site: {
                ...minimalSiteConfig(),
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: [
                        'es',
                        'en',
                        { code: 'zh', label: '中文' },
                        'de-CH-1901',
                        'sl-rozaj-biske',
                        'en-Latn-US-oxendict',
                    ],
                },
            },
        };

        expect(isDraftSiteConfigPayload({
            ...base,
            routes: [
                { path: '/', pageId: 'home' },
                { path: '/soft-landing-china/eng', pageId: 'china', language: 'en' },
                { path: '/soft-landing-china/zh', pageId: 'china', language: 'zh' },
                { path: '/campaign/de', pageId: 'de-campaign', language: 'de-CH-1901' },
                { path: '/campaign/sl', pageId: 'sl-campaign', language: 'sl-rozaj-biske' },
                { path: '/campaign/en', pageId: 'en-campaign', language: 'en-Latn-US-oxendict' },
            ],
        })).toBeTrue();
    });

    it('rejects noncanonical or invalid route-language variant subtags', () => {
        const payloadFor = (language: string, supportedLanguage: string) => ({
            version: 1,
            domain: 'zoolandingpage.com.mx',
            routes: [{ path: '/campaign', pageId: 'campaign', language }],
            site: {
                ...minimalSiteConfig(),
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es', supportedLanguage],
                },
            },
        });

        expect(isDraftSiteConfigPayload(payloadFor('sl-ROZAJ', 'sl-rozaj'))).toBeFalse();
        expect(isDraftSiteConfigPayload(payloadFor('de-CH-abcd', 'de-CH-abcd'))).toBeFalse();
        expect(isDraftSiteConfigPayload(payloadFor('de_CH_1901', 'de-CH-1901'))).toBeFalse();
        expect(isDraftSiteConfigPayload(payloadFor('de-CH-190', 'de-CH-190'))).toBeFalse();
    });

    it('rejects empty, malformed, non-normalized, unsupported, and duplicate route languages', () => {
        const payloadFor = (routes: readonly Record<string, unknown>[]) => ({
            version: 1,
            domain: 'zoolandingpage.com.mx',
            routes,
            site: {
                ...minimalSiteConfig(),
                i18n: {
                    defaultLanguage: 'es',
                    supportedLanguages: ['es', 'en', 'zh'],
                },
            },
        });

        for (const language of ['', ' en ', 'EN', 'en_us', 'fr']) {
            expect(isDraftSiteConfigPayload(payloadFor([
                { path: '/campaign', pageId: 'campaign', language },
            ]))).withContext(`language=${ JSON.stringify(language) }`).toBeFalse();
        }

        expect(isDraftSiteConfigPayload(payloadFor([
            { path: '/campaign/en', pageId: 'campaign', language: 'en' },
            { path: '/campaign/english', pageId: 'campaign', language: 'en' },
        ]))).toBeFalse();
    });

    describe('public catalog', () => {
        const website = {
            entryId: 'sitio-1', kind: 'website', path: '/', title: 'Diseño y música',
            description: 'Sitio para clases de música.', imageUrl: `https://${ TEST_DOMAIN }/cover.webp`,
            imageAlt: 'Guitarra eléctrica', enabled: true,
        };
        const app = {
            ...website, entryId: 'app-2', kind: 'app', path: '/app',
            imageUrl: 'https://assets.zoolandingpage.com.mx/catalog/app.webp',
            category: 'educacion-2', builtWith: 'zoositioweb', enabled: false,
        };
        const payload = () => ({
            version: 1,
            domain: TEST_DOMAIN,
            aliases: ['alias.example.test'],
            routes: [
                { path: '/', pageId: 'home' },
                { path: '/app', pageId: 'app', auth: { required: false } },
                { path: '/private', pageId: 'private', auth: { required: true } },
                { path: '/former-app', pageId: 'former-app' },
            ],
            site: {
                ...minimalSiteConfig(),
                seo: { redirects: [{ from: '/former-app/', to: '/app' }] },
            },
        });

        it('accepts legacy drafts, an empty catalog, and both kinds of public entries', () => {
            const base = payload();
            expect(isDraftSiteConfigPayload(base)).toBeTrue();
            expect(isDraftSiteConfigPayload({ ...base, catalog: { entries: [] } })).toBeTrue();
            expect(isDraftSiteConfigPayload({ ...base, catalog: { entries: [website, app] } })).toBeTrue();
            expect(isDraftSiteConfigPayload({ ...base, catalog: { entries: [{ ...website, title: '🎸'.repeat(100) }] } }))
                .withContext('text limit counts Unicode code points').toBeTrue();
        });

        it('closes the catalog shape and allows at most 32 entries', () => {
            const allEntries = Array.from({ length: 33 }, (_, index) => ({
                ...website, entryId: `site-${ index }`, path: `/site-${ index }`,
            }));
            const base = {
                ...payload(),
                routes: allEntries.map(entry => ({ path: entry.path, pageId: entry.entryId })),
                site: minimalSiteConfig(),
            };
            expect(isDraftSiteConfigPayload({ ...base, catalog: { entries: allEntries.slice(0, 32) } })).toBeTrue();
            for (const catalog of [null, {}, [], { entries: 'invalid' }, { entries: allEntries },
                { entries: [], unexpected: true }, { entries: [{ ...allEntries[0], unexpected: true }] }]) {
                expect(isDraftSiteConfigPayload({ ...base, catalog })).withContext(JSON.stringify(catalog)).toBeFalse();
            }
        });

        it('requires one unique ID and exact public non-redirected path per entry', () => {
            const groups = [
                [website, { ...app, entryId: website.entryId }],
                [website, { ...app, path: website.path }],
                [{ ...website, path: '/missing' }],
                [{ ...website, path: '/private' }],
                [{ ...website, path: '/former-app' }],
            ];
            for (const entries of groups) {
                expect(isDraftSiteConfigPayload({ ...payload(), catalog: { entries } }))
                    .withContext(JSON.stringify(entries)).toBeFalse();
            }
            const base = payload();
            expect(isDraftSiteConfigPayload({
                ...base,
                routes: [{ path: '/%61pp/', pageId: 'hidden-app', auth: { required: true } }, ...base.routes],
                catalog: { entries: [app] },
            })).withContext('an equivalent protected route must block the entry').toBeFalse();
            for (const path of ['/app/', '//app', '/a//b', '/a/./b', '/a/../b', '/%2e%2e', '/año', '/a?x=1', '/a#top', '/a\\b', `/a${ 'x'.repeat(255) }`]) {
                // Register the exact path so route existence cannot account for this rejection.
                const base = { ...payload(), site: minimalSiteConfig(), routes: [{ path, pageId: 'app' }] };
                expect(isDraftSiteConfigPayload({ ...base, catalog: { entries: [{ ...website, path }] } }))
                    .withContext(path).toBeFalse();
            }
        });

        it('rejects missing required fields and invalid public card values', () => {
            for (const field of Object.keys(website)) {
                const entry: Record<string, unknown> = { ...website };
                delete entry[field];
                expect(isDraftSiteConfigPayload({ ...payload(), catalog: { entries: [entry] } }))
                    .withContext(`missing ${ field }`).toBeFalse();
            }

            const invalidFields: Record<string, unknown[]> = {
                entryId: ['UPPER', 'next--site', 'next_site', '-next', 'next-', 'x'.repeat(65)],
                kind: ['site', 'product'],
                title: ['', ' Padded', 'Padded ', '<b>Title</b>', 'Title\nNext', 'Cafe\u0301', 'Título\u202e', 'x'.repeat(101)],
                description: ['<span>Description</span>', 'first\u0000last', 'x'.repeat(321)],
                imageAlt: ['White\u007fbackground', 'x'.repeat(201)],
                category: ['Categoría', 'a--b', 'x'.repeat(49)],
                builtWith: ['unknown', 'ZooSitioWeb'],
                enabled: [0, 'true'],
                imageUrl: [
                    '//assets.zoolandingpage.com.mx/cover.webp', `http://${ TEST_DOMAIN }/cover.webp`,
                    `https://user@${ TEST_DOMAIN }/cover.webp`, `https://${ TEST_DOMAIN }:443/cover.webp`,
                    `https://${ TEST_DOMAIN }/cover.webp?x=1`, `https://${ TEST_DOMAIN }/cover.webp#top`,
                    `https://${ TEST_DOMAIN }/a\\cover.webp`, `https://${ TEST_DOMAIN }/cover.webp\n`,
                    `https://${ TEST_DOMAIN }/cover\u202e.webp`, `https://${ TEST_DOMAIN }/cover\ud800.webp`,
                    'https://alias.example.test/cover.webp', 'https://other.example.test/cover.webp',
                    `https://${ TEST_DOMAIN }/${ 'x'.repeat(1024) }`,
                ],
            };
            for (const [field, values] of Object.entries(invalidFields)) {
                for (const value of values) {
                    expect(isDraftSiteConfigPayload({ ...payload(), catalog: { entries: [{ ...website, [field]: value }] } }))
                        .withContext(`${ field }=${ JSON.stringify(value) }`).toBeFalse();
                }
            }
        });
    });

    it('validates components payloads', () => {
        const valid = createComponentsPayload({});
        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts the strict canonical public article subset and rejects producer aliases', () => {
        const canonical = createComponentsPayload({
            articleRoot: {
                id: 'articleRoot',
                type: 'container',
                config: { tag: 'article', components: ['articleTitle', 'articleCover', 'articleCta'] },
            },
            articleTitle: {
                id: 'articleTitle',
                type: 'text',
                config: { tag: 'h1', text: 'Observing form' },
            },
            articleCover: {
                id: 'articleCover',
                type: 'media',
                config: { tag: 'image', src: 'https://assets.example.com/cover.webp', alt: 'Editorial cover' },
            },
            articleCta: {
                id: 'articleCta',
                type: 'link',
                config: { href: '/the-journal/observing-form', text: 'Read' },
            },
        });
        expect(isComponentsPayload(canonical)).toBeTrue();

        for (const type of ['generic-text', 'image']) {
            const legacy = {
                version: 1,
                pageId: 'article',
                domain: 'thehairnarrative.com',
                components: [{ id: 'legacy', type, config: {} }],
            };
            expect(isComponentsPayload(legacy)).withContext(type).toBeFalse();
        }
    });

    it('validates opt-in link, button, container, and currency contracts', () => {
        const valid = createComponentsPayload({
            languageSwitch: {
                id: 'languageSwitch',
                type: 'link',
                config: { href: '/soft-landing-china/zh', preserveLanguageQueryParam: false },
            },
            cityOption: {
                id: 'cityOption',
                type: 'button',
                config: { label: 'CDMX', role: 'radio', ariaChecked: true },
            },
            result: {
                id: 'result',
                type: 'container',
                config: { role: 'status', tabindex: -1, ariaLive: 'polite' },
            },
            amount: {
                id: 'amount',
                type: 'generic-cell',
                config: {
                    value: 400000,
                    format: 'currency',
                    currency: 'MXN',
                    currencyDisplay: 'narrowSymbol',
                    maximumFractionDigits: 0,
                    showCurrencyCode: true,
                },
            },
            rows: {
                id: 'rows',
                type: 'generic-table',
                config: {
                    columns: [{
                        id: 'amount',
                        format: 'currency',
                        currency: 'MXN',
                        currencyDisplay: 'narrowSymbol',
                        maximumFractionDigits: 0,
                        showCurrencyCode: true,
                    }],
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects malformed opt-in link, button, container, and currency contracts', () => {
        const invalidConfigs = [
            { id: 'link', type: 'link', config: { href: '/zh', preserveLanguageQueryParam: 'false' } },
            { id: 'button', type: 'button', config: { label: 'CDMX', ariaChecked: 'true' } },
            { id: 'container', type: 'container', config: { ariaLive: 'loud' } },
            { id: 'cell-code', type: 'generic-cell', config: { format: 'currency', currency: 'mxn' } },
            { id: 'cell-display', type: 'generic-cell', config: { format: 'currency', currency: 'MXN', currencyDisplay: 'symbolic' } },
            { id: 'cell-digits', type: 'generic-cell', config: { format: 'currency', currency: 'MXN', maximumFractionDigits: -1 } },
            { id: 'cell-show-code', type: 'generic-cell', config: { format: 'currency', currency: 'MXN', showCurrencyCode: 'yes' } },
        ];

        for (const component of invalidConfigs) {
            expect(isComponentsPayload(createComponentsPayload({ entry: component as TComponentPayloadEntry })))
                .withContext(component.id)
                .toBeFalse();
        }
    });

    it('rejects link and container configs that violate their canonical schema shapes', () => {
        const invalidConfigs = [
            { id: 'link-missing-href', type: 'link', config: { text: 'Missing href' } },
            { id: 'link-non-string-href', type: 'link', config: { href: 42 } },
            { id: 'link-invalid-target', type: 'link', config: { href: '/home', target: '_new' } },
            { id: 'link-non-string-id', type: 'link', config: { href: '/home', id: 42 } },
            { id: 'link-non-string-text', type: 'link', config: { href: '/home', text: false } },
            { id: 'link-non-string-classes', type: 'link', config: { href: '/home', classes: [] } },
            { id: 'link-non-string-rel', type: 'link', config: { href: '/home', rel: true } },
            { id: 'link-non-string-aria-label', type: 'link', config: { href: '/home', ariaLabel: 42 } },
            { id: 'link-non-string-components', type: 'link', config: { href: '/home', components: ['label', 42] } },
            { id: 'container-invalid-tag', type: 'container', config: { tag: 'dialog' } },
            { id: 'container-non-string-id', type: 'container', config: { id: 42 } },
            { id: 'container-non-string-classes', type: 'container', config: { classes: [] } },
            { id: 'container-non-string-role', type: 'container', config: { role: true } },
            { id: 'container-non-string-aria-label', type: 'container', config: { ariaLabel: 42 } },
            { id: 'container-non-string-aria-labelledby', type: 'container', config: { ariaLabelledby: false } },
            { id: 'container-non-string-aria-describedby', type: 'container', config: { ariaDescribedby: [] } },
            { id: 'container-non-string-components', type: 'container', config: { components: ['content', false] } },
        ];

        for (const component of invalidConfigs) {
            expect(isComponentsPayload(createComponentsPayload({ entry: component as TComponentPayloadEntry })))
                .withContext(component.id)
                .toBeFalse();
        }

        expect(isComponentsPayload(createComponentsPayload({
            legacyContainerDefaults: {
                id: 'legacyContainerDefaults',
                type: 'container',
                config: {},
            },
        }))).withContext('container tag and components remain optional').toBeTrue();
    });

    it('accepts figure containers used by authored media captions', () => {
        expect(isComponentsPayload(createComponentsPayload({
            mediaFigure: {
                id: 'mediaFigure',
                type: 'container',
                config: {
                    tag: 'figure',
                    components: ['mediaImage', 'mediaCaption'],
                },
            },
        }))).toBeTrue();
    });

    it('accepts generic button loading state payloads', () => {
        const valid = createComponentsPayload({
            signinButton: {
                id: 'signinButton',
                type: 'button',
                valueInstructions: 'set:config.loading,when,"all:varEq,authForm.signin.state,loading",true,false',
                config: {
                    type: 'button',
                    label: 'Entrar',
                    loadingLabel: 'Entrando...',
                    loading: false,
                    loadingClasses: 'zlp-cursor-wait ank-opacity-0_85',
                    disabledWhenInvalidScope: true,
                    disabledClasses: 'zlp-cursor-not-allowed ank-opacity-0_45',
                    spinnerClasses: 'zlp-button-spinner',
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects malformed generic button loading state payloads', () => {
        const invalid = createComponentsPayload({
            signinButton: {
                id: 'signinButton',
                type: 'button',
                config: {
                    label: 'Entrar',
                    loadingLabel: false,
                    loading: 'yes',
                    loadingClasses: 123,
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('validates the optional interaction-scope native validation bypass', () => {
        for (const noValidate of [undefined, false, true]) {
            const payload = createComponentsPayload({ form: { id: 'form', type: 'interaction-scope', config: { tag: 'form', noValidate } } } as never);
            expect(isComponentsPayload(payload)).toBeTrue();
        }
        for (const noValidate of [null, 'true', 1, {}, [], () => true]) {
            const payload = createComponentsPayload({ form: { id: 'form', type: 'interaction-scope', config: { tag: 'form', noValidate } } } as never);
            expect(isComponentsPayload(payload)).toBeFalse();
        }
    });

    it('accepts interaction-scope and input component payloads', () => {
        const valid = createComponentsPayload({
            leadScope: {
                id: 'leadScope',
                type: 'interaction-scope',
                config: {
                    scopeId: 'leadForm',
                    tag: 'form',
                    components: ['emailField'],
                    computations: [
                        {
                            resultId: 'score',
                            initial: { source: 'literal', value: 10 },
                            steps: [{ op: 'multiply', value: { source: 'literal', value: 2 } }],
                        },
                    ],
                },
            },
            emailField: {
                id: 'emailField',
                type: 'input',
                config: {
                    fieldId: 'email',
                    controlType: 'text',
                    showValidationChecklist: true,
                    validationChecklistClasses: 'checklist',
                    validation: [
                        { type: 'email' },
                        { type: 'json', message: 'Must be valid JSON.' },
                        { type: 'matchesField', fieldId: 'confirmEmail', message: 'Emails must match.' },
                    ],
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts generic-card payloads', () => {
        const valid = createComponentsPayload({
            serviceCardTemplate: {
                id: 'serviceCardTemplate',
                type: 'generic-card',
                config: {
                    variant: 'feature',
                    icon: 'rocket_launch',
                    title: 'Launch faster',
                    description: 'A reusable feature card.',
                    benefits: ['One', 'Two'],
                    buttonLabel: 'Request info',
                    actions: [
                        {
                            label: 'Aprobar',
                            ariaLabel: 'Aprobar usuario',
                            eventInstructions: 'authAdminAction:approveUser,user-sub,zoosite-client,remoteStatus.adminUsersAction',
                            confirmMessage: 'Confirma que quieres aprobar este usuario.',
                            classes: 'approveButton',
                            icon: 'check_circle',
                            iconClasses: 'featureCardActionIcon',
                            iconPosition: 'before',
                        },
                        {
                            label: 'Restablecer MFA',
                            ariaLabel: 'Restablecer MFA de usuario',
                            eventInstructions: 'authAdminAction:resetUserMfa,user-sub,,remoteStatus.adminUsersAction',
                            confirmMessage: 'Confirma que quieres restablecer MFA para este usuario.',
                        },
                    ],
                    actionListClasses: 'featureCardActions',
                    actionButtonClasses: 'featureCardAction',
                    featureTitleClasses: 'featureCardTitle',
                    benefitIconClasses: 'featureCardBenefitIcon',
                    classes: 'featureCard',
                },
            },
            reviewCardTemplate: {
                id: 'reviewCardTemplate',
                type: 'generic-card',
                config: {
                    variant: 'testimonial',
                    name: 'Ada',
                    role: 'Founder',
                    company: 'Example Co',
                    content: 'Excellent work.',
                    rating: 5,
                    avatar: 'A',
                    verified: true,
                    testimonialContentClasses: 'reviewCardContent',
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts qr-code payloads without exposing encoded values as visible text fields', () => {
        const valid = createComponentsPayload({
            mfaSetupQr: {
                id: 'mfaSetupQr',
                type: 'qr-code',
                valueInstructions: 'set:config.value,var,authForm.startMfaEnrollment.data.setup.otpauthUri',
                config: {
                    id: 'mfa-setup-qr',
                    value: '',
                    ariaLabel: 'Código QR para configurar verificación en dos pasos',
                    classes: 'mfaQrShell',
                    gridClasses: 'mfaQrGrid',
                    moduleClasses: 'mfaQrModule',
                    size: 220,
                    margin: 2,
                    errorCorrectionLevel: 'M',
                    darkColor: '#0d141c',
                    lightColor: '#ffffff',
                    emptyText: 'QR no disponible',
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('requires a valid weekly timetable and a safe event URL for calendar controls', () => {
        const config = {
            weekday: 0,
            localTime: '11:30',
            durationMinutes: 90,
            timeZone: 'America/Mexico_City',
            summary: 'Swing class',
            location: 'Mexico City',
            description: 'Confirm the meeting point before attending.',
            url: 'https://example.com/schedule#park',
            uid: 'swing-sunday',
            ariaLabel: 'Add Sunday swing class to calendar',
        };
        const payloadFor = (calendarConfig: object) => createComponentsPayload({
            calendar: {id: 'calendar', type: 'weekly-calendar', config: calendarConfig},
        });

        expect(isComponentsPayload(payloadFor(config))).toBeTrue();
        for (const invalid of [
            {weekday: 7}, {weekday: '0'}, {localTime: '24:00'}, {durationMinutes: 1.5},
            {timeZone: 'UTC'}, {url: 'javascript:void(0)'}, {url: 'https://name@example.com/'},
            {uid: 'unsafe/filename'}, {summary: ''}, {ariaLabel: ' '}, {unknownField: true},
        ]) {
            expect(isComponentsPayload(payloadFor({...config, ...invalid}))).toBeFalse();
        }
    });

    it('accepts generic content-builder primitive payloads', () => {
        const valid = createComponentsPayload({
            articleTable: {
                id: 'articleTable',
                type: 'generic-table',
                config: {
                    id: 'article-admin-table',
                    label: 'Artículos',
                    rowsSource: { source: 'var', path: 'contentHub.articles', fallback: [] },
                    rowIdPath: 'articleId',
                    eventPayloadFields: ['articleId', 'status'],
                    actionColumnLabel: 'Acciones',
                    actionLabelMode: 'tooltip',
                    actionButtonStyles: {
                        display: 'inline-flex',
                        minHeight: '44px',
                        padding: '0',
                    },
                    actionIconClasses: 'ank-width-14px ank-height-14px',
                    columns: [
                        { id: 'title', header: 'Título', valuePath: 'title' },
                        { id: 'status', header: 'Estado', valuePath: 'status' },
                        { id: 'tags', header: 'Tags', valuePath: 'tags', format: 'list', itemPath: 'label', separator: ', ' },
                    ],
                    pagination: { enabled: true, pageSize: 10, pageSizeOptions: [10, 25] },
                    selection: { enabled: true, mode: 'multiple', label: 'Seleccionar artículo' },
                    rowActions: [
                        {
                            id: 'edit',
                            label: 'Editar',
                            icon: 'edit',
                            hrefTemplate: '/admin/blog/articulos/{articleId}/editor?articleId={articleId}',
                        },
                    ],
                },
            },
            articleStatusCell: {
                id: 'articleStatusCell',
                type: 'generic-cell',
                config: {
                    id: 'statusCell',
                    value: 'published',
                    format: 'text',
                    componentIds: ['statusBadge'],
                    separator: ', ',
                },
            },
            articleBody: {
                id: 'articleBody',
                type: 'generic-rich-text',
                config: {
                    fieldId: 'body',
                    provider: 'quill',
                    format: 'quill-delta-json',
                    label: 'Contenido',
                    toolbar: ['bold', 'italic', 'heading', 'bulletList', 'link', 'clean'],
                    sanitizerPolicyId: 'trusted-authors',
                },
            },
            articlePreview: {
                id: 'articlePreview',
                type: 'generic-component-preview',
                config: {
                    label: 'Preview',
                    description: 'Renderiza el árbol avanzado actual.',
                    source: {
                        type: 'scope',
                        path: 'fields.componentTreeJson.value',
                        fallback: [
                            {
                                id: 'previewFallback',
                                type: 'text',
                                config: {
                                    tag: 'p',
                                    text: 'Agrega JSON válido.',
                                },
                            },
                        ],
                    },
                    allowedTypes: ['container', 'text', 'generic-rich-text', 'button'],
                    maxComponents: 40,
                    emptyText: 'Sin JSON.',
                    invalidText: 'JSON inválido.',
                    classes: 'previewShell',
                    previewClasses: 'previewBody',
                },
            },
            articleAssets: {
                id: 'articleAssets',
                type: 'generic-file-dropzone',
                config: {
                    fieldId: 'assets',
                    label: 'Archivos',
                    accept: 'image/*,.pdf',
                    maxFileSizeBytes: 5242880,
                    multiple: true,
                    required: true,
                    dropLabel: 'Arrastra archivos',
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects unsafe or malformed generic content-builder primitive payloads', () => {
        const invalid = createComponentsPayload({
            articleTable: {
                id: 'articleTable',
                type: 'generic-table',
                config: {
                    credentialRef: 'ssm:/not-for-browser',
                    columns: [{ id: 'title', onClick: 'alert(1)' }],
                    rowActions: [{ id: 'edit', label: '' }],
                },
            },
            articleBody: {
                id: 'articleBody',
                type: 'generic-rich-text',
                config: {
                    fieldId: 'body',
                    provider: 'script',
                },
            },
            articleAssets: {
                id: 'articleAssets',
                type: 'generic-file-dropzone',
                config: {
                    fieldId: 'assets',
                    maxFileSizeBytes: 'large',
                },
            },
            articlePreview: {
                id: 'articlePreview',
                type: 'generic-component-preview',
                config: {
                    source: {
                        type: 'scope',
                        path: 'fields.componentTreeJson.value',
                        fallback: [
                            {
                                id: 'previewFallback',
                                type: 'button',
                                eventInstructions: 'runtimeApi:deleteEverything',
                                config: {
                                    label: 'Unsafe',
                                },
                            },
                        ],
                    },
                    allowedTypes: ['modal'],
                    maxComponents: 500,
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('rejects malformed qr-code payloads', () => {
        const invalid = createComponentsPayload({
            mfaSetupQr: {
                id: 'mfaSetupQr',
                type: 'qr-code',
                config: {
                    value: 'qr-payload',
                    size: 0,
                    margin: -1,
                    errorCorrectionLevel: 'Z',
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('rejects malformed generic-card action configs', () => {
        const invalid = createComponentsPayload({
            badActionCard: {
                id: 'badActionCard',
                type: 'generic-card',
                config: {
                    variant: 'feature',
                    title: 'User',
                    actions: [
                        {
                            label: '',
                            iconPosition: 'left',
                        },
                    ],
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('accepts explicit loopConfig bindings in components payloads', () => {
        const valid = createComponentsPayload({
            socialLinkTemplate: {
                id: 'socialLinkTemplate',
                type: 'link',
                config: {
                    id: 'socialLinkTemplate',
                    href: '#',
                    text: '',
                    ariaLabel: '',
                },
            },
            socialLinks: {
                id: 'socialLinks',
                type: 'container',
                loopConfig: {
                    source: 'var',
                    path: 'socialLinks',
                    templateId: 'socialLinkTemplate',
                    idPrefix: 'socialLink',
                    view: {
                        filters: [
                            {
                                path: 'label',
                                op: 'contains',
                                value: { source: 'queryParam', key: 'q' },
                                ignoreValues: [''],
                            },
                        ],
                    },
                    bindings: [
                        {
                            to: 'config.href',
                            sources: ['href', 'url', { from: 'value', transform: 'navigationHref' }],
                        },
                        {
                            to: 'config.href',
                            sources: [{ from: 'slug', transform: 'uriComponent' }],
                            prefix: '/blog/',
                            suffix: '#article',
                        },
                        {
                            to: 'config.text',
                            sources: ['icon', { from: 'labelKey', transform: 'i18nKey' }, { from: 'label', transform: 'locale' }],
                        },
                    ],
                },
                config: {
                    tag: 'div',
                    components: [],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects loopConfig bindings with unknown transforms', () => {
        const invalid = createComponentsPayload({
            badLoop: {
                id: 'badLoop',
                type: 'container',
                loopConfig: {
                    source: 'i18n',
                    path: 'items',
                    templateId: 'itemTemplate',
                    bindings: [
                        {
                            to: 'config.text',
                            sources: [{ from: 'label', transform: 'unknownTransform' }],
                        },
                    ],
                },
                config: {
                    tag: 'div',
                    components: [],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('rejects retired feature-card and testimonial-card payloads', () => {
        const invalid = createComponentsPayload({
            oldFeatureCard: {
                id: 'oldFeatureCard',
                type: 'feature-card',
                config: {},
            },
            oldTestimonialCard: {
                id: 'oldTestimonialCard',
                type: 'testimonial-card',
                config: {},
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('accepts textarea input payloads', () => {
        const valid = createComponentsPayload({
            messageField: {
                id: 'messageField',
                type: 'input',
                config: {
                    fieldId: 'message',
                    controlType: 'textarea',
                    rows: 6,
                    validation: [{ type: 'minLength', value: 20 }],
                },
            },
        });

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts file input payloads for draft-configured uploads', () => {
        const valid = createComponentsPayload({
            heroImageField: {
                id: 'heroImageField',
                type: 'input',
                eventInstructions: 'uploadPublicImage:heroImageUpload,event.eventData.value,hero-image,hero,1600,1600',
                config: {
                    fieldId: 'heroImageFile',
                    controlType: 'file',
                    accept: 'image/*',
                    helperText: 'Select an image to upload.',
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts select input payloads with draft-owned dropdown presentation config', () => {
        const valid = createComponentsPayload({
            matterTypeField: {
                id: 'matterTypeField',
                type: 'input',
                config: {
                    fieldId: 'matterType',
                    controlType: 'select',
                    fieldClasses: 'ank-width-100per',
                    inputClasses: 'formInput formSelectTrigger',
                    dropdownTriggerClasses: 'ank-width-100per ank-display-flex ank-alignItems-center ank-justifyContent-spaceBetween ank-gap-12px',
                    dropdownIndicatorText: '▾',
                    dropdownIndicatorClasses: 'ank-display-inlineFlex ank-alignItems-center',
                    dropdownTriggerTextConfig: {
                        classes: 'ank-display-block ank-flex-1 ank-overflow-hidden formSelectTriggerText',
                    },
                    dropdownConfig: {
                        classes: 'formDropdown',
                        menuContainerClasses: 'formDropdownMenu',
                        menuRole: 'listbox',
                        itemRole: 'option',
                        triggerRole: 'combobox',
                        overlayMatchWidth: 'origin',
                        overlayOffsetY: 8,
                    },
                    options: [
                        { value: 'contract-review', label: 'Contract review' },
                        { value: 'corporate-advisory', label: 'Corporate advisory' },
                    ],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts interaction scopes with field-scoped auto-submit config', () => {
        const valid = createComponentsPayload({
            catalogControls: {
                id: 'catalogControls',
                type: 'interaction-scope',
                config: {
                    scopeId: 'pokemonCatalogView',
                    tag: 'form',
                    autoSubmit: {
                        enabled: true,
                        enabledFieldId: 'autoSearch',
                        eventNames: ['valueChanged'],
                        fieldIds: ['type', 'attack', 'sort', 'pageSize'],
                    },
                    submitEventInstructions: 'navigateWithScopeQuery:/,#pokemon-grid,type=values.type,move=values.attack,page=1',
                    components: ['filterTypeInput'],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts switch inputs and autocomplete options', () => {
        const valid = createComponentsPayload({
            catalogSearch: {
                id: 'catalogSearch',
                type: 'input',
                config: {
                    fieldId: 'pokemon',
                    controlType: 'text',
                    inputType: 'search',
                    autocompleteMinLength: 3,
                    autocompleteMaxOptions: 20,
                    autocompleteMatchMode: 'startsWith',
                    autocompleteOptions: {
                        source: 'var',
                        path: 'remote.pokemon.index.items',
                        fallback: [
                            { value: 'bulbasaur', label: 'Bulbasaur' },
                            { value: 'charmander', label: 'Charmander' },
                        ],
                    },
                },
            },
            publishAtInput: {
                id: 'publishAtInput',
                type: 'input',
                config: {
                    fieldId: 'publishAt',
                    controlType: 'text',
                    inputType: 'datetime-local',
                },
            },
            attackFilter: {
                id: 'attackFilter',
                type: 'input',
                config: {
                    fieldId: 'move',
                    controlType: 'select',
                    options: {
                        source: 'var',
                        path: 'remote.pokemon.moveOptions.items',
                        fallback: [{ value: 'all', label: 'Todos' }],
                    },
                },
            },
            autoSearchSwitch: {
                id: 'autoSearchSwitch',
                type: 'input',
                config: {
                    fieldId: 'autoSearch',
                    controlType: 'switch',
                    value: true,
                    label: 'Auto search',
                    fieldClasses: 'autoSearchSwitch',
                    inputClasses: 'autoSearchSwitchInput',
                    switchTrackClasses: 'autoSearchSwitchTrack',
                    switchTrackActiveClasses: 'autoSearchSwitchTrackActive',
                    switchThumbClasses: 'autoSearchSwitchThumb',
                    switchThumbActiveClasses: 'autoSearchSwitchThumbActive',
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts search-box payloads with authored suggestions and trigger config', () => {
        const valid = createComponentsPayload({
            headerSearch: {
                id: 'headerSearch',
                type: 'search-box',
                config: {
                    minLength: 1,
                    debounceMs: 0,
                    collapsed: true,
                    triggerIcon: 'search',
                    closeIcon: 'arrow_back',
                    triggerAriaLabel: 'Open search',
                    closeAriaLabel: 'Close search',
                    resultItemClasses: 'search-result-item',
                    statusItemClasses: 'search-status-item',
                    suggestions: [
                        { id: 'services', label: 'Services', href: '/services' },
                        { id: 'contact', label: 'Contact', href: '/contact', target: '_self' },
                    ],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts accordion payloads with detail-mode authored icons', () => {
        const valid = createComponentsPayload({
            faqAccordion: {
                id: 'faqAccordion',
                type: 'accordion',
                config: {
                    renderMode: 'detail',
                    toggleIconName: 'expand_more',
                    detailMetaIconName: 'schedule',
                    detailItemIconName: 'check_circle',
                    items: [
                        {
                            id: 'faq-1',
                            title: 'Question',
                            summary: 'Short answer',
                            content: 'Long answer',
                            meta: '2 days',
                            detailItems: ['One', 'Two'],
                        },
                    ],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts stats-counter payloads with plain authored formatting fields', () => {
        const valid = createComponentsPayload({
            visitsCounter: {
                id: 'visitsCounter',
                type: 'stats-counter',
                valueInstructions: 'set:config.target,var,statsCounters.visits.target; set:config.formatMode,var,statsCounters.visits.formatMode',
                config: {
                    target: 0,
                    durationMs: 1600,
                    startOnVisible: true,
                    ariaLabel: 'Visits',
                    formatMode: 'prefix',
                    formatPrefix: '+',
                    formatSuffix: '',
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('accepts tooltip payloads with safe anchor and content fields', () => {
        const valid = createComponentsPayload({
            searchTooltip: {
                id: 'searchTooltip',
                type: 'tooltip',
                valueInstructions: 'set:config.content,i18n,actions.search,Search',
                config: {
                    for: 'search-button',
                    content: 'Search',
                    position: 'top',
                    trigger: 'both',
                    showDelayMs: 120,
                    hideDelayMs: 80,
                    surfaceClasses: 'tooltip-surface',
                    arrowClasses: 'tooltip-arrow',
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects stats-counter payloads with temporary config fields', () => {
        const invalid = createComponentsPayload({
            avgTimeCounter: {
                id: 'avgTimeCounter',
                type: 'stats-counter',
                config: {
                    target: 120,
                    rawTarget: 300,
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('accepts tab-group payloads with split-detail authored icons', () => {
        const valid = createComponentsPayload({
            processTabs: {
                id: 'processTabs',
                type: 'tab-group',
                config: {
                    layout: 'split-detail',
                    detailMetaIconName: 'schedule',
                    detailItemIconName: 'check_circle',
                    tabs: [
                        {
                            id: 'step-1',
                            label: 'Step 1',
                            summary: 'Summary',
                            content: 'Details',
                            meta: '48 hours',
                            detailItems: ['First action'],
                        },
                    ],
                },
            },
        }, TEST_DOMAIN);

        expect(isComponentsPayload(valid)).toBeTrue();
    });

    it('rejects invalid input payload shape', () => {
        const invalid = createComponentsPayload({
            brokenField: {
                id: 'brokenField',
                type: 'input',
                config: {
                    controlType: 'text',
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('rejects generic-card payloads with runtime-only fields', () => {
        const invalid = createComponentsPayload({
            serviceCardTemplate: {
                id: 'serviceCardTemplate',
                type: 'generic-card',
                config: {
                    variant: 'feature',
                    title: 'Launch faster',
                    onCta: 'not-allowed-in-json',
                },
            },
        });

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('rejects duplicate component ids in the same payload array', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: TEST_DOMAIN,
            components: [
                {
                    id: 'duplicate',
                    type: 'text',
                    config: { text: 'One' },
                },
                {
                    id: 'duplicate',
                    type: 'text',
                    config: { text: 'Two' },
                },
            ],
        };

        expect(isComponentsPayload(invalid)).toBeFalse();
    });

    it('validates variables payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                a: 1,
                appIdentity: {
                    identifier: 'zoolandingpagecommx',
                    name: 'Zoo Landing Page',
                    description: 'Draft-driven landing page.',
                },
                ui: {
                    contact: {
                        whatsappPhone: '+525522699563',
                        whatsappMessageKey: 'ui.contact.whatsappMessage',
                        faqMessageKey: 'ui.sections.faq.subtitle',
                        finalCtaMessageKey: 'hero.subtitle',
                    },
                },
            },
            computed: { b: 2 },
        };
        expect(isVariablesPayload(valid)).toBeTrue();
    });

    it('accepts variables payloads without site-owned metadata', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                ui: {
                    modals: {
                        _default: {
                            closeOnBackdrop: true,
                        },
                    },
                },
                statsCounters: {
                    visits: {
                        target: 12450,
                    },
                },
            },
        };

        expect(isVariablesPayload(valid)).toBeTrue();
    });

    it('rejects invalid variables.appIdentity shape', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                appIdentity: {
                    identifier: 123,
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid optional variables.ui.contact message keys', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                ui: {
                    contact: {
                        whatsappPhone: '+525522699563',
                        faqMessageKey: 123,
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid variables.ui.contact shape', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                ui: {
                    contact: {
                        whatsappPhone: '',
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });
    it('accepts valid variables.statsCounters shape', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                statsCounters: {
                    visits: {
                        target: 12450,
                        durationMs: 1600,
                        formatPrefix: '+',
                        formatMode: 'number',
                        formatSuffix: '',
                    },
                    cta: {
                        target: 370,
                        durationMs: 1800,
                        formatMode: 'percent',
                        formatSuffix: '',
                    },
                    avgTime: {
                        target: 312,
                        durationMs: 2000,
                        min: 120,
                        max: 9999,
                        formatMode: 'suffix',
                        formatSuffix: 's',
                    },
                },
            },
        };

        expect(isVariablesPayload(valid)).toBeTrue();
    });

    it('accepts valid variables.theme shape', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                theme: {
                    defaultMode: 'dark',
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
                    ui: {
                        modalAccentColor: 'secondaryAccentColor',
                        legalModalAccentColor: 'secondaryAccentColor',
                        demoModalAccentColor: 'accentColor',
                    },
                },
            },
        };

        expect(isVariablesPayload(valid)).toBeTrue();
    });

    it('accepts valid variables.ui.modals shape', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                socialLinks: [
                    {
                        url: 'https://example.com/facebook',
                        icon: '📘',
                        labelKey: 'footer.social.facebook.label',
                        ariaLabelKey: 'footer.social.facebook.ariaLabel',
                    },
                ],
                ui: {
                    contact: {
                        whatsappPhone: '+525522699563',
                    },
                    modals: {
                        _default: {
                            closeOnBackdrop: true,
                            showCloseButton: true,
                            panelClasses: 'modal-shell',
                            closeButtonClasses: 'modal-close-btn',
                        },
                        'terms-of-service': {
                            size: 'lg',
                            ariaLabelKey: 'footer.legal.terms.title',
                            showCloseButton: true,
                            panelDialogClasses: 'modal-panel-dialog',
                        },
                        'data-use': {
                            size: 'md',
                            ariaLabel: 'Data Use',
                            closeOnBackdrop: true,
                            accentColor: 'secondaryAccentColor',
                            ariaDescribedBy: 'data-use-description',
                        },
                    },
                    toast: {
                        hostClasses: 'toast-host',
                        itemClasses: 'toast-item',
                        hoveredItemClasses: 'toast-hovered',
                        levelSuccessClasses: 'toast-success',
                        iconSurfaceClasses: 'toast-icon-surface',
                        progressBarSurfaceClasses: 'toast-progress-surface',
                        iconErrorClasses: 'toast-icon-error-anim',
                        dismissButtonClasses: 'toast-dismiss',
                    },
                },
            },
        };

        expect(isVariablesPayload(valid)).toBeTrue();
    });

    it('rejects variables.theme with missing palette keys', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                theme: {
                    palettes: {
                        light: {
                            bgColor: '#ffffff',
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
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects variables.theme with invalid defaultMode', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                theme: {
                    defaultMode: 'sepia',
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
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid variables.ui.modals shape', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                ui: {
                    modals: {
                        'terms-of-service': {
                            size: 'xl',
                        },
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid variables.socialLinks shape', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                socialLinks: [
                    {
                        icon: '📘',
                    },
                ],
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid variables.statsCounters shape', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                statsCounters: {
                    visits: {
                        target: 'not-a-number',
                        durationMs: 1600,
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects invalid statsCounters min/max values', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                statsCounters: {
                    avgTime: {
                        target: 312,
                        min: 'bad-min',
                        max: 9999,
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('rejects non-string formatPrefix in statsCounters', () => {
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            variables: {
                statsCounters: {
                    visits: {
                        target: 100,
                        formatPrefix: 123,
                    },
                },
            },
        };

        expect(isVariablesPayload(invalid)).toBeFalse();
    });

    it('validates angora combos payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            combos: { btn: ['ank-p-1rem'] },
        };
        const invalid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            combos: { btn: 'ank-p-1rem' },
        };

        expect(isAngoraCombosPayload(valid)).toBeTrue();
        expect(isAngoraCombosPayload(invalid)).toBeFalse();
    });

    it('validates i18n payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            lang: 'es',
            dictionary: { hero: { title: 'Hola' } },
        };
        expect(isI18nPayload(valid)).toBeTrue();
    });

    it('accepts runtime bundles with a null route', () => {
        const palette = {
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
        };
        const components = createComponentsPayload({
            root: {
                id: 'root',
                type: 'container',
                config: { components: [] },
            },
        }, TEST_DOMAIN);

        expect(isRuntimeBundlePayload({
            version: 1,
            domain: TEST_DOMAIN,
            pageId: 'default',
            sourceStage: 'published',
            lang: 'en',
            route: null,
            siteConfig: {
                version: 1,
                domain: TEST_DOMAIN,
                defaultPageId: 'default',
                routes: [{ path: '/', pageId: 'default' }],
                site: {
                    appIdentity: {
                        identifier: 'previewexampletest',
                        name: 'Preview',
                    },
                    theme: {
                        palettes: {
                            light: palette,
                            dark: palette,
                        },
                    },
                    i18n: {
                        defaultLanguage: 'es',
                        supportedLanguages: ['es', 'en'],
                    },
                },
            },
            pageConfig: {
                version: 1,
                pageId: 'default',
                domain: TEST_DOMAIN,
                rootIds: ['root'],
            },
            components,
            i18n: {
                version: 1,
                pageId: 'default',
                domain: TEST_DOMAIN,
                lang: 'en',
                dictionary: {},
            },
        })).toBeTrue();
    });

    it('validates seo payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            title: { es: 'Titulo', en: 'Title' },
            description: 'Landing page description',
            canonical: 'https://zoolandingpage.com.mx/',
            keywords: {
                es: ['landing page', 'seo tecnico'],
                en: ['landing page', 'technical seo'],
            },
            robots: { default: 'index,follow,max-image-preview:large' },
        };
        expect(isSeoPayload(valid)).toBeTrue();
    });

    it('accepts only the explicit page-level canonical suppression mode', () => {
        expect(isSeoPayload({ canonicalMode: 'none' })).toBeTrue();
        expect(isSeoPayload({ canonicalMode: 'auto' })).toBeFalse();
        expect(isSeoPayload({ canonicalMode: false })).toBeFalse();
        expect(isPageConfigPayload({
            version: 1,
            pageId: 'article',
            domain: 'zoolandingpage.com.mx',
            rootIds: ['article'],
            seo: { canonicalMode: 'none' },
        })).toBeTrue();
    });


    it('validates only the explicit pagination canonical shape', () => {
        const paginationCanonical = {
            pageParam: 'pagina', pageSizeParam: 'porPagina', defaultPageSize: 6,
            collectionPath: 'contentHub.publicArticles.items',
        };
        expect(isSeoPayload({ paginationCanonical })).toBeTrue();
        for (const invalid of [null, false, {},
            { ...paginationCanonical, pageParam: '' },
            { ...paginationCanonical, pageParam: 'bad key' },
            { ...paginationCanonical, pageSizeParam: 'pagina' },
            { ...paginationCanonical, defaultPageSize: 0 },
            { ...paginationCanonical, defaultPageSize: -1 },
            { ...paginationCanonical, defaultPageSize: 1.5 },
            { ...paginationCanonical, defaultPageSize: Infinity },
            { ...paginationCanonical, defaultPageSize: '6' },
            { ...paginationCanonical, collectionPath: '' },
            { ...paginationCanonical, collectionPath: 'items[0]' },
            { ...paginationCanonical, filters: [] },
        ]) expect(isSeoPayload({ paginationCanonical: invalid })).withContext(JSON.stringify(invalid)).toBeFalse();
    });

    it('rejects seo payloads with invalid localized keywords', () => {
        const invalid = {
            keywords: {
                en: ['valid', 123],
            },
        };

        expect(isSeoPayload(invalid)).toBeFalse();
    });

    it('validates structured data payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            entries: [],
        };
        expect(isStructuredDataPayload(valid)).toBeTrue();
    });

    it('validates language overrides as lists of JSON-LD objects, including an explicit empty override', () => {
        const entries = [{ '@type': 'WebPage' }];
        expect(isStructuredDataPayload({ entries, entriesByLanguage: { 'en-US': entries, zh: [] } })).toBeTrue();
        for (const entriesByLanguage of [[], null, { en: [null] }, { en: [{}, 'text'] }, { 'bad.locale': entries }]) {
            expect(isStructuredDataPayload({ entries, entriesByLanguage })).toBeFalse();
        }
    });

    it('validates analytics config payloads', () => {
        const valid = {
            version: 1,
            pageId: 'default',
            domain: 'zoolandingpage.com.mx',
            sectionIds: ['home'],
            scrollMilestones: [10, 20],
            events: {
                page_view: 'page_view',
            },
            categories: {
                navigation: 'navigation',
            },
            quickStats: {
                pageView: {
                    event: 'page_view',
                    path: 'metrics.pageViews',
                    by: 1,
                },
                events: [
                    { name: 'cta_click', path: 'metrics.ctaClicks', by: 1 },
                ],
            },
        };
        expect(isAnalyticsConfigPayload(valid)).toBeTrue();
    });
});
