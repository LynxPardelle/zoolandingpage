# Google Ads, Search Console, and SEO Runtime

This guide covers draft-owned Google tag, Google Ads conversion, Search Console, robots, sitemap, and consent settings.

## Consent before loading GA4

For a public site using only GA4 with an opt-in prompt, set `runtime.analytics` to `{ "enabled": false }` and add `runtime.consentMeasurement` with the public web stream `measurementId` and a local, single-segment `privacyPath` that matches a published route. Omit all other Google tags and host overrides. Disable enhanced measurement in the web stream to avoid automatic outbound URLs, form events and redundant page views. The general Google tag configuration below loads through SSR independently of the analytics switch.

The optional module runs measurement only at the exact HTTPS site domain after the visitor accepts. The Cookies control reopens the choice. Refusing measurement leaves contact and booking available. Only public catalog paths and supported languages may appear in page locations. Use approved source and medium values in `private-measurement.ts` and neutral campaign codes such as `mx01` or `c001`. Unknown values and free-text fields are dropped.

Configure `ctaTargets.calendlyUrl` in the shared variables for an inline booking dialog. The widget loads on demand, including in preview. A direct external link remains available if the embed fails. The events are `whatsapp_click`, `appointment_open` and `appointment_booked`. Only a confirmation message from the active Calendly frame triggers the booking event. Reservations made outside that dialog and completed message exchanges require separate evidence.

Use an HTTPS anchor to `wa.me`, `api.whatsapp.com` or `web.whatsapp.com` for `whatsapp_click`. The event counts clicks on these links after consent. Buttons that open a window programmatically through `openWhatsApp`, `openFaqCtaWhatsApp` or `openFinalCtaWhatsApp` are outside this event's scope. No phone number, message or destination URL goes into the event.

### Optional calculator events

Use these fixed classes only on a public calculator that mounts a new result after a valid final submit and removes it on reset. Keep enhanced measurement off. The controller observes structure and visibility after consent and forwards only fixed event names and the filtered page context.

| Element | Event | Trigger |
| --- | --- | --- |
| `form.measure-calculator` | `calculator_view` | At least 10% of the form enters the viewport in a visible tab, once per mount while consent is active. |
| Same form | `calculator_start` | First user input, change or submission per attempt, including continuing with defaults. Going back retains the attempt. |
| `.measure-result` inside the form | `calculator_complete` | The result appears after submission. Validation failures and intermediate steps leave it absent. |
| `.measure-estimate` inside the result | `calculator_result_view` | At least 10% of the estimate enters the visible viewport, once per completed calculation. |
| `a.measure-contact` inside the result | `calculator_whatsapp_click` | A visitor clicks the result's WhatsApp link. This is a subset of `whatsapp_click`. Count the click once in totals. |

An estimate already present when consent begins does not generate a completion or estimate view. Browsers without IntersectionObserver omit visibility events. Never pass form data, values, labels, result text, contact links or a scope snapshot to analytics.

## Google tag config

Add Google settings under `site-config.json.runtime.analytics.googleTag`.

For the current Zoolandingpage, Sulandingpage, and Zoosite rollout, Google Ads is expected to import or consume the linked GA4 event stream. The six configured domains currently use the central `zoositioweb.com.mx` GA4 stream (`G-QRWR768FCM`) after cross-domain measurement was configured in GA4, and they do not add physical `AW-...` Google Ads destinations. Keep `AW-...` IDs and conversion labels reserved for a future explicit direct-Ads conversion strategy.

```json
{
  "runtime": {
    "analytics": {
      "enabled": true,
      "consentUI": "none",
      "googleTag": {
        "enabled": true,
        "environments": {
          "local": false,
          "test": true,
          "production": true
        },
        "measurementIds": ["G-XXXXXXXXXX"],
        "adsIds": ["AW-XXXXXXXXXX"],
        "gtmId": "GTM-XXXXXXX",
        "sendPageView": false,
        "attribution": {
          "storage": "session",
          "ttlDays": 90
        },
        "events": {
          "whatsapp_click": {
            "name": "lead_conversion_whatsapp",
            "params": {
              "pyme_id": "identificador_de_la_pyme"
            }
          }
        },
        "conversions": {
          "whatsapp_click": {
            "sendTo": "AW-XXXXXXXXXX/CONVERSION_LABEL",
            "value": 1,
            "currency": "MXN"
          }
        }
      }
    }
  }
}
```

Notes:

