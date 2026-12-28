# Development Guide

This guide covers the current day-to-day development workflow for Zoolandingpage.

## Development modes

The frontend can work in two different config modes:

1. `Local draft mode`
   The app loads JSON from `drafts/{domain}/...`, served locally at `/drafts/...`.
2. `Runtime API mode`
   The app loads one `TRuntimeBundlePayload` from the runtime API.

Local development has no AWS `dev` environment. When a local draft or local harness cannot satisfy a remote read, the app uses the deployed `test` services and data. Do not add cloud deployment workflows, stacks, buckets, tables, Lambdas, APIs, or remote hosts for `dev`.

For most feature work, local draft mode is the safest place to start.

## Recommended local workflow

1. Start the app locally.
2. Read [../ai-notes/README.md](../ai-notes/README.md) plus the relevant committed note before making changes.
3. Open the target draft with explicit `draftDomain` and `draftPageId` query parameters.
4. Inspect `drafts/{domain}/ai_notes/`, `drafts/{domain}/findings/`, and `drafts/{domain}/errors-reports/` if they exist for the draft you are changing.
5. Edit the local draft files under `drafts`.
6. Refresh and verify the page locally.
7. If needed, pull from or push to the authoring API with `tools/config-draft-sync.mjs`.
8. Publish only after the authoring draft is correct.
9. Distill durable learnings back into the canonical AI notes before closing the task.

## Canonical AI Notes Workflow

- Curated long-lived guidance lives in [../ai-notes/README.md](../ai-notes/README.md).
- `drafts/{domain}/ai_notes/`, `drafts/{domain}/findings/`, and `drafts/{domain}/errors-reports/` hold local draft-specific history, investigation, and incident notes.
- If repo-level local-only scratch is needed, keep it untracked under `devonly/`.
- If a task discovers a reusable baseline, routing rule, embed limitation, readiness gate, or workflow improvement, promote it into the canonical folder.

## Local draft preview

The runtime resolves draft identity from the browser URL.

Supported query parameters:

- `draftDomain`
- `draftPageId`

Examples:

```text
http://127.0.0.1:4200/?draftDomain=zoolandingpage.com.mx&draftPageId=default
http://127.0.0.1:4200/?draftDomain=test.zoolandingpage.com.mx&draftPageId=default
```

If you omit `draftDomain` on localhost, you can end up exercising fallback behavior instead of the draft you intended to test.

### Local QA preview

With the public ZooBeriah Systems draft payload in `drafts/zooberiahsystems.com` and the separate QA portal running on loopback port 4330, run `npm run start:qa`. Restart the preview process after code or draft changes. This command disables dependency prebundling and live reload.

