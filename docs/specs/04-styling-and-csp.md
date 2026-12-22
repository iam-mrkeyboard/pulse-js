# Specs 04: Styling and Content Security Policy

**Status** Describes v0.18.0 (`bundler/compiler/css-scoper.ts`, `server/template-transformer.ts`, `bundler/index.ts`). **Updated** 2026-12-22.

**User story.** The CSS I write in a component styles that component only. My site passes the strictest Content Security Policy without me adding nonces or hashes.

Requirements are numbered `ST-FR-n`. "Strict CSP" in this spec means the policy `default-src 'self'` with no `'unsafe-inline'`, no `'unsafe-eval'`, no nonces and no hashes ([product overview](00-overview.md#where-sokudo-must-lead)). With `optimization.inlineCSS` on, it also allows the SHA-256 hashes of the page CSS the build inlined, and nothing else (ST-FR-13).

## Scoping

Each component gets a scope id: a hash of its path relative to the project root plus its content ([decision 0010](../decisions/0010-strict-style-csp.md), v0.18). The id is a class on the component's root element. Every selector in the component's `<style>` is prefixed with it.

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-1 | Two components never share a scope id, even with the same file name in different folders. | Met (v0.18) |
| ST-FR-2 | A component's rules match only elements that component renders. They never reach into child components. | Gap: rules are prefixed as descendant selectors (`.scope p`), so they style children too, [#60](https://github.com/iam-mrkeyboard/pulse-js/issues/60) |
| ST-FR-3 | `:global(…)` marks a selector, or part of one, as unscoped. `html`, `body` and `:root` rules stay global. | Partial: only a leading `:global` is handled; selector lists and `:global` in the middle are mis-parsed, [#61](https://github.com/iam-mrkeyboard/pulse-js/issues/61) |
| ST-FR-4 | `@keyframes` names are scoped like class names, and `animation` references in the same component are rewritten to match. | Gap: names are global and can collide, [#62](https://github.com/iam-mrkeyboard/pulse-js/issues/62) |
| ST-FR-5 | `@media`, `@supports` and `@container` blocks are scoped inside. | Met for `@media` and `@supports`. `@container` not verified. |

## Where CSS goes

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-10 | In production, each page links one hashed stylesheet, `assets/page-<route>-<hash>.css`. It holds the base rule for wrapper elements, the CSS of each component the page renders (imports first, then the page), and the generated style classes. | Met (v0.18) |
| ST-FR-11 | Production HTML has no `<style>` elements and no `style` attributes, unless `optimization.inlineCSS` is on. | Met (v0.18) |
| ST-FR-13 | With `optimization.inlineCSS` (off by default), page CSS up to `maxSize` (20,480 bytes) goes in one `<style>` in the `<head>` instead of a file. CSS with a relative URL, `@import`, `image-set()` or `</style` stays linked. | Met (unreleased) |
| ST-FR-12 | In development, component CSS is a `<style>` inside the component root, so edits apply without a rebuild. | Met. Note: this differs from production; see ST-FR-21. |

## Static and bound inline styles

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-20 | A static `style="…"` attribute compiles to a generated class (`ps-<hash>`) in the page stylesheet, merged with the element's own classes. | Met (v0.18) |
| ST-FR-21 | A static inline style has the same priority in development and production. | Gap: production adds `!important` to every declaration, so it beats component rules that inline styles would not beat, and development behaves differently, [#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10) |
| ST-FR-22 | A bound `style={…}` is applied through `style.cssText`, which CSP allows. A style rendered on the server becomes a `pd-<hash>` class that the binding removes when it first runs. | Met (v0.18) |
| ST-FR-23 | `style` and `class` passed to a component reach its root element. | Partial: both reach the component as props (`props.class`, `props.style`), and it has to put them on an element itself. To decide together with the wrapper element, [#81](https://github.com/iam-mrkeyboard/pulse-js/issues/81) |
| ST-FR-24 | `class={…}` and `style={…}` accept objects. | Gap: [#70](https://github.com/iam-mrkeyboard/pulse-js/issues/70) |

## CSP guarantees

| ID | Requirement | Status |
| --- | --- | --- |
| ST-FR-30 | Every production page works under `default-src 'self'`: no inline scripts, styles, style attributes or event handler attributes, and no `eval`. | Met (v0.18): 30 of 30 docs pages, 0 violations |
| ST-FR-31 | Every page served by `sokudo dev` works under `script-src 'self'`. | Met (v0.18) |
| ST-FR-32 | `sokudo dev` pages also work under a strict style policy, so a CSP problem is caught before production. | Gap: development keeps inline styles (ST-FR-12, ST-FR-21). To decide: a strict-CSP dev mode, or matching production output. |
| ST-FR-33 | The build can emit a recommended CSP for the site that matches its output. | Partial (unreleased): with `optimization.inlineCSS` it writes `_headers` (Netlify, Cloudflare Pages) and records each page's policy in `manifest.json`. It never changes a `_headers` file the user owns. Other hosts, and sites without the option, are not covered. |
| ST-FR-34 | A CI check loads every docs page with a strict CSP header and fails on any violation. | Gap: checked by hand for v0.18; to automate under [#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28) |

## Acceptance checks

| Situation | Observable result | Test |
| --- | --- | --- |
| Production build of a page with components, static and bound styles | No `<style>` element or `style` attribute in the HTML; one linked stylesheet | `tests/strict-style-csp.test.ts` |
| Build with `inlineCSS` | The hash in `manifest.json` and `_headers` matches the bytes in the page; large or relative-URL CSS stays linked | `tests/inline-css.test.ts`; by hand in Chrome 159 on 2026-12-22: 26 of 26 docs pages, 0 violations, same pixels as linked |
| A bound `style` after hydration | The server's `pd-` class is gone; the style applies through CSSOM | `tests/strict-style-csp.test.ts` |
| Dev page HTML | Only external scripts, no import map | `tests/dev-csp.test.ts` |
| Parent styles `p { color: red }`; a child component renders a `<p>` | The child's `p` is not red | None yet ([#60](https://github.com/iam-mrkeyboard/pulse-js/issues/60)) |
| Two components each define `@keyframes spin` differently | Each component animates with its own keyframes | None yet ([#62](https://github.com/iam-mrkeyboard/pulse-js/issues/62)) |
| `style="color: blue"` on an element whose component CSS sets `color: red` with higher specificity | Same color in dev and production | None yet ([#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10)) |
| Two components named `Card.pulse` in different folders | Different scope ids; no style leaks between them | `tests/scope-id.test.ts` |

## Known gaps

All listed above. Scoping ([#60](https://github.com/iam-mrkeyboard/pulse-js/issues/60), [#61](https://github.com/iam-mrkeyboard/pulse-js/issues/61), [#62](https://github.com/iam-mrkeyboard/pulse-js/issues/62)) should move from the hand-written CSS parser (`bundler/compiler/css-parser.ts`) to lightningcss, which the build already depends on. The fix for scoping into children is to add the scope class to every element the component renders and to emit compound selectors (`p.scope`) instead of descendant selectors, as Svelte and Vue do.
