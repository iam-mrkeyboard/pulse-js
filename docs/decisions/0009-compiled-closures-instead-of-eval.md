# 0009 Compiled closures instead of `eval`

**Status** Accepted in v0.18.0 (2026-10-05). Since [0016](0016-templates-as-dom-code.md) only event handlers are referenced from the markup. Supersedes the `safeEvalExpr` string evaluator of v0.16–v0.17.

**Context.** Through v0.17, template expressions in `<List each>`, `<Show when>`, row bindings and handlers were stored in the markup as strings and evaluated in the browser with `new Function`. Pages therefore needed `'unsafe-eval'` in their Content Security Policy. Under `script-src 'self'`, 8 of the 30 docs pages broke with 27 violations (CHANGELOG, v0.18.0 Security). Strict CSP by default is one of the three areas where Sokudo must lead ([product overview](../specs/00-overview.md#where-sokudo-must-lead)).

**Decision.** The compiler emits every template expression as a real closure in a per-component expression table (`{ t: tag, x: [closures] }`). Markup refers to a closure by `"<tag>:<index>"` (`each="a1b2:3"`, `data-on-click="a1b2:7"`). The runtime looks the closure up and calls it. Row closures receive the item, the index and the enclosing rows as arguments. The string evaluator and its scope tables are deleted from the runtime.

**Consequence.**

- All 30 docs pages and `examples/counter` run under `script-src 'self'` with 0 violations, with no nonce or hash needed.
- An expression that is not valid JavaScript now fails the build instead of failing in the browser.
- The compiled-SFC benchmark got faster: geomean 22.87 → 14.40 ms (−37%), because no string is parsed at run time.
- Hand-written markup can no longer carry code. It must reference closures or use named handlers. This is part of the [compiler–runtime contract](../architecture/compiler-runtime-contract.md).