- [Home](http://127.0.0.1:4331/?draftDomain=zooberiahsystems.com&draftPageId=default&qa=send)
- [Site catalogue and filters](http://127.0.0.1:4331/sitios-web?draftDomain=zooberiahsystems.com&draftPageId=sitios-web&qa=send)

Select **Solicitar cambio**, choose a visible component or the whole page, and open the report in another tab. Removing `qa=send` restores the normal preview. The switch grants no permissions.

The [local catalog](../src/environments/qa-preview.ts) is an offline fixture for the loopback environment. It makes no board lookup. Use synthetic reports only.

### Hosted QA preview

An operator enables a project, public routes and optional reviewed controls in the QA board. Changes take effect on the next page load without rebuilding Angular. Examples for an enrolled project on the shared test host follow.

- [Home](https://test.zoolandingpage.com.mx/?draftDomain=zooberiahsystems.com&qa=send)
- [Site catalogue and filters](https://test.zoolandingpage.com.mx/sitios-web?draftDomain=zooberiahsystems.com&qa=send)

Use **Solicitar cambio** to select the entire page or a registered visible control. An empty control list still allows **Toda la página**. For two pages the header links to the other page. For larger catalogs use the page selector. **Salir de QA** reopens the same draft page without the flag.

Choose **Señalar en la página** to mark a location. Scroll with a wheel or swipe, then click or tap. A transparent layer receives the pointer events so selecting a link or form control does not activate it. A highlighted outline and a marker show the selection. Tap again to adjust it, use **Cancelar** or Escape to leave, or choose **Confirmar y abrir reporte** to open the portal. The original list remains available for keyboard navigation and reports without coordinates.

Visual selection uses the innermost visible registered component under the pointer. For any other area it uses `page` and the full document. The report adds four integers to the normal handoff. `pinX` and `pinY` range from 0 to 10000 relative to the original rectangle. `pinWidth` (1–10000) and `pinHeight` (1–200000) give its CSS pixel dimensions. `width` remains the viewport width. No page text, form contents, arbitrary DOM IDs, selectors or images are collected.

The portal can restore a marker by appending `#pin=target,x,y,width,height` to the opted-in TEST link. Use the original rectangle dimensions, literal commas and canonical decimal integers. The target must be `page` or a catalogued control for this route. The fragment stays in the browser. Other fragments disable the selector. Responsive layouts can move content, so a restored position is approximate when dimensions differ. A missing control is never substituted with a different target.

The shared preview URL must contain exactly one `draftDomain` and one literal `qa=send`. After navigation settles, the browser checks the active site, configured route and internal page identity before requesting `GET /api/landing` from the [testing portal](../src/environments/environment.testing.ts) with only `domain` and `path`. The request omits credentials and referrer, rejects redirects, bypasses caches and is cancelled on navigation or after ten seconds. Private, parameterized, missing and ambiguous routes cannot trigger the lookup. Keep the [public path filter](../src/app/core/components/qa-launcher/qa-context.ts) aligned with the board's restrictions on account paths and identifier-like values. Review sessions skip the shell's analytics initialization, engagement listeners and event buffer.

The [response validator](../src/app/core/components/qa-launcher/landing-catalog.ts) accepts a public project slug, a page summary and controls for the current path, plus up to 25 page summaries. Each public page alias is independent of the runtime page ID. The selector lists only matching public routes and up to 20 registered controls of type `text`, `link`, `button` or `interaction-scope`. Use public names only. A missing, malformed, stale or unavailable registration leaves the landing usable without the tool. The report link carries the project, page and target identifiers, viewport width and optional marker described above. It omits original URL, field values, screen text and referrer. The portal independently verifies access and current catalog membership.

The [SSR build selector](../tools/build-ssr-angular.mjs) takes the existing protected workflow's `DEPLOY_ENV`. For `test` it runs Angular with `production,testing`, preserving the optimized API-backed runtime and using the [fixed test destination](../src/environments/environment.testing.ts). Production and validation without an explicit stage use the disabled module. The packaging step checks both browser and server JavaScript before delivery. The [deployment guide](./06-deployment.md) still governs publication and activation.

## Draft file ownership

Use the domain root for shared defaults and the page root for route-specific data.

```text
drafts/
  {domain}/
   ai_notes/
   findings/
   errors-reports/
    site-config.json
    components.json
    variables.json
    angora-combos.json
    i18n/{lang}.json
    {pageId}/
      page-config.json
      components.json
      variables.json
      angora-combos.json
      i18n/{lang}.json
```

Practical ownership rules:

- `site-config.json`: domain routing, site metadata, runtime settings, shared defaults.
- Domain-root `components.json`: shared components used across pages.
- `page-config.json`: page roots plus page-level SEO, structured data, and analytics.
- Page-root `components.json`: page-specific component overrides.
- `variables.json`, `angora-combos.json`, `i18n/*.json`: shared at domain root, overridden at page root.

## Canonical draft CLI

The canonical CLI is:

```bash
node tools/config-draft-sync.mjs help
```

Supported commands:

- `pack`
- `unpack`
- `pull`
- `push`
- `create`
- `publish`

The `package.json` scripts wrap the same commands, but the direct `node` form is the clearest way to supply explicit endpoint and domain arguments.

## Common authoring operations

### Pull a draft from the authoring API

```bash
node tools/config-draft-sync.mjs pull --endpoint=https://api.zoolandingpage.com.mx/config-authoring --domain=zoolandingpage.com.mx --environment=test
```

### Push the current local draft back to the authoring API

```bash
node tools/config-draft-sync.mjs push --endpoint=https://api.zoolandingpage.com.mx/config-authoring --domain=zoolandingpage.com.mx --environment=test --updated-by="Your Name"
```

### Create a new site in the authoring API from an existing local draft tree

```bash
node tools/config-draft-sync.mjs create --endpoint=https://api.zoolandingpage.com.mx/config-authoring --domain=newsite.example --environment=test --publish-on-create=false
```

### Publish the current authoring draft

```bash
node tools/config-draft-sync.mjs publish --endpoint=https://api.zoolandingpage.com.mx/config-authoring --domain=zoolandingpage.com.mx --environment=test --updated-by="Your Name"
```

## When to use each command

- `pull`: replace your local draft tree with the current draft or published state from the API.
- `pack`: build a local `TAuthoringDraftPackage` JSON file from the draft tree.
- `push`: update the authoring draft stored by the API.
- `create`: create a new site in the authoring system from a local draft tree.
- `publish`: promote the current authoring draft to published runtime state.

## Local QA checklist

1. Confirm the URL points at the intended `draftDomain` and `draftPageId`.
2. Confirm shared and page-specific sections render correctly.
3. Confirm language switching and localized SEO behave as expected.
4. Confirm CTA actions and modal actions still work.
5. Confirm the page looks correct in light and dark themes.
6. Confirm uploaded public assets load through their final public URLs.

## Troubleshooting state mismatches

Use this order when a change is “missing”:

1. Check the local file under `drafts`.
2. Check whether the authoring draft was pushed.
3. Check whether that draft was published.
4. Check the runtime bundle response for the live domain.
5. Check whether the deployed frontend build or cache is still serving stale assets.

This distinction matters because a successful publish does not guarantee that the live app tier is already serving the newest frontend assets or cache state.

## Working with public assets

Public media is uploaded separately from config payloads. Do not try to store binary files inside draft packages.

Use the hub upload tool with a temporary upload grant:

```bash
node tools/upload-draft-asset.mjs --domain=zoolandingpage.com.mx --page=default --kind=hero-images --id=headline-art --file="./local/headline-art.webp" --grant-file=".zlp/upload-grants/zoolandingpage-com.token"
```

Save the returned `publicUrl` into the draft payload field that needs it. Never save upload grants, signed upload URLs, or local file paths into draft JSON.

For the full flow, read [11-draft-lifecycle.md](11-draft-lifecycle.md) and [12-public-assets-and-file-uploads.md](12-public-assets-and-file-uploads.md).

## Related references

- [02-architecture.md](02-architecture.md)
- [06-deployment.md](06-deployment.md)
- [11-draft-lifecycle.md](11-draft-lifecycle.md)
- [12-public-assets-and-file-uploads.md](12-public-assets-and-file-uploads.md)
- [api-driven-config/README.md](api-driven-config/README.md)
