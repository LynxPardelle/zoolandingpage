import { TestBed } from '@angular/core/testing';
import { PLATFORM_ID, REQUEST } from '@angular/core';
import { setTestBrowserUrl } from '@/test-browser-state';
import { LanguageService } from './language.service';

const setBrowserUrl = setTestBrowserUrl;

describe('LanguageService', () => {
    let service: LanguageService;

    beforeEach(() => {
        TestBed.resetTestingModule();
        localStorage.clear();
        document.cookie = 'zlp_lang=; Path=/; Max-Age=0; SameSite=Lax';
        setBrowserUrl('/context.html');
        TestBed.configureTestingModule({
            providers: [
                LanguageService,
                { provide: PLATFORM_ID, useValue: 'browser' },
            ]
        });

        service = TestBed.inject(LanguageService);
    });

    afterEach(() => {
        setBrowserUrl('/context.html');
        TestBed.resetTestingModule();
    });

    it('should support arbitrary dialects declared by the draft', () => {
        service.configureLanguages(['es', 'pt-BR', 'zh-Hant'], {
            defaultLanguage: 'pt-BR',
            requestedLanguage: 'pt-br'
        });

        expect(service.currentLanguage()).toBe('pt-BR');
        expect(service.getAvailableLanguages()).toEqual(['es', 'pt-BR', 'zh-Hant']);
        expect(service.languageLabel()).toBe('PT-BR');
    });

    it('keeps the requested URL language before draft languages are configured', () => {
        TestBed.resetTestingModule();
        localStorage.clear();
        setBrowserUrl('/mi-cuenta?draftDomain=zoositioweb.com.mx&lang=es');
        TestBed.configureTestingModule({
            providers: [
                LanguageService,
                { provide: PLATFORM_ID, useValue: 'browser' },
            ],
        });

        const bootstrapService = TestBed.inject(LanguageService);

        expect(bootstrapService.currentLanguage()).toBe('es');
        expect(bootstrapService.getRequestedLanguagePreference()).toBe('es');
    });

    it('should fall back to the only draft language when a requested language is unavailable', () => {
        service.configureLanguages(['it'], {
            defaultLanguage: 'it',
            requestedLanguage: 'en'
        });

        expect(service.currentLanguage()).toBe('it');
        expect(service.nextLanguage()).toBe('it');

        service.toggleLanguage();

        expect(service.currentLanguage()).toBe('it');
    });

    it('persists user-selected language in the URL and cookie for reload-safe SSR', () => {
        setBrowserUrl('/home?draftDomain=example.com');
        const replaceState = spyOn(window.history, 'replaceState').and.callThrough();
        spyOn<any>(service, 'parseCurrentBrowserUrl').and.returnValue(new URL('http://localhost/home?draftDomain=example.com'));
        service.configureLanguages(['es', 'en'], {
            defaultLanguage: 'es',
            requestedLanguage: 'en'
        });
        setBrowserUrl('/home?draftDomain=example.com');

        service.setLanguage('es');

        expect(service.currentLanguage()).toBe('es');
        expect(replaceState.calls.mostRecent().args[2]).toBe('/home?draftDomain=example.com&lang=es');
        expect(document.cookie).toContain('zlp_lang=es');
    });

    it('uses a fixed route language transiently and restores the saved ordinary-route preference', () => {
        setBrowserUrl('/soft-landing-china/eng?lang=zh');
        document.cookie = 'zlp_lang=es; Path=/; SameSite=Lax';
        const saveLanguage = spyOn<any>(service, '_saveLanguage').and.callThrough();

        service.configureLanguages(['es', 'en', 'zh'], {
            defaultLanguage: 'es',
            requestedLanguage: 'zh',
            routeLanguage: 'en',
        } as any);

        expect(service.currentLanguage()).toBe('en');
        expect(saveLanguage).not.toHaveBeenCalled();
        expect(document.cookie).toContain('zlp_lang=es');

        setBrowserUrl('/servicios');
        service.configureLanguages(['es', 'en', 'zh'], {
            defaultLanguage: 'es',
        } as any);

        expect(service.currentLanguage()).toBe('es');
        expect(document.cookie).toContain('zlp_lang=es');
    });

    it('renders the canonical language regardless of prior preferences and preserves campaign parameters', () => {
        const opts = { defaultLanguage: 'es', requestedLanguage: 'en', urlLanguageOnly: true };
        const languages = ['es', 'en', 'zh'];
        document.cookie = 'zlp_lang=zh; Path=/; SameSite=Lax';
        setBrowserUrl('/servicios?utm_source=test#inicio');
        service.configureLanguages(languages, opts);
        expect(service.currentLanguage()).toBe('es');
        expect(document.cookie).toContain('zlp_lang=zh');
        service.setLanguage('en');
        expect(location.search).toBe('?utm_source=test&lang=en');
        service.setLanguage('es');
        expect(location.search + location.hash).toBe('?utm_source=test#inicio');
        setBrowserUrl('/servicios?lang=zh');
        service.configureLanguages(languages, opts);
        expect(service.currentLanguage()).toBe('zh');
        service.configureLanguages(languages, { ...opts, routeLanguage: 'en' });
        service.setLanguage('es');
        expect(service.currentLanguage()).toBe('en');
        setBrowserUrl('/servicios?lang=de');
        service.configureLanguages(languages, opts);
        expect(service.currentLanguage()).toBe('es');
        service.configureLanguages(languages, { defaultLanguage: 'es', requestedLanguage: 'en' });
        expect(service.currentLanguage()).toBe('en');
    });

    for (const [query, expected] of [['', 'es'], ['?lang=en', 'en'], ['?lang=zh', 'zh']]) {
        it(`uses the SSR request URL over the cookie in URL mode (${expected})`, () => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [
                    { provide: PLATFORM_ID, useValue: 'server' },
                    { provide: REQUEST, useValue: new Request('https://example.com/services' + query, {
                        headers: { cookie: 'zlp_lang=en' },
                    }) },
                ],
            });
            const ssr = TestBed.inject(LanguageService);
            ssr.configureLanguages(['es', 'en', 'zh'], {
                defaultLanguage: 'es', urlLanguageOnly: true, requestedLanguage: 'zh',
            });
            expect(ssr.currentLanguage()).toBe(expected);
        });
    }

    it('reads the SSR language preference from the request URL', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                LanguageService,
                { provide: PLATFORM_ID, useValue: 'server' },
                {
                    provide: REQUEST,
                    useValue: new Request('https://example.zoolandingpage.com.mx/home?lang=es'),
                },
            ],
        });

        const serverService = TestBed.inject(LanguageService);

        expect(serverService.getRequestedLanguagePreference()).toBe('es');
    });
});
