# Specs 04: Styling and Content Security Policy

**Status** Describes v0.20 (`bundler/compiler/scope-css.ts`, `server/template-transformer.ts`, `server/ssr.ts`, `bundler/index.ts`). **Updated** 2026-12-23.

**User story.** The CSS I write in a component styles that component only. My site passes the strictest Content Security Policy without me adding nonces or hashes.

Requirements are numbered `ST-FR-n`. "Strict CSP" in this spec means the policy `default-src 'self'` with no `'unsafe-inline'`, no `'unsafe-eval'`, no nonces and no hashes ([product overview](00-overview.md#where-sokudo-must-lead)). With `optimization.inlineCSS` on, it also allows the SHA-256 hashes of the page CSS the build inlined, and nothing else (ST-FR-13).

## Scoping

Each component gets a scope class, `s-<hash>`: a hash of its path relative to the project root plus its content. When the component's `<style>` needs it, every element in its template has the class, also in rows, branches and what it passes to a child. Each selector ends in it: `.card > p:hover` becomes `.card > p.s-1a2b3c:hover`. This is what Vue and Svelte do. The specificity is that of the selector plus one class, as before v0.20.

Lightning CSS reads the CSS, so all of CSS works, including nesting. Rules to know:

- `.card :global(p)` styles every `<p>` in the component's `.card`, also those of a child component.
- A script that inserts HTML itself (`innerHTML`) makes elements without the class. Style them with `:global()`.

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-1 | Two components never share a scope id, even with the same file name in different folders. | Met (v0.18) |
| ST-FR-2 | A component's rules match only elements that component renders. They never reach into child components. | Met (v0.20) |
| ST-FR-3 | `:global(…)` marks a selector, or part of one, as unscoped. `html`, `body` and `:root` rules stay global. | Met (v0.20). The parentheses are required. |
| ST-FR-4 | `@keyframes` names are scoped like class names, and `animation` references in the same component are rewritten to match, also in a static `style`. `@keyframes -global-fade` defines `fade` for the whole page. | Met (v0.20). A name in a bound `style={…}` or a custom property is not rewritten: use `-global-` there. |
| ST-FR-5 | `@media`, `@supports`, `@container` and `@layer` blocks are scoped inside. | Met (v0.20) |
| ST-FR-6 | CSS is written for browsers that are Baseline Widely Available: versions from mid-2024 on for v0.20. Prefixes they need are added, and others removed. | Met (v0.20). A setting for older browsers does not exist. |

## Where CSS goes

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-10 | In production, each page links one hashed stylesheet, `assets/page-<route>-<hash>.css`. It holds the CSS of each component the page renders (imports first, then the page), and the generated style classes. A page without CSS links none. | Met (v0.18) |
| ST-FR-11 | Production HTML has no `<style>` elements and no `style` attributes, unless `optimization.inlineCSS` is on. | Met (v0.18) |
| ST-FR-13 | With `optimization.inlineCSS` (off by default), page CSS up to `maxSize` (20,480 bytes) goes in one `<style>` in the `<head>` instead of a file. CSS with a relative URL, `@import`, `image-set()` or `</style` stays linked. | Met (v0.19) |
| ST-FR-12 | In development a page has the same stylesheet as in production, not minified, at `/__sokudo/page.css`. | Met (v0.20) |
| ST-FR-14 | `import './styles.css'` in a component or a file puts that CSS in the page's stylesheet, for the whole page, also from a package (`import 'normalize.css'`). What it `@import`s is part of it. Fonts and images it uses with a relative URL are copied to `assets/` with a hash. An `@import` from the web stays, and goes first. With `with { type: 'text' }` or `'file'`, the import gives the text or the URL of the file, and adds nothing to the page. | Met (v0.20.3; as text or a file in v0.21), [#152](https://github.com/iam-mrkeyboard/pulse-js/issues/152), [#223](https://github.com/iam-mrkeyboard/pulse-js/issues/223). Tests: `tests/css-as-data.test.ts` |
| ST-FR-15 | A mistake in an imported CSS file stops the build and names the file and line. In a package, the rule is left out with a warning. CSS modules (`.module.css`) are refused, because `<style>` already does that. | Met (v0.20.3) |

## Static and bound inline styles

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-20 | A static `style="…"` attribute compiles to a generated class (`ps-<hash>`) in the page stylesheet, merged with the element's own classes. | Met (v0.18) |
| ST-FR-21 | A static inline style has the same priority in development and production, and that of an inline style: it wins from other rules, and gives way to `!important`, animations and styles set by a script. | Met (v0.20). The rule counts as three ids (`:not(#_#_#_)`). Selectors such as `[style]` do not see it. |
| ST-FR-22 | A bound `style={…}` is applied through `style.cssText`, which CSP allows. Next to a static `style="…"` on the same element, both apply, and the bound one wins. A style rendered on the server becomes a `pd-<hash>` class that the binding removes when it first runs. | Met (v0.18) |
| ST-FR-23 | `style` and `class` given to a component reach it as props, and it puts them where it wants (`class={props.class}`). The rules of the component that gave the class apply there. | Met (v0.20) |
| ST-FR-24 | `class={…}` and `style={…}` accept objects. | Met (v0.20.4), [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70). Tests: `tests/style-class-values.test.ts` |

## CSP guarantees

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-30 | Every production page works under `default-src 'self'`: no inline scripts, styles, style attributes or event handler attributes, and no `eval`. | Met (v0.18): 30 of 30 docs pages, 0 violations |
| ST-FR-31 | Every page served by `sokudo dev` works under `default-src 'self'`, plus a `connect-src` for the reload connection. | Met (v0.20) |
| ST-FR-32 | A CSP problem in a page shows in development, before production. | Partial: pages are the same (ST-FR-12, ST-FR-31), but `sokudo dev` sends no policy itself |
| ST-FR-33 | The build can emit a recommended CSP for the site that matches its output. | Partial (v0.19): with `optimization.inlineCSS` it writes `_headers` (Netlify, Cloudflare Pages) and records each page's policy in `manifest.json`. It never changes a `_headers` file the user owns. Other hosts, and sites without the option, are not covered. |
| ST-FR-34 | A CI check loads every docs page with a strict CSP header and fails on any violation. | Met (v0.20): `bun run check:pages`, for the built site and `sokudo dev` |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Production build of a page with components, static and bound styles | No `<style>` element or `style` attribute in the HTML; one linked stylesheet | `tests/strict-style-csp.test.ts` |
| Build with `inlineCSS` | The hash in `manifest.json` and `_headers` matches the bytes in the page; large or relative-URL CSS stays linked | `tests/inline-css.test.ts`; by hand in Chrome 159 on 2026-12-22: 26 of 26 docs pages, 0 violations, same pixels as linked |
| A bound `style` after hydration | The server's `pd-` class is gone; the style applies through CSSOM | `tests/strict-style-csp.test.ts` |
| Dev page HTML | Only external scripts, no import map, no inline styles | `tests/dev-csp.test.ts` |
| Parent styles `p { color: red }`; a child component renders a `<p>` | The child's `p` is not red | `tests/scope-css.test.ts` |
| Two components each define `@keyframes spin` differently | Each component animates with its own keyframes | `tests/scope-css.test.ts` |
| Import CSS from a page, a component, a `.ts` file and a package, with fonts, images and `@import` | One stylesheet with everything in the order of the imports, in dev and production; the files are there | `tests/css-imports.test.ts` |
| A mistake in a component's CSS | The build stops and names the file, line and column. For a selector no browser knows, it warns. | `tests/scope-css.test.ts` |
| `style="color: blue"` on an element whose component CSS sets `color: red` with higher specificity | Blue, in dev and production | `tests/dev-csp.test.ts` (same stylesheet); every docs page has the same pixels in both, checked in CI |
| Two components named `Card.pulse` in different folders | Different scope ids; no style leaks between them | `tests/scope-id.test.ts` |

## Known gaps

All listed above.
