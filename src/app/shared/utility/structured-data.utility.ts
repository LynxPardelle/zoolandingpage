import { getLocaleCandidates, normalizeLocaleCode } from '../i18n/locale.utils';
import type { TStructuredDataPayload } from '../types/config-payloads.types';

/** Each translation owns its complete list. Never fall back to a different language's first entry. */
export function resolveStructuredDataEntries(payload: TStructuredDataPayload | null | undefined, lang: string) {
    const overrides = payload?.entriesByLanguage;
    if (overrides) {
        for (const candidate of getLocaleCandidates(lang)) {
            const key = Object.keys(overrides).find(locale => normalizeLocaleCode(locale) === candidate);
            if (key !== undefined) return overrides[key];
        }
    }
    return payload?.entries;
}
