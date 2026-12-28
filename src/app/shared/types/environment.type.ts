export type TQaTarget = {
    readonly id: string;
    readonly label: string;
    readonly type: 'text' | 'link' | 'button' | 'interaction-scope';
};

export type TQaPage = {
    readonly path: string;
    readonly pageId: string;
    readonly alias: string;
    readonly label: string;
    readonly targets: readonly TQaTarget[];
};

export type TQaPreview = {
    readonly mode: 'local' | 'testing';
    readonly origin: string;
    readonly portal: string;
    readonly domain: string;
    readonly project: string;
    readonly pages: readonly TQaPage[];
};

// Only the local rehearsal has a compiled project. Hosted testing resolves one per request.
export type TQaSettings = (TQaPreview & { readonly mode: 'local' }) | {
    readonly mode: 'testing';
    readonly origin: string;
    readonly portal: string;
};

export type TEnvironment = {
    readonly production: boolean;
    readonly development: boolean;
    readonly qaPreview?: TQaSettings;
    readonly apiUrl: string;
    readonly apiProxyUrl?: string;
    readonly apiProxyTestUrl?: string;
    readonly configApiUrl: string;
    readonly configApiRuntimeFallbackUrl?: string;
    readonly configApiServerFallbackUrl?: string;
    readonly configApiRuntimeFallbackUrls?: Partial<Record<'dev' | 'test' | 'production', string>>;
    readonly configApiServerFallbackUrls?: Partial<Record<'dev' | 'test' | 'production', string>>;
    readonly drafts: {
        readonly enabled: boolean;
        readonly basePath: string;
    };
};