- `measurementIds` accepts GA4 or Google tag IDs such as `G-...` or `GT-...`.
- `adsIds` accepts Google Ads IDs such as `AW-...`, but only use it when the site needs direct Google Ads conversion tracking instead of GA4-imported conversions.
- `gtmId` is optional and accepts `GTM-...`.
- `sendPageView` should stay `false` when the SPA sends controlled `page_view` events manually through `AnalyticsService`.
- Drafts without `googleTag.enabled: true` and at least one destination ID do not inject Google tags.
- `environments` defaults to enabled unless an environment is explicitly set to `false`.
- Event mappings can rename internal events and add static safe params. For example, map internal `whatsapp_click` to Google's `lead_conversion_whatsapp` and include a non-PII `pyme_id`.

## Analytics bridge

`AnalyticsService.track(...)` remains the internal analytics entrypoint. When Google tag config is active, the service mirrors the same internal event to `dataLayer` or `gtag` after sanitizing metadata.

The bridge currently maps:

- `page_view` to a controlled Google event with `page_title`, `page_location`, and `page_path`.
- `whatsapp_click` to the configured GA4 event name, such as `lead_conversion_whatsapp`, and any configured Google Ads conversion when direct Ads conversion tracking is intentionally enabled.

When `gtag` is available, mirrored Google events are sent with `event_callback` and a 200 ms fallback timeout. WhatsApp handlers already wait for `AnalyticsService.track(...)` before opening `wa.me`; this gives GA4-only lead events a delivery window without adding a fixed per-button delay or a direct `AW-...` tag.

The app does not wire page views by declaring `gtag` in an Angular component. `RuntimeService` emits the initial browser `page_view` and subsequent client-navigation `page_view` events through `AnalyticsService`, which then mirrors them to Google. This keeps internal analytics and GA4 aligned and avoids duplicate Router-level listeners.

`gclid`, `gbraid`, `wbraid`, and UTM parameters are captured from the URL and stored in the configured attribution storage. Those values are attached to mirrored events. Ad parameters and obvious PII query keys such as email, phone, WhatsApp phone, address, RFC, and CURP are removed from canonical URLs, Google `page_location`, `page_path`, and page-view `event_label`.

Do not send personal identifiers in event metadata, URLs, dataLayer, or conversion payloads.

## Search Console

Add Search Console settings under `site-config.json.site.searchConsole`.

```json
{
  "site": {
    "searchConsole": {
      "googleSiteVerification": "verification-token-from-google",
      "htmlFile": {
        "path": "/googleabc123.html",
        "content": "google-site-verification: googleabc123.html"
      },
      "environments": {
        "test": true,
        "production": true
      }
    }
  }
}
```

The meta tag renders in the initial SSR `<head>`. The dynamic `/google*.html` route responds with the configured `content` without requiring a physical file per client.

DNS TXT verification is still recommended for root-domain ownership. TXT records are handled in DNS/operations, not in draft JSON.

## Domain and alias overrides

Use `site.hostOverrides` when the same draft must serve different Google tags, Search Console verification, or canonical host settings per alias.

When aliases are supporting campaign or convenience domains, set their `seo.canonicalOrigin` to the primary domain instead of the alias. Example: `zoositioweb.com` and `sitiosweb.zoolandingpage.com.mx` should canonicalize to `https://zoositioweb.com.mx` when `zoositioweb.com.mx` is the primary domain.

For test, use the shared preview host `https://test.zoolandingpage.com.mx/?draftDomain={domain}` by default. Do not add a dedicated `test.*` alias for campaign or measurement testing unless the user explicitly approves that host.

When aliases need Google measurement before redirect, keep `enforceCanonicalHost: false` on that alias override so the page can render, inject the tag, and still emit a primary-domain canonical link. If `enforceCanonicalHost: true`, the alias redirects before its tag can run. For central cross-domain measurement, use the same `measurementIds` value on the primary domain and participating aliases.

```json
{
  "domain": "zoositioweb.com.mx",
  "aliases": ["sitiosweb.zoolandingpage.com.mx"],
  "site": {
    "seo": {
      "canonicalOrigin": "https://zoositioweb.com.mx",
      "enforceCanonicalHost": true,
      "forceHttps": true
    },
    "hostOverrides": {
      "sitiosweb.zoolandingpage.com.mx": {
        "seo": {
          "canonicalOrigin": "https://zoositioweb.com.mx",
          "enforceCanonicalHost": false,
          "forceHttps": true
        },
        "googleTag": {
          "enabled": false,
          "environments": {
            "local": false,
            "test": false,
            "production": false
          },
          "sendPageView": false
        },
        "searchConsole": {
          "googleSiteVerification": "alias-verification-token",
          "htmlFile": {
            "path": "/googlealias123.html",
            "content": "google-site-verification: googlealias123.html"
          },
          "environments": {
            "test": true,
            "production": true
          }
        }
      }
    }
  }
}
```

