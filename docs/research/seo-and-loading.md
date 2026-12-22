# SEO and page loading

**Updated** 2026-12-19. Content sites are Sokudo's first audience ([product overview](../specs/00-overview.md#who-it-is-for)). For them, search ranking and loading speed are the product. This page lists what helps, what Sokudo has, and what it should build.

## What search engines and users reward

- **Indexable HTML.** Content present in the first HTML response, with no JavaScript needed to see it. Sokudo has this: every page is rendered at build time.
- **Correct metadata.** A unique `<title>` and description per page, a canonical URL, language, Open Graph tags, structured data (JSON-LD), a sitemap, and `robots.txt`.
- **Core Web Vitals.** Google's published "good" thresholds are LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1. Several SEO blogs claimed in 2026 that the thresholds were tightened; that is not confirmed by sources that list the thresholds as unchanged ([corewebvitals.io](https://corewebvitals.io/core-web-vitals)). Sokudo should target the published values with margin.

## Where Sokudo stands (v0.18)

| Need | Status | Issue |
| --- | --- | --- |
| Server-rendered HTML for every page | Met | — |
| Pages without interactivity ship no JS | Met (17 of 30 docs pages) | — |
| Per-page `<title>`, meta, canonical, Open Graph | Gap: a `<head>` in a page lands inside `<body>` | [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41) |
| JSON-LD structured data | Gap: `<script type="application/ld+json">` breaks the build | [#67](https://github.com/iam-mrkeyboard/pulse-js/issues/67) |
| `sitemap.xml`, `robots.txt` | Gap | None yet |
| 404 page, dynamic routes, base path | Gap | [#44](https://github.com/iam-mrkeyboard/pulse-js/issues/44) |
| `public/` copied to the site root (favicons, `robots.txt`) | Gap | [#42](https://github.com/iam-mrkeyboard/pulse-js/issues/42) |
| No fake browser values in the HTML | Gap: happy-dom's user agent and viewport can leak in | [#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75) |
| Preload of shared JS chunks | Done: each interactive page preloads its entry and every chunk it imports statically; lazy chunks stay lazy. The docs `blog` page now preloads its entry and two shared chunks, so the browser no longer finds them only after the entry downloads. The dev server preloads the page module and the hydration runtime. | [#95](https://github.com/iam-mrkeyboard/pulse-js/issues/95), fixed by [#98](https://github.com/iam-mrkeyboard/pulse-js/pull/98) |
| Precompressed gzip and brotli | Met | — |
| Render-blocking CSS | One small stylesheet per page. It adds 190–320 ms to a cold first paint at 150 ms RTT ([0010](../decisions/0010-strict-style-csp.md)) | — |
| Images with dimensions, responsive sizes, lazy loading | Not provided | None yet |

## Techniques, with verdicts

### Instant navigation without a client router

Most content sites don't need a client-side router. They need the next page to appear fast. Two browser features do that with almost no JavaScript:

- **Speculation rules.** A JSON rule set tells the browser to prefetch or fully prerender likely next pages, for example on hover. Chrome and Edge support prerender since 109 ([Chrome](https://developer.chrome.com/blog/prerender-pages)). Firefox announced a prototype of same-origin prefetch in May 2026 ([Mozilla](https://groups.google.com/a/mozilla.org/g/dev-platform/c/gBZYcVxrJN4)). Safari's status is unclear ([caniuse](https://caniuse.com/wf-speculation-rules)). Browsers without support ignore the rules.
- **Cross-document view transitions.** One CSS rule, `@view-transition { navigation: auto; }`, animates between pages of a multi-page site. Supported in Chromium. Firefox shipped same-document transitions in 144 but cross-document support is partial or missing ([web.dev](https://web.dev/blog/same-document-view-transitions-are-now-baseline-newly-available), [web-features](https://web-platform-dx.github.io/web-features-explorer/features/cross-document-view-transitions)).

**CSP note.** An inline `<script type="speculationrules">` is an inline script, so a strict CSP blocks it unless it allows the `'inline-speculation-rules'` source. Two strict-CSP routes exist: the `Speculation-Rules` HTTP header pointing at a JSON file, or that keyword. Sokudo should generate the JSON file and the header lines.

**Verdict: Adopt** in v0.22 as an option on by default for static sites ([big ideas](big-ideas.md#3-instant-navigation-with-zero-router-javascript)).

### Critical CSS without giving up strict CSP

Inlining the CSS needed for first paint removes the stylesheet request, but [0010](../decisions/0010-strict-style-csp.md) removed inline styles to keep CSP strict. The build knows the exact inline CSS for every page, so it can compute a `sha256` hash and allow exactly that block:

- emit a `<meta http-equiv="Content-Security-Policy">` with `style-src 'self' 'sha256-…'`
- or, better, emit a headers file for the host (`_headers` for Netlify and Cloudflare Pages, `vercel.json` for Vercel) with the full policy

Meta-tag CSP cannot set `frame-ancestors` or reporting, so the headers file is the stronger default. The `criticalCSS` config option exists and is ignored today ([#43](https://github.com/iam-mrkeyboard/pulse-js/issues/43)).

**Verdict: Tested, looks worth adopting.** On the docs site, first paint on slow 4G drops from 1,360 to 760 ms, with 0 violations and identical pixels. Sites that already send `default-src 'self'` without the hash would lose their styles, so it should start as an option ([experiment](performance-experiments.md#inline-css-on-the-docs-site-under-strict-csp)).

### Preload what the page will import

Add `<link rel="modulepreload">` for every chunk an interactive page imports, not just the entry. Vite does this by default. **Verdict: Done** ([#95](https://github.com/iam-mrkeyboard/pulse-js/issues/95), merged in [#98](https://github.com/iam-mrkeyboard/pulse-js/pull/98) on 2026-12-19). `sokudo build` reads Bun's metafile, follows static imports from each page entry, and writes the same ordered list to the HTML and the page manifest. Dynamic imports are not preloaded.

### Head and metadata API

Every rival has one: Svelte's `<svelte:head>`, Astro's in-page `<head>`, and `@solidjs/meta`. Sokudo needs a `<head>` block in pages and layouts. It should merge layout and page values, let the page win, and escape every value. **Verdict: Adopt** (v0.22, [#41](https://github.com/iam-mrkeyboard/pulse-js/issues/41)).

### Generated sitemap and robots

The build knows every route. `sokudo build` can write `sitemap.xml` (with `lastmod` from the file or `load()` data) and a default `robots.txt` that links to it, when a site URL is configured. **Verdict: Adopt** (v0.22). Astro needs an integration for this; Sokudo can make it built in.

### Build-time SEO and link checks

Because the whole site is built at once, the build can check it:

- every page has a `<title>` and description, and none are duplicated
- `<html lang>` is set
- images have `alt`
- every internal link and anchor points at a page that exists

No rival in the comparison set does this by default. **Verdict: Adopt** as `sokudo check`, warnings by default and errors with `--strict` ([big ideas](big-ideas.md#6-a-build-that-checks-the-whole-site)).

### Images

Width and height on every image prevent layout shift (CLS). Responsive `srcset` and modern formats reduce LCP. Doing this at build time needs an image library, which is a large native dependency. **Verdict: Spike** after 1.0. Short term, warn in `sokudo check` when an `<img>` has no dimensions.

### Streaming request-time rendering

Marko and Solid stream HTML out of order: send the page shell first, then fill slow parts as data arrives ([Marko streaming](https://markojs.com/docs/explanation/streaming)). This matters once Sokudo renders at request time. **Verdict: Skip until** string SSR replaces happy-dom ([#75](https://github.com/iam-mrkeyboard/pulse-js/issues/75)).

### INP: keep the main thread free

INP measures how fast the page responds to input. Whole-page hydration on load competes with the first click. Sokudo already avoids per-element listeners. Islands ([#77](https://github.com/iam-mrkeyboard/pulse-js/issues/77)) and hydrating on idle or visibility cut the remaining work. **Verdict:** measure INP on the docs site before and after islands ([benchmarks](benchmarks.md#not-yet-measured)).
