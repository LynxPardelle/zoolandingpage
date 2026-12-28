import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { StructuredDataService } from './structured-data.service';
import { VariableStoreService } from './variable-store.service';

describe('StructuredDataService', () => {
  let service: StructuredDataService;
  let variables: VariableStoreService;
  let doc: Document;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('structured-data');

    TestBed.configureTestingModule({
      providers: [
        StructuredDataService,
        VariableStoreService,
        { provide: DOCUMENT, useValue: doc },
      ],
    });

    service = TestBed.inject(StructuredDataService);
    variables = TestBed.inject(VariableStoreService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('updates existing JSON-LD entries when runtime variables change', () => {
    variables.setRuntimeValue('remote.pokemon.selected', {
      items: [{ name: 'pikachu', image: 'https://example.com/pikachu.png' }],
    });

    const entries = [{
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: '{{var:remote.pokemon.selected.items.0.name|titleCase}}',
      image: '{{var:remote.pokemon.selected.items.0.image}}',
    }];

    service.applyEntries(entries, 'sd:test');
    variables.setRuntimeValue('remote.pokemon.selected', {
      items: [{ name: 'charizard', image: 'https://example.com/charizard.png' }],
    });
    service.applyEntries(entries, 'sd:test');

    const scripts = doc.head.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts.length).toBe(1);
    expect(JSON.parse((scripts[0] as HTMLScriptElement).text)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'Charizard',
      image: 'https://example.com/charizard.png',
    });
  });

  it('reuses a server-owned article script during hydration instead of duplicating it', () => {
    const existing = doc.createElement('script');
    existing.type = 'application/ld+json';
    existing.setAttribute('data-zlp-structured-data-key', 'sd:bootstrap:0');
    existing.text = JSON.stringify({ '@type': 'BlogPosting', headline: 'Article', image: 'https://example.com/cover.webp' });
    doc.head.appendChild(existing);

    service.applyEntries([{ '@type': 'BlogPosting', headline: 'Article', image: 'https://example.com/cover.webp' }]);

    expect(doc.head.querySelectorAll('script[type="application/ld+json"]').length).toBe(1);
    expect(doc.head.querySelector('script[type="application/ld+json"]')).toBe(existing);
    expect(JSON.parse(existing.text).image).toBe('https://example.com/cover.webp');
  });

  it('removes extra server entries on first render when the browser locale has fewer entries', () => {
    for (const key of ['sd:bootstrap:0', 'sd:bootstrap:1', 'other:0']) {
      const script = doc.createElement('script');
      script.type = 'application/ld+json';
      script.setAttribute('data-zlp-structured-data-key', key);
      doc.head.appendChild(script);
    }
    service.applyEntries([{ '@type': 'WebPage', name: 'English' }]);
    expect(doc.head.querySelectorAll('script[type="application/ld+json"]').length).toBe(2);
    expect(doc.head.querySelector('[data-zlp-structured-data-key="sd:bootstrap:1"]')).toBeNull();
    expect(doc.head.querySelector('[data-zlp-structured-data-key="other:0"]')).not.toBeNull();
  });

  it('escapes HTML-sensitive characters in JSON-LD script text', () => {
    service.applyEntries([{
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: '</script><script>alert(1)</script>',
      description: 'A & B > C',
    }], 'sd:test');

    const script = doc.head.querySelector('script[type="application/ld+json"]') as HTMLScriptElement;
    expect(script.text).not.toContain('</script>');
    expect(script.text).toContain('\\u003c/script\\u003e');
    expect(JSON.parse(script.text).description).toBe('A & B > C');
  });
});