Host override keys also act as draft aliases for SSR lookup. This matters when an alias is only configured in `hostOverrides` or under `environments.<env>.aliases`.

Google tag overrides inherit unspecified base Google tag fields. Set arrays such as `measurementIds`, `adsIds`, or `ga4Ids` to the exact IDs for that host. For a central GA4 property, repeat the central `G-...` ID across participating hosts; for separate properties, set each host's own destination. Active alias tags can coexist with a canonical URL that points to the primary domain.

## Browser icons

Add browser icon settings under `site-config.json.site.icons` when a draft needs its own favicon or theme color. If a draft omits this block, the runtime falls back to `/assets/brand/zoolandingpage-default-favicon.svg`.

```json
{
  "site": {
    "icons": {
      "favicon": "https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/favicon.svg",
      "appleTouchIcon": "https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/apple-touch-icon.png",
      "maskIcon": "https://assets.zoolandingpage.com.mx/zoositioweb.com.mx/shared/brand/mask-icon.svg",
      "themeColor": "#128c7e"
    }
  }
}
```

Use root-relative app assets or HTTPS public asset URLs. For uploaded icon files, save the final `publicUrl` returned by the grant-protected hub upload workflow; do not save upload grants or presigned `uploadUrl` values because they expire and can expose upload capability while valid.

The shared runtime owns the document's browser-icon links and keeps exactly one effective `rel="icon"` after SSR and client hydration. Do not add `alternate icon` or `shortcut icon` to the shared shell: browsers may prefer or retain that competing icon instead of the configured draft asset. The legacy `/favicon.ico` path serves the committed Zoolandingpage Z ICO through static/CDN deployments and redirects without caching to the equivalent SVG under Express/Nginx. Invalidate the CDN path whenever that binary changes; draft identity still comes from `site.icons.favicon`.

## Social share images

Use `site-config.json.site.seo.defaultImage`, `openGraph.image`, or page-level Open Graph/Twitter image fields when a draft has its own social artwork. If no social image is configured, the runtime falls back to the shared raster logo card:

```text
https://assets.zoolandingpage.com.mx/zoolandingpage.com.mx/shared/seo-images/zoolandingpage-zoositioweb-default-logo-card.jpg
```

Keep social cards as public HTTPS raster assets, ideally 1200x630 JPG/PNG/WebP. Browser icons should not double as Open Graph images because social platforms may ignore tiny SVG/favicon assets.

## Stable language URLs

For multilingual sites with a separate canonical per language, set `variables.urlLanguageOnly` to the boolean `true` in the shared `variables.json`. Keep the default language canonical free of the `lang` query and provide explicit `?lang=...` canonicals for the translations. A route with its own `language` remains fixed. On other routes the URL selects the language, with the site default for a clean URL. This keeps the initial document and the hydrated page consistent even when a visitor has a different saved preference.

Use `preserveLanguageQueryParam: false` for links and dropdown items pointing to fixed language paths. Check the initial and rendered HTML, internal links, language selector and campaign parameters with a different browser locale and an existing language cookie.

## Robots and sitemap

`robots.txt` is generated per requested host and keeps:

- `Allow: /`
- `Disallow` entries for real internal/admin/debug/API paths.
- An absolute `Sitemap: https://host/sitemap.xml`.

`sitemap.xml` is generated from configured routes and sitemap URLs. Each URL includes:

- `<lastmod>` from page metadata when available, otherwise the local `page-config.json` file modification time, otherwise site publish/draft metadata or `site-config.json` file modification time.
- `<changefreq>weekly</changefreq>` for broad crawler compatibility.
- `<priority>1.0</priority>` for `/` and lower priorities for internal pages.

Google ignores `changefreq` and `priority`; they are emitted only for general sitemap consumer compatibility.

## Consent and legal

When Google cookies or tags are active, each draft must confirm its market-specific privacy disclosure and consent flow. The app respects the existing analytics consent storage where consent UI is enabled, but legal copy and consent policy remain draft/operations responsibilities.

For Google Ads and GA4 readiness, verify with Tag Assistant only after real IDs are configured in the target environment.
