/** A missing locale must use the caller's language query, never another locale's canonical. */
export function localizedAlternateUrl(canonical: unknown, language: string, baseUrl: string): string | null {
    if (!canonical || typeof canonical !== 'object' || Array.isArray(canonical)) return null;
    const value = (canonical as Record<string, unknown>)[language];
    if (typeof value !== 'string' || !value.trim() || value.includes('{{')) return null;
    try {
        const url = new URL(value.trim(), baseUrl);
        return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}
