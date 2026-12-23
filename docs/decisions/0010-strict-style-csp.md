# 0010 Strict style CSP: linked stylesheets, static styles as classes

**Status** Accepted in v0.18.0 (2026-10-05). Amended for v0.20: no `!important`, and development works the same way.

**Context.** After [0009](0009-compiled-closures-instead-of-eval.md), scripts passed a strict CSP but styles did not. Component CSS was inlined as `<style>`, and templates used `style="…"` attributes. Under `default-src 'self'` the v0.17 docs site had 74 style violations. The alternatives were nonces, which need a server per request and don't work for static files, hashes, which change with every style edit, or `'unsafe-inline'`, which gives up the protection.

**Decision.**

- **Component CSS.** It leaves the HTML and JS. Each page links one hashed stylesheet, `assets/page-<route>-<hash>.css`, holding a base rule for wrapper elements, the scoped CSS of each component the page renders (imports first, then the page), and generated classes.
- **Static `style="…"` attributes.** Each compiles to a class `ps-<hash>`. Its declarations are marked `!important`, so it still wins over component rules the way an inline style does.
- **Bound `style={…}`.** It is written through CSSOM (`style.cssText`), which CSP allows. Styles the server render produced become `pd-<hash>` classes, which the binding removes after hydration.
- **Development.** `sokudo dev` keeps inline styles.

**Consequence.**

- Production pages pass `default-src 'self'` with 0 violations (30 of 30 docs pages), rendering pixel-identical to inline styles (v0.18 check).
- One render-blocking stylesheet request per page. On a cold load at 150 ms RTT, first contentful paint came 190–320 ms later. Warm loads show no difference. A single site-wide stylesheet was rejected: it would be about 9 KB gzip, and pages define conflicting global rules.
- `!important` makes generated classes beat rules that inline styles would not beat, and it differs from development ([#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10)). Development and production should converge ([ST-FR-21](../specs/04-styling-and-csp.md#static-and-bound-inline-styles), [ST-FR-32](../specs/04-styling-and-csp.md#csp-guarantees)).

**Amendment (2026-12-22): inline CSS as an option.** This record rejected hashes because they change with every style edit. The build knows the final CSS, so it can compute them. `optimization.inlineCSS` puts small page stylesheets in the HTML and writes a header with their hashes.

- On slow 4G it nearly halves first paint on the docs site, from 1,360 to 760 ms ([experiment](../research/performance-experiments.md#inline-css-on-the-docs-site-under-strict-csp)).
- It is off by default. A site that sends its own `default-src 'self'` without the hashes would show unstyled pages.
- Linked stylesheets stay the default and keep the guarantee above.

**Amendment (2026-12-23): no `!important`, and one way to write styles.** With `!important`, a page looked right in development and broken in production: animations and `el.style` could not change those properties ([#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10)).

- The rule for a `ps-` or `pd-` class now ends in `:not(#_#_#_)`. That matches every element and counts as three ids. It beats component rules, and gives way to `!important`, animations and scripts, as an inline style does.
- Cascade layers would do the same with less text. But CSS outside a layer beats all CSS in one, so a stylesheet a site links itself, such as a reset, would beat every component.
- `sokudo dev` serves the same stylesheet, not minified, from `/__sokudo/page.css`. There is no second way to write styles any more, so pages differ only in minification.
