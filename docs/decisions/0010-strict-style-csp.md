# 0010 Strict style CSP: linked stylesheets, static styles as classes

**Status** Accepted in v0.18.0 (2026-10-05). The `!important` part is under review ([#10](https://github.com/iam-mrkeyboard/pulse-js/issues/10)).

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
