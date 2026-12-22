# Security model

**Updated** 2026-12-18 for v0.18.0. Security by default is one of the three areas where Sokudo must lead ([product overview](../specs/00-overview.md#where-sokudo-must-lead)), so every feature is checked against this document. To report a vulnerability, follow [SECURITY.md](../../SECURITY.md). Never describe an unfixed vulnerability in this repository's docs or issues.

## Scope

Sokudo is responsible for:

- the HTML, CSS and JavaScript it generates
- its browser runtime
- its build and development tools
- the packages it publishes

It is not responsible for what an app does with its own data, its server, or how it is hosted. It must make the safe choice the default, though.

## Assets

| Asset | Where it is exposed |
| --- | --- |
| Visitors of a Sokudo site: their session, cookies, and what they type | The generated pages and the runtime |
| The developer's source code and secrets (`.env`, API keys used by build-time code) | The build, the dev server, published source maps |
| The integrity of `sokudo` and `create-sokudo` as installed by users | The npm packages, the release process, CI |

## Adversaries

| Adversary | Example | Primary defense |
| --- | --- | --- |
| Hostile content in data | A user profile field containing `<script>`, an `onerror=` attribute, or a `javascript:` URL, rendered by a Sokudo page | Escaping in every context; no string-to-code evaluation; strict CSP |
| An attacker on the same network as a developer | Shared office or café Wi-Fi while `sokudo dev` runs | Dev server exposure limits (see below) |
| A compromised dependency or release | A malicious version of a dependency, or a tampered npm publish | Few dependencies, lockfile, pinned CI, release provenance |
| A curious visitor | Reads the shipped JS and source maps | No secrets in client code; source maps off by default in production |

## Controls

| Control | Status (v0.18.0) |
| --- | --- |
| **Escaping.** Text bindings write `textContent`. Attribute bindings use `setAttribute`. Server rendering serializes through the DOM. Static component props are HTML-escaped. No API inserts raw HTML. | In place |
| **No code from strings.** No `eval`, `new Function` or string evaluator in browser code. Every template expression is a compiled closure ([0009](../decisions/0009-compiled-closures-instead-of-eval.md)). Checked by `tests/no-eval.test.ts` and a scan of built assets in `tests/ssr-build.test.ts`. | In place |
| **Strict CSP without configuration.** Production pages need no `'unsafe-inline'`, `'unsafe-eval'`, nonce or hash ([0010](../decisions/0010-strict-style-csp.md)). Development pages pass `script-src 'self'`. | In place for production. Automated check missing ([#28](https://github.com/iam-mrkeyboard/pulse-js/issues/28)). Development still uses inline styles ([ST-FR-32](../specs/04-styling-and-csp.md#csp-guarantees)). |
| **URL sanitizing.** Bound `href`, `src`, `action`, `formaction` and `data` never carry `javascript:` URLs. Other schemes are left alone: `data:` links are used for downloads, and browsers do not open them as pages. | In place (unreleased) |
| **Error display.** Error overlays and messages use `textContent`, never `innerHTML` (v0.16). | In place |
| **No secrets in client code.** Only code reachable from an interactive page's components is bundled. Build-time data (`<script server>`, `load()`) never ships to the browser. | In place for today's features. `load()` is planned ([#71](https://github.com/iam-mrkeyboard/pulse-js/issues/71)) and must keep this property. |
| **Source maps.** Off by default in production builds. | Gap: on by default ([#79](https://github.com/iam-mrkeyboard/pulse-js/issues/79)) |
| **Dev server exposure.** The development server serves only what pages need, and the developer controls which network interfaces it listens on. | In place (unreleased): it listens on `localhost` unless `--host` is given, answers only for known host names, and sends only source files and what they import ([specs 07](../specs/07-dev-server.md#what-it-answers)). |
| **Dependencies.** The framework has five runtime dependencies (acorn, estree-walker, lightningcss, picocolors, and the `@types/acorn` stub that should move, [#22](https://github.com/iam-mrkeyboard/pulse-js/issues/22)). happy-dom is bundled into `dist`. | In place. Review each new dependency (see below). |
| **CI and releases.** Least-privilege workflow tokens, actions pinned by SHA, a pinned Bun version, npm two-factor authentication, and provenance on publish. | Gap: [#89](https://github.com/iam-mrkeyboard/pulse-js/issues/89), [#49](https://github.com/iam-mrkeyboard/pulse-js/issues/49) (v0.20) |

## Trust boundaries

- **Page and component code is trusted.** The build runs it at build time, inside Bun, with the developer's permissions ([0005](../decisions/0005-ssr-at-build-time-with-happy-dom.md)). Sokudo does not sandbox it. Installing a Sokudo component from someone else carries the same trust as installing any npm package.
- **Data is untrusted.** Anything interpolated with `{…}` may come from users. It must never be able to add markup, attributes, handlers or script.
- **The browser runtime trusts only its own markup.** It resolves handler and closure references only against expression tables that compiled code created ([contract](compiler-runtime-contract.md)). It never evaluates attribute text as code.

## Review checkpoints

A pull request needs a security review, recorded in the pull request, when it:

1. adds any way to insert raw HTML, or changes escaping in SSR or the runtime
2. adds inline script, inline style, or anything else that would weaken the strict CSP
3. changes how handler or closure references are resolved, or event delegation
4. adds or changes a dev server route, or changes what the dev server reads from disk
5. adds a runtime or build dependency, or changes CI permissions or the release process
6. runs new code at build time on behalf of the user (data loading, plugins)

## Reporting and disclosure

Report privately through GitHub Security Advisories, as described in [SECURITY.md](../../SECURITY.md). Fixes are developed in a private fork when needed and released before details are published. The advisory is published with the fix, and the CHANGELOG entry links to it.
